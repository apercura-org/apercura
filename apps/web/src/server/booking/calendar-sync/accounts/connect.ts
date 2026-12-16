/**
 * From the button of the settings to the link: the person gives an access on their provider's own
 * page and comes back with a code. The one-time state ties the return to the session that left and
 * to the calendar it left for, and PKCE ties the code to this server: a return made up by someone
 * else, or sent to another browser, links nothing. No account is created nor signed in by it.
 */
import type { Database } from "@apercura/db";
import { calendarLinks, calendarOauthRequests, calendarWrites } from "@apercura/db/schema";
import { and, eq, gt, lte } from "drizzle-orm";
import { type Locale, toLocale } from "~/i18n/locales";
import { membershipCan } from "~/server/auth/access";
import { findMembership } from "~/server/auth/membership";
import {
	calendarAccountHash,
	calendarVerifier,
	hashOpaqueToken,
	newOpaqueToken,
	sealCalendarSecret,
} from "~/server/phi";
import { BookingError } from "../../errors";
import { practitionerTransaction } from "../../locks";
import { type BookingRuntime, limit } from "../../runtime";
import { SYNC_LIMITS } from "../config";
import { CalendarSyncError } from "../errors";
import { type CalendarLink, openSecret } from "../link-secret";
import { findLink, type LinkTarget, ownCalendar, replaceLink, syncNow } from "../links";
import { enqueueUpcoming } from "../writes";
import { accountApi } from "./api";
import type { AccountSecret } from "./calendar";
import { readableCalendars, separateCalendar } from "./choice";
import { ACCOUNT_LIMITS, type AccountProvider, accountClient, grantedAccess } from "./config";
import { isAccount } from "./link-tokens";
import { queueRevocation } from "./revocations";
import { authorizationUrl, exchangeCode, grantedToken, type TokenGrant } from "./tokens";

/** How an authorization ended, as the settings page says it. */
export const ACCOUNT_OUTCOMES = [
	"linked",
	/** Writing was asked for and not allowed: the busy times are read all the same. */
	"read_only",
	/** The person said no. */
	"denied",
	/** The busy times, or the names of the calendars, were left out of what they allowed. */
	"incomplete",
	/** Too long, already used, or not started by this session. */
	"expired",
	"failed",
] as const;
export type AccountOutcome = (typeof ACCOUNT_OUTCOMES)[number];

/** The provider's page to send the person to. */
export async function startAccountLink(
	rt: BookingRuntime,
	target: LinkTarget & { sessionId: string },
	input: { provider: AccountProvider; withWriting: boolean; locale: Locale },
): Promise<{ url: string }> {
	const calendar = await ownCalendar(rt, target);
	const client = accountClient(input.provider);
	if (!client) throw new BookingError("NOT_FOUND");
	await limit(rt, `calendar-link:${target.userId}`, SYNC_LIMITS.linksPerUser);
	const state = newOpaqueToken();
	await rt.db.transaction(async (tx) => {
		// One at a time for a calendar: the last button pressed is the one that counts.
		await tx
			.delete(calendarOauthRequests)
			.where(
				and(
					eq(calendarOauthRequests.calendarId, calendar.id),
					eq(calendarOauthRequests.sessionId, target.sessionId),
				),
			);
		await tx.insert(calendarOauthRequests).values({
			stateHash: hashOpaqueToken(state),
			provider: input.provider,
			sessionId: target.sessionId,
			userId: target.userId,
			organizationId: target.organizationId,
			calendarId: calendar.id,
			withWriting: input.withWriting,
			locale: input.locale,
			expiresAt: new Date(rt.nowMs() + ACCOUNT_LIMITS.requestTtlMs),
		});
	});
	const verifier = calendarVerifier(state);
	return { url: authorizationUrl(client, { state, verifier, withWriting: input.withWriting }) };
}

export interface AccountReturn {
	outcome: AccountOutcome;
	calendarId: string | null;
	/** Language the person left in; null when the state says nothing. */
	locale: Locale | null;
}

/** What came back from the provider, for the session that brings it. */
export async function finishAccountLink(
	rt: BookingRuntime,
	session: { sessionId: string; userId: string },
	provider: AccountProvider,
	answer: { state: string | null; code: string | null; error: string | null },
): Promise<AccountReturn> {
	// Taken in one statement: a state works once, even sent twice at the same time.
	const [request] = answer.state
		? await rt.db
				.delete(calendarOauthRequests)
				.where(
					and(
						eq(calendarOauthRequests.stateHash, hashOpaqueToken(answer.state)),
						eq(calendarOauthRequests.provider, provider),
						eq(calendarOauthRequests.sessionId, session.sessionId),
						eq(calendarOauthRequests.userId, session.userId),
						gt(calendarOauthRequests.expiresAt, new Date(rt.nowMs())),
					),
				)
				.returning()
		: [];
	if (!request) return { outcome: "expired", calendarId: null, locale: null };
	const back = (outcome: AccountOutcome): AccountReturn => ({
		outcome,
		calendarId: request.calendarId,
		locale: toLocale(request.locale),
	});
	if (answer.error !== null) return back(answer.error === "access_denied" ? "denied" : "failed");

	// The role may have changed since the button was pressed.
	const member = await findMembership(rt.db, session.userId, request.organizationId, rt.nowMs());
	const client = accountClient(provider);
	if (!member || member.isStructure || !membershipCan(member, { agenda: ["open"] })) {
		return back("failed");
	}
	if (!client || !answer.state || !answer.code) return back("failed");

	const target: LinkTarget = {
		organizationId: request.organizationId,
		userId: session.userId,
		calendarId: request.calendarId,
	};
	let grant: TokenGrant;
	try {
		grant = await exchangeCode(client, {
			code: answer.code,
			verifier: calendarVerifier(answer.state),
		});
	} catch (error) {
		if (error instanceof CalendarSyncError) return back("failed");
		throw error;
	}
	try {
		const access = grantedAccess(provider, grant.scopes, request);
		if (!access.read) {
			await giveUp(rt, target, provider, grant);
			return back("incomplete");
		}
		await connect(rt, target, provider, grant, access.write);
		return back(request.withWriting && !access.write ? "read_only" : "linked");
	} catch (error) {
		await giveUp(rt, target, provider, grant);
		if (error instanceof CalendarSyncError || error instanceof BookingError) return back("failed");
		throw error;
	}
}

