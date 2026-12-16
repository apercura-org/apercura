/**
 * The access token of a linked account, renewed when it ends. Readings and writings run side by
 * side, in several processes: one of them renews and stores the tokens, the others use them.
 */
import type { Database } from "@apercura/db";
import { calendarLinks } from "@apercura/db/schema";
import { eq, sql } from "drizzle-orm";
import type { Transaction } from "~/server/db-executor";
import { notify } from "~/server/notifications/notify";
import { sealCalendarSecret } from "~/server/phi";
import { CalendarSyncError } from "../errors";
import { type CalendarLink, openSecret } from "../link-secret";
import type { CalendarSecret } from "../provider";
import type { AccountSecret } from "./calendar";
import { accountClient } from "./config";
import { type AccessToken, isFresh, renewTokens } from "./tokens";

export function isAccount(secret: CalendarSecret): secret is AccountSecret {
	return secret.provider === "google" || secret.provider === "microsoft";
}

export function linkTokens(
	db: Database,
	link: CalendarLink,
	secret: AccountSecret,
	nowMs: number,
): AccessToken {
	let current = secret;
	return async (refused) => {
		if (!isFresh(current, refused)) current = await renew(db, link, current, refused, nowMs);
		if (!current.accessToken) throw new CalendarSyncError("SYNC_AUTH_FAILED");
		return current.accessToken;
	};
}

/** The account as it is stored now; null when the link is gone or leads elsewhere. */
async function storedAccount(tx: Transaction, link: CalendarLink, forUpdate = false) {
	const query = tx
		.select({ secretEnc: calendarLinks.secretEnc, lastError: calendarLinks.lastError })
		.from(calendarLinks)
		.where(eq(calendarLinks.id, link.id));
	const [row] = await (forUpdate ? query.for("update") : query);
	if (!row) return null;
	const secret = await openSecret(tx, { ...link, secretEnc: row.secretEnc });
	return isAccount(secret) ? { secret, over: row.lastError === "SYNC_RECONNECT" } : null;
}

/**
 * One renewal at a time for a link, in every process: the others wait, then find the tokens it
 * stored. Two at once would be a race between two refresh tokens, whose loser could pass for an
 * access that is over.
 *
 * The lock is on a name, not on the row: a reading stores its result under the practitioner's lock,
 * and a booking must never wait for a provider.
 */
async function renew(
	db: Database,
	link: CalendarLink,
	used: AccountSecret,
	refused: string | undefined,
	nowMs: number,
): Promise<AccountSecret> {
	const client = accountClient(used.provider);
	if (!client) throw new CalendarSyncError("SYNC_UNREACHABLE");
	const renewed = await db.transaction(async (tx) => {
		const name = `apercura:calendar-tokens:${link.id}`;
		await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${name}, 0))`);
		const before = await storedAccount(tx, link);
		// Removed during a request: nothing more is asked in the person's name.
		if (!before) return "gone";
		if (before.over) return "over";
		if (isFresh(before.secret, refused)) return before.secret;
		const grant = await renewTokens(client, before.secret.refreshToken).catch((error: unknown) => {
			if (error instanceof CalendarSyncError && error.code === "SYNC_RECONNECT") return null;
			throw error;
		});
		const now = await storedAccount(tx, link, true);
		if (!now) return "gone";
		// Connected again meanwhile, perhaps to another account: that access is the one that counts.
		if (now.secret.refreshToken !== before.secret.refreshToken) return now.secret;
		if (!grant) {
			await markReconnect(tx, link, nowMs);
			return "over";
		}
		// Only the tokens: the calendars may have been chosen again during the request.
		const secret: AccountSecret = {
			...now.secret,
			// "Securely delete the old refresh token after acquiring a new one" (Microsoft,
			// https://learn.microsoft.com/en-us/entra/identity-platform/refresh-tokens); Google sends
			// none and the former one stays.
			refreshToken: grant.refreshToken ?? now.secret.refreshToken,
			accessToken: grant.accessToken,
			accessExpiresAt: grant.accessExpiresAt,
		};
		await tx
			.update(calendarLinks)
			.set({
				secretEnc: await sealCalendarSecret(
					tx,
					link.organizationId,
					link.id,
					JSON.stringify(secret),
				),
			})
			.where(eq(calendarLinks.id, link.id));
		return secret;
	});
	if (renewed === "gone") throw new CalendarSyncError("SYNC_UNREACHABLE");
	if (renewed === "over") throw new CalendarSyncError("SYNC_RECONNECT");
	return renewed;
}

/**
 * The access is over (`invalid_grant`): nothing is asked any more until the person connects again,
 * and the practice is told once. In the transaction that holds the link's row.
 */
async function markReconnect(tx: Transaction, link: CalendarLink, nowMs: number) {
	const now = new Date(nowMs);
	await tx
		.update(calendarLinks)
		.set({
			lastError: "SYNC_RECONNECT",
			failingSince: sql`coalesce(${calendarLinks.failingSince}, ${now.toISOString()}::timestamptz)`,
			failureNotifiedAt: now,
			// A reading under way has nothing more to say about this link.
			leaseToken: null,
			leaseUntil: null,
		})
		.where(eq(calendarLinks.id, link.id));
	await notify(tx, {
		to: { membersWho: { agenda: ["open"] } },
		organizationId: link.organizationId,
		kind: "calendar_sync_reconnect",
		params: {},
		path: "/pro/agenda/reglages",
		dedupeKey: `calendar-reconnect:${link.id}:${nowMs}`,
	});
}
