/**
 * Giving back the access to a Google account when its link goes: removed, replaced, or with the
 * practice or the account it belongs to. The links are deleted in the caller's transaction and the
 * request waits in `care.calendar_revocations`, so that nothing is forgotten when Google does not
 * answer, and nothing is revoked when the transaction fails.
 */
import { randomUUID } from "node:crypto";
import type { Database } from "@apercura/db";
import { calendarLinks, calendarRevocations } from "@apercura/db/schema";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { openText, sealText } from "~/server/crypto/platform";
import type { Executor } from "~/server/db-executor";
import { retryDelay } from "../../outbox-worker";
import { at } from "../../sql-time";
import { SYNC_LIMITS } from "../config";
import { openSecret } from "../link-secret";
import { isAccount } from "./link-tokens";
import { revokeGoogleToken } from "./tokens";

const TABLE = "calendar_revocations";

/** Deletes links, with their busy times and waiting writes, and gives their accesses back. */
export async function releaseLinks(db: Executor, which: SQL): Promise<number> {
	const links = await db.delete(calendarLinks).where(which).returning();
	for (const link of links) {
		if (link.provider !== "google") continue;
		try {
			const secret = await openSecret(db, link);
			if (isAccount(secret)) await queueRevocation(db, secret.refreshToken, link.accountHash);
		} catch (error) {
			// An unreadable secret must not keep anyone from leaving.
			console.error(`Calendar access not given back: ${(error as Error).name}`);
		}
	}
	return links.length;
}

export async function queueRevocation(
	db: Executor,
	refreshToken: string,
	accountHash: string | null,
): Promise<void> {
	const id = randomUUID();
	await db.insert(calendarRevocations).values({
		id,
		provider: "google",
		accountHash,
		tokenEnc: sealText(refreshToken, TABLE, "token_enc", id),
	});
}

interface DueRevocation extends Record<string, unknown> {
	id: string;
	account_hash: string | null;
	token_enc: string;
	attempts: number;
}

/**
 * Sends the revocations that are due, until `untilMs` (real time), feature on or off. One whose
 * account is still linked elsewhere is dropped: Google would end that access too. After about five
 * hours of failures the token is forgotten all the same: it is not kept for its own sake.
 */
export async function processRevocations(
	db: Database,
	options: { nowMs: number; untilMs: number },
): Promise<{ revoked: number; dropped: number }> {
	const result = { revoked: 0, dropped: 0 };
	while (Date.now() < options.untilMs) {
		const [row] = await db.execute<DueRevocation>(sql`
			with due as (
				select id from care.calendar_revocations
				where next_attempt_at <= ${at(options.nowMs)}
				order by next_attempt_at
				limit 1
				for update skip locked
			)
			update care.calendar_revocations r
			set attempts = r.attempts + 1, next_attempt_at = ${at(options.nowMs + SYNC_LIMITS.leaseMs)}
			from due where r.id = due.id
			returning r.id, r.account_hash, r.token_enc, r.attempts
		`);
		if (!row) break;
		const done = await revoke(db, row);
		const delay = done ? null : retryDelay(row.attempts);
		if (delay !== null) {
			await db
				.update(calendarRevocations)
				.set({ nextAttemptAt: at(options.nowMs + delay) })
				.where(eq(calendarRevocations.id, row.id));
			continue;
		}
		await db.delete(calendarRevocations).where(eq(calendarRevocations.id, row.id));
		if (done === "revoked") result.revoked += 1;
		else result.dropped += 1;
	}
	return result;
}

/** `null`: to be tried again. */
async function revoke(db: Database, row: DueRevocation): Promise<"revoked" | "unneeded" | null> {
	if (row.account_hash !== null) {
		const [shared] = await db
			.select({ id: calendarLinks.id })
			.from(calendarLinks)
			.where(
				and(eq(calendarLinks.provider, "google"), eq(calendarLinks.accountHash, row.account_hash)),
			)
			.limit(1);
		if (shared) return "unneeded";
	}
	try {
		const token = openText(row.token_enc, TABLE, "token_enc", row.id);
		return (await revokeGoogleToken(token)) ? "revoked" : null;
	} catch {
		// Never the error itself: what failed is a request that holds the token.
		return null;
	}
}
