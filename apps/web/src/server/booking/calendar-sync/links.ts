/**
 * The external calendar of a bookable calendar, as its practice sets it up. What goes out of here
 * never holds an address, a user name or a password: once typed, they can be replaced or
 * removed, not read.
 */
import { createHash, randomUUID } from "node:crypto";
import { calendarBusy, calendarLinks, calendarWrites } from "@apercura/db/schema";
import { and, count, eq } from "drizzle-orm";
import { ensureOrganizationKey, sealCalendarSecret } from "~/server/phi";
import { type CalendarRow, findCalendar } from "../availability";
import { BookingError } from "../errors";
import { practitionerTransaction } from "../locks";
import { refreshNextFreeFor } from "../next-free";
import { type BookingRuntime, limit } from "../runtime";
import { calendarsOfAccount, chooseAccountCalendars } from "./accounts/choice";
import type { AccountProvider } from "./accounts/config";
import { isAccount } from "./accounts/link-tokens";
import { processRevocations, releaseLinks } from "./accounts/revocations";
import { discoverCalendars, type RemoteCalendar } from "./caldav";
import { calendarSyncEnabled, SYNC_LIMITS } from "./config";
import { CalendarSyncError, OtherAddressError, type SyncErrorCode } from "./errors";
import { type CalendarLink, openSecret } from "./link-secret";
import { type CalendarSecret, externalCalendar, readDeadline } from "./provider";
import { readExternal, readState, storeBusy, syncDueCalendars } from "./reader";
import { parseAddress } from "./safe-request";
import { processCalendarWrites } from "./writer";
import { enqueueUpcoming, retryDeadWrites } from "./writes";

/** The person setting the link up, and the calendar it is for. */
export interface LinkTarget {
	organizationId: string;
	userId: string;
	calendarId: string;
}

export interface LinkStatus {
	provider: "ics" | "caldav" | AccountProvider;
	/** Google, Microsoft: whether the person also allowed writing. */
	canWrite: boolean;
	/** Not for an iCalendar address: calendars of the account read; none until they are chosen. */
	calendarsRead: number;
	writes: { enabled: boolean; withReason: boolean; failed: number };
	lastSyncedAt: Date | null;
	/** Since when the calendar does not answer, and why; null when it does. */
	failure: { since: Date; code: SyncErrorCode } | null;
	/** Events the last reading could not understand. */
	unreadEvents: number;
	/** Busy periods known to come. */
	busyTimes: number;
}

export async function ownCalendar(rt: BookingRuntime, target: LinkTarget): Promise<CalendarRow> {
	if (!calendarSyncEnabled()) throw new BookingError("NOT_FOUND");
	return findCalendar(rt.db, target.calendarId, { organizationId: target.organizationId });
}

export async function findLink(
	rt: BookingRuntime,
	target: LinkTarget,
): Promise<CalendarLink | null> {
	const calendar = await ownCalendar(rt, target);
	const [link] = await rt.db
		.select()
		.from(calendarLinks)
		.where(eq(calendarLinks.calendarId, calendar.id));
	return link ?? null;
}

async function requireLink(rt: BookingRuntime, target: LinkTarget): Promise<CalendarLink> {
	const link = await findLink(rt, target);
	if (!link) throw new BookingError("NOT_FOUND");
	return link;
}

export async function linkStatus(
	rt: BookingRuntime,
	target: LinkTarget,
): Promise<LinkStatus | null> {
	const link = await findLink(rt, target);
	if (!link) return null;
	const [secret, [busy], [dead]] = await Promise.all([
		openSecret(rt.db, link),
		rt.db.select({ n: count() }).from(calendarBusy).where(eq(calendarBusy.linkId, link.id)),
		rt.db
			.select({ n: count() })
			.from(calendarWrites)
			.where(and(eq(calendarWrites.linkId, link.id), eq(calendarWrites.status, "dead"))),
	]);
	return {
		provider: secret.provider,
		canWrite: isAccount(secret) ? secret.canWrite : secret.provider === "caldav",
		calendarsRead: secret.provider === "ics" ? 1 : secret.read.length,
		writes: { enabled: link.writeEnabled, withReason: link.writeReason, failed: dead?.n ?? 0 },
		lastSyncedAt: link.lastSyncedAt,
		failure:
			link.failingSince && link.lastError
				? { since: link.failingSince, code: link.lastError as SyncErrorCode }
				: null,
		unreadEvents: link.unreadEvents,
		busyTimes: busy?.n ?? 0,
	};
}