/**
 * Keeps the access: in the link already there when it is to the same provider (connecting again
 * keeps what was chosen and what waits to be written), or in a new one. The person's main
 * calendar is read at once.
 */
async function connect(
	rt: BookingRuntime,
	target: LinkTarget,
	provider: AccountProvider,
	grant: TokenGrant,
	canWrite: boolean,
) {
	// Without one, the link would end with its first hour.
	if (!grant.refreshToken) throw new CalendarSyncError("SYNC_AUTH_FAILED");
	const calendar = await ownCalendar(rt, target);
	const api = accountApi(provider, grantedToken(grant));
	const calendars = await readableCalendars(rt, calendar.organizationId, provider, api);
	const primary = calendars.find((item) => item.primary)?.id ?? null;

	const link = await findLink(rt, target);
	const former = link ? await openSecret(rt.db, link) : null;
	const same = former !== null && isAccount(former) && former.provider === provider ? former : null;
	// Turned off by hand while it was allowed: it stays off.
	const writing = canWrite && !(link && same?.canWrite && !link.writeEnabled);
	const kept = same?.read.filter((id) => calendars.some((item) => item.id === id)) ?? [];
	const secret: AccountSecret = {
		provider,
		refreshToken: grant.refreshToken,
		accessToken: grant.accessToken,
		accessExpiresAt: grant.accessExpiresAt,
		canWrite,
		read: kept.length > 0 ? kept : primary ? [primary] : [],
		write: writing
			? await separateCalendar(rt, calendar.organizationId, api, same?.write ?? null)
			: (same?.write ?? null),
	};
	// Google names the main calendar after the account's address: it tells the account.
	const accountHash =
		provider === "google" && primary ? calendarAccountHash(provider, primary) : null;

	if (link && same) await reconnect(rt, link, same, secret, { accountHash, writing });
	else await replaceLink(rt, calendar, secret, null, { accountHash, writeEnabled: canWrite });

	const linked = await findLink(rt, target);
	if (linked) await syncNow(rt, linked);
}

async function reconnect(
	rt: BookingRuntime,
	link: CalendarLink,
	former: AccountSecret,
	secret: AccountSecret,
	{ accountHash, writing }: { accountHash: string | null; writing: boolean },
) {
	const now = new Date(rt.nowMs());
	await practitionerTransaction(rt.db, link.practitionerId, async (tx) => {
		const [kept] = await tx
			.update(calendarLinks)
			.set({
				secretEnc: await sealCalendarSecret(
					tx,
					link.organizationId,
					link.id,
					JSON.stringify(secret),
				),
				accountHash,
				syncStateEnc: null,
				writeEnabled: writing,
				writeReason: writing && link.writeReason,
				nextSyncAt: now,
				leaseToken: null,
				leaseUntil: null,
				failures: 0,
				failingSince: null,
				failureNotifiedAt: null,
				lastError: null,
			})
			.where(eq(calendarLinks.id, link.id))
			.returning({ id: calendarLinks.id });
		if (!kept) throw new BookingError("NOT_FOUND");
		// Another account: the former one is no longer needed.
		if (former.provider === "google" && link.accountHash !== accountHash) {
			await queueRevocation(tx, former.refreshToken, link.accountHash);
		}
		if (writing) await enqueueUpcoming(tx, link.id, now);
		else await tx.delete(calendarWrites).where(eq(calendarWrites.linkId, link.id));
	});
}

/**
 * An access that led to no link is given back at the next run, unless the practice has another link
 * to Google: it may be to the same account, whose every access would end.
 */
async function giveUp(
	rt: BookingRuntime,
	target: LinkTarget,
	provider: AccountProvider,
	grant: TokenGrant,
) {
	if (provider !== "google") return;
	const [other] = await rt.db
		.select({ id: calendarLinks.id })
		.from(calendarLinks)
		.where(
			and(
				eq(calendarLinks.organizationId, target.organizationId),
				eq(calendarLinks.provider, provider),
			),
		)
		.limit(1);
	if (!other) await queueRevocation(rt.db, grant.refreshToken ?? grant.accessToken, null);
}

/** Authorizations nobody came back from. */
export async function purgeAccountRequests(db: Database, nowMs: number): Promise<void> {
	await db
		.delete(calendarOauthRequests)
		.where(lte(calendarOauthRequests.expiresAt, new Date(nowMs)));
}
