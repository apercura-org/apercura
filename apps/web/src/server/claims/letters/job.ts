import "server-only";
import { LETTER_REMINDER_DAYS } from "@apercura/core/claim-letter";
import type { Database } from "@apercura/db";
import { claimLetters } from "@apercura/db/schema";
import { and, asc, eq, gt, isNull, lte, sql } from "drizzle-orm";
import { at } from "~/server/booking/sql-time";
import { mailErrorSummary } from "~/server/mail/error-summary";
import { claimLettersEnabled, LETTER_RETENTION_MONTHS } from "./config";
import { endLetter, liveLetter } from "./lifecycle";
import { sendLetterNotice, tellLetters } from "./notices";
import { endIfMoved } from "./queue";

const BATCH = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * What time does to the letters (`jobs:tick claim-letters`): codes past their 30 days end, and rows
 * go `LETTER_RETENTION_MONTHS` after their end, whatever FEATURE_CLAIM_BY_POST says. With it on, a
 * letter not printed yet whose address left the register is ended before it costs a stamp, and
 * claimants are reminded once, a week before their code stops working.
 */
export async function runClaimLetters(
	db: Database,
	nowMs: number,
	send: typeof sendLetterNotice = sendLetterNotice,
) {
	const now = new Date(nowMs);
	const over = await db
		.select({ id: claimLetters.id })
		.from(claimLetters)
		.where(and(liveLetter, lte(claimLetters.expiresAt, now)))
		.limit(BATCH);
	let expired = 0;
	for (const { id } of over) {
		if (await db.transaction((tx) => endLetter(tx, id, { status: "expired" }, now))) expired += 1;
	}

	let moved = 0;
	let reminded = 0;
	if (claimLettersEnabled()) {
		const waiting = await db
			.select()
			.from(claimLetters)
			.where(eq(claimLetters.status, "requested"))
			.orderBy(asc(claimLetters.requestedAt))
			.limit(BATCH);
		for (const letter of waiting) {
			if (!(await db.transaction((tx) => endIfMoved(tx, letter, now)))) continue;
			moved += 1;
			await tellLetters(db, [letter], "claimLetterCancelled");
		}
		reminded = await remind(db, nowMs, send);
	}

	const purged = await db.execute(sql`
		delete from directory.claim_letters where id in (
			select id from directory.claim_letters
			where closed_at <= ${at(nowMs)} - make_interval(months => ${LETTER_RETENTION_MONTHS}::integer)
			order by closed_at
			limit ${BATCH}
		)
	`);
	return { expired, moved, reminded, purged: purged.count ?? 0 };
}

/** The slot is taken before sending and given back when the email fails: the next run tries again. */
async function remind(db: Database, nowMs: number, send: typeof sendLetterNotice) {
	const due = await db
		.select({ id: claimLetters.id })
		.from(claimLetters)
		.where(
			and(
				eq(claimLetters.status, "sent"),
				isNull(claimLetters.remindedAt),
				gt(claimLetters.expiresAt, new Date(nowMs)),
				lte(claimLetters.expiresAt, new Date(nowMs + LETTER_REMINDER_DAYS * DAY_MS)),
			),
		)
		.limit(BATCH);
	let reminded = 0;
	for (const { id } of due) {
		const [letter] = await db
			.update(claimLetters)
			.set({ remindedAt: new Date(nowMs) })
			.where(
				and(
					eq(claimLetters.id, id),
					eq(claimLetters.status, "sent"),
					isNull(claimLetters.remindedAt),
				),
			)
			.returning();
		if (!letter) continue;
		try {
			await send(db, letter, "claimLetterReminder");
			reminded += 1;
		} catch (error) {
			console.error(`Letter reminder failed: ${mailErrorSummary(error)}`);
			await db.update(claimLetters).set({ remindedAt: null }).where(eq(claimLetters.id, id));
		}
	}
	return reminded;
}