/** Replaces whatever the calendar was linked to: nothing of the former link stays. */
export async function replaceLink(
	rt: BookingRuntime,
	calendar: CalendarRow,
	secret: CalendarSecret,
	read: Awaited<ReturnType<typeof readExternal>> | null,
	account: { accountHash?: string | null; writeEnabled?: boolean } = {},
): Promise<void> {
	const id = randomUUID();
	const nowMs = rt.nowMs();
	await ensureOrganizationKey(rt.db, calendar.organizationId);
	await practitionerTransaction(rt.db, calendar.practitionerId, async (tx) => {
		await releaseLinks(tx, eq(calendarLinks.calendarId, calendar.id));
		await tx.insert(calendarLinks).values({
			id,
			organizationId: calendar.organizationId,
			calendarId: calendar.id,
			practitionerId: calendar.practitionerId,
			provider: secret.provider,
			secretEnc: await sealCalendarSecret(tx, calendar.organizationId, id, JSON.stringify(secret)),
			createdAt: new Date(nowMs),
			nextSyncAt: new Date(nowMs),
			...account,
			...(read ? readState(read.result, read.window, nowMs) : {}),
		});
		if (read) {
			await storeBusy(tx, { id, practitionerId: calendar.practitionerId }, read.result);
		}
		if (account.writeEnabled) await enqueueUpcoming(tx, id, new Date(nowMs));
	});
	giveBack(rt);
	await refreshNextFreeFor(rt, calendar.practitionerId);
}

/** Sends what {@link releaseLinks} left to revoke, once the page has its answer. */
function giveBack(rt: BookingRuntime) {
	rt.defer(() =>
		processRevocations(rt.db, {
			nowMs: rt.nowMs(),
			untilMs: Date.now() + SYNC_LIMITS.readTimeoutMs,
		}),
	);
}

/** Links a private iCalendar address, once it was read: a wrong one is refused, not stored. */
export async function linkIcs(rt: BookingRuntime, target: LinkTarget, address: string) {
	const calendar = await ownCalendar(rt, target);
	await limit(rt, `calendar-link:${target.userId}`, SYNC_LIMITS.linksPerUser);
	const secret = { provider: "ics", url: parseAddress(address).href } as const;
	await replaceLink(
		rt,
		calendar,
		secret,
		await readExternal(rt.db, calendar, externalCalendar(secret), rt.nowMs(), null),
	);
}

/**
 * Links a CalDAV account once its calendars were found. None is read until the practitioner
 * chooses ({@link chooseCalendars}). When the account lives on another server, its address comes
 * back instead and nothing was sent there.
 */
export async function linkCaldav(
	rt: BookingRuntime,
	target: LinkTarget,
	account: { server: string; username: string; password: string },
): Promise<{ status: "linked" } | { status: "other_address"; address: string }> {
	const calendar = await ownCalendar(rt, target);
	await limit(rt, `calendar-link:${target.userId}`, SYNC_LIMITS.linksPerUser);
	const server = parseAddress(
		/^[a-z]+:\/\//i.test(account.server) ? account.server : `https://${account.server}`,
	).href;
	try {
		await discoverCalendars({ ...account, server }, readDeadline());
	} catch (error) {
		if (error instanceof OtherAddressError) {
			return { status: "other_address", address: error.address };
		}
		throw error;
	}
	const secret: CalendarSecret = {
		provider: "caldav",
		server,
		username: account.username,
		password: account.password,
		read: [],
		write: null,
	};
	await replaceLink(rt, calendar, secret, null);
	return { status: "linked" };
}

/** A calendar of the linked account, as the settings offer it. */
export interface CalendarOption {
	id: string;
	name: string;
	/** False for the one this application created to write to. */
	readable: boolean;
	writable: boolean;
	read: boolean;
	written: boolean;
}

/** The link when it is to a Google or Microsoft account, null for the other kinds. */
async function accountLink(rt: BookingRuntime, target: LinkTarget) {
	const link = await requireLink(rt, target);
	const secret = await openSecret(rt.db, link);
	if (!isAccount(secret)) return null;
	await limit(rt, `calendar-link:${target.userId}`, SYNC_LIMITS.linksPerUser);
	return { link, secret };
}

/** What a browser calls a remote calendar: its address may name the account. */
const remoteId = (calendar: RemoteCalendar) =>
	createHash("sha256").update(calendar.url).digest("base64url").slice(0, 22);

async function accountCalendars(rt: BookingRuntime, target: LinkTarget) {
	const link = await requireLink(rt, target);
	await limit(rt, `calendar-link:${target.userId}`, SYNC_LIMITS.linksPerUser);
	const secret = await openSecret(rt.db, link);
	if (secret.provider !== "caldav") throw new BookingError("INVALID_INPUT");
	const remote = await discoverCalendars(secret, readDeadline());
	return { link, secret, remote };
}

