import "server-only";
import {
	type AnswerStatus,
	answerContactsVisible,
	type StoredOpeningStatus,
} from "@apercura/core/openings";
import type { Database } from "@apercura/db";
import { type SQL, sql } from "drizzle-orm";
import type { Executor } from "~/server/db-executor";
import { openingsEnabled } from "~/server/openings/config";
import { openDirectly } from "./conversations";
import { MessagingError } from "./errors";
import { requireStanding, speaksFor } from "./people";

/*
 * From an accepted answer to an opening to a conversation. The two people are the practitioner the
 * opening is published for and the one who answered it, not the practice's team, and both take
 * part. An opening that leaves the name out keeps it: only its practitioner may then write first.
 */

async function contacts(db: Executor, userId: string, which: SQL, nowMs: number) {
	const rows = await db.execute<{
		id: string;
		status: AnswerStatus;
		other_id: string;
		decided_ms: number | null;
		opening_status: StoredOpeningStatus;
		confirmed_ms: number | null;
		ended_ms: number | null;
	}>(sql`
		select a.id, a.status, case when a.user_id = ${userId} then cl.user_id else a.user_id end as other_id,
			extract(epoch from a.decided_at)::float8 * 1000 as decided_ms, m.status as opening_status,
			extract(epoch from m.confirmed_at)::float8 * 1000 as confirmed_ms,
			extract(epoch from m.ended_at)::float8 * 1000 as ended_ms
		from locum.opening_answers a
		join locum.openings m on m.id = a.opening_id
		join directory.practitioners p on p.id = m.practitioner_id
		join directory.claims cl on cl.practitioner_id = p.id and cl.status = 'verified'
		join directory.practitioners ap on ap.id = a.practitioner_id
		where ${which} and a.status = 'accepted' and cl.user_id <> a.user_id
			and (cl.user_id = ${userId} or (a.user_id = ${userId} and m.show_name))
			and ${speaksFor(sql.raw("p"), sql.raw("cl.user_id"))}
			and ${speaksFor(sql.raw("ap"), sql.raw("a.user_id"))}
	`);
	return [...rows].filter((row) =>
		answerContactsVisible(
			row,
			{ status: row.opening_status, confirmedAt: row.confirmed_ms, endedAt: row.ended_ms },
			nowMs,
		),
	);
}

/** The accepted answers of an opening whose other side the caller may write to. */
export async function openingContacts(
	db: Executor,
	input: { userId: string; openingId: string; nowMs: number },
): Promise<string[]> {
	if (!openingsEnabled()) return [];
	const found = await contacts(
		db,
		input.userId,
		sql`a.opening_id = ${input.openingId}::uuid`,
		input.nowMs,
	);
	return found.map(({ id }) => id);
}

/** Opens the conversation of the two people, or finds the one they have. */
export async function openFromAnswer(
	db: Database,
	input: { userId: string; answerId: string; nowMs: number },
) {
	if (!openingsEnabled()) throw new MessagingError("NOT_FOUND");
	return db.transaction(async (tx) => {
		await requireStanding(tx, input.userId, "NOT_FOUND");
		const [contact] = await contacts(
			tx,
			input.userId,
			sql`a.id = ${input.answerId}::uuid`,
			input.nowMs,
		);
		if (!contact) throw new MessagingError("NOT_FOUND");
		return openDirectly(tx, {
			userId: input.userId,
			otherId: contact.other_id,
			agreedAt: new Date(contact.decided_ms ?? 0),
			nowMs: input.nowMs,
		});
	});
}