/** The calendars of the linked account, asked again each time: their names are not kept. */
export async function remoteCalendars(
	rt: BookingRuntime,
	target: LinkTarget,
): Promise<CalendarOption[]> {
	const account = await accountLink(rt, target);
	if (account) return calendarsOfAccount(rt, account.link, account.secret);
	const { secret, remote } = await accountCalendars(rt, target);
	return remote.map((calendar) => ({
		id: remoteId(calendar),
		name: calendar.name,
		readable: true,
		writable: calendar.writable,
		read: secret.read.includes(calendar.url),
		written: secret.write === calendar.url,
	}));
}

/** Chooses the calendars to read, and the one to write the appointments to (none by default). */
export async function chooseCalendars(
	rt: BookingRuntime,
	target: LinkTarget,
	choice: { read: readonly string[]; writeTo: string | null; withReason: boolean },
) {
	const account = await accountLink(rt, target);
	if (account) {
		await chooseAccountCalendars(rt, account.link, account.secret, choice);
		await syncNow(rt, account.link);
		return;
	}
	const { link, secret, remote } = await accountCalendars(rt, target);
	const byId = new Map(remote.map((calendar) => [remoteId(calendar), calendar]));
	const read = choice.read.map((id) => byId.get(id)?.url);
	const written = choice.writeTo === null ? null : byId.get(choice.writeTo);
	if (read.length > SYNC_LIMITS.maxCollections || read.includes(undefined)) {
		throw new BookingError("INVALID_INPUT");
	}
	if (written === undefined || written?.writable === false) {
		throw new BookingError("INVALID_INPUT");
	}
	const now = new Date(rt.nowMs());
	const next: CalendarSecret = {
		...secret,
		read: read as string[],
		write: written?.url ?? null,
	};
	const sealed = await sealCalendarSecret(
		rt.db,
		link.organizationId,
		link.id,
		JSON.stringify(next),
	);
	await practitionerTransaction(rt.db, link.practitionerId, async (tx) => {
		const [kept] = await tx
			.update(calendarLinks)
			.set({
				secretEnc: sealed,
				writeEnabled: written !== null,
				writeReason: written !== null && choice.withReason,
				changeTag: null,
				// A reading of the former choice, still under way, is dropped.
				leaseToken: null,
				leaseUntil: null,
				nextSyncAt: now,
			})
			.where(eq(calendarLinks.id, link.id))
			.returning({ id: calendarLinks.id });
		if (!kept) throw new BookingError("NOT_FOUND");
		if (written) await enqueueUpcoming(tx, link.id, now);
		else await tx.delete(calendarWrites).where(eq(calendarWrites.linkId, link.id));
	});
	await syncNow(rt, link);
}

/** "Refresh now": reads the calendar at once, and tries again what could not be written. */
export async function refreshLink(
	rt: BookingRuntime,
	target: LinkTarget,
): Promise<{ failed: boolean }> {
	const link = await requireLink(rt, target);
	await limit(rt, `calendar-refresh:${link.calendarId}`, SYNC_LIMITS.refreshesPerCalendar);
	if (link.lastError === "SYNC_RECONNECT") throw new CalendarSyncError("SYNC_RECONNECT");
	const now = new Date(rt.nowMs());
	await rt.db.update(calendarLinks).set({ nextSyncAt: now }).where(eq(calendarLinks.id, link.id));
	await retryDeadWrites(rt.db, link.id, now);
	const { failed } = await syncNow(rt, link);
	return { failed: failed > 0 };
}

export async function syncNow(rt: BookingRuntime, link: CalendarLink) {
	const options = {
		nowMs: rt.nowMs(),
		untilMs: Date.now() + SYNC_LIMITS.tickBudgetMs,
		linkId: link.id,
	};
	const total = await syncDueCalendars(rt.db, options);
	await refreshNextFreeFor(rt, link.practitionerId);
	rt.defer(() => processCalendarWrites(rt.db, options));
	return total;
}

/**
 * Forgets the calendar at once: address, credentials, busy times and what was left to write. The
 * access to a Google account is given back to Google.
 */
export async function unlink(rt: BookingRuntime, target: LinkTarget) {
	const link = await requireLink(rt, target);
	await practitionerTransaction(rt.db, link.practitionerId, (tx) =>
		releaseLinks(tx, eq(calendarLinks.id, link.id)),
	);
	giveBack(rt);
	await refreshNextFreeFor(rt, link.practitionerId);
}
