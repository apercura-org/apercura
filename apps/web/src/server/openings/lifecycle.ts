import "server-only";
import { OPENING_REMINDER_DAYS, OPENING_VALID_DAYS } from "@apercura/core/openings";
import type { Database } from "@apercura/db";
import { locumOpeningAnswers } from "@apercura/db/schema";
import { eq, sql } from "drizzle-orm";
import { at } from "~/server/booking/sql-time";
import type { Executor, Transaction } from "~/server/db-executor";
import { OPENINGS_RETENTION, retentionMonths } from "~/server/retention-config";
import { openAnswer } from "./answer-text";
import { OPENING_LIMITS, openingsEnabled } from "./config";
import { tellPractice } from "./notices";

/*
 * What happens to openings and answers with time, and when a person leaves. Only the reminders
 * read FEATURE_OPENINGS: switching the feature off never leaves personal data behind. A practice
 * that closes goes through `withdrawOpenings`.
 */

/** Tells the practices whose opening stops being shown within a week, once per confirmation. */
async function remindPractices(db: Database, nowMs: number): Promise<number> {
	return db.transaction(async (tx) => {
		const due = await tx.execute<{ id: string; organization_id: string; confirmed: string }>(sql`
			update locum.openings set reminded_at = ${at(nowMs)}
			where id in (
				select id from locum.openings
				where status = 'published' and reminded_at is null
					and confirmed_at <= ${at(nowMs)} - make_interval(days => ${OPENING_VALID_DAYS - OPENING_REMINDER_DAYS})
					and confirmed_at > ${at(nowMs)} - make_interval(days => ${OPENING_VALID_DAYS})
				order by confirmed_at, id
				limit ${OPENING_LIMITS.reminderBatch}
				for update skip locked
			)
			returning id, organization_id, extract(epoch from confirmed_at)::bigint::text as confirmed
		`);
		for (const opening of due) {
			await tellPractice(tx, opening.organization_id, "write", {
				kind: "opening_expiring",
				openingId: opening.id,
				dedupeKey: `opening:${opening.id}:expiring:${opening.confirmed}`,
			});
		}
		return due.length;
	});
}

/**
 * The `openings` job: deletes the openings that ended OPENINGS_RETENTION_MONTHS ago (filled,
 * withdrawn, expired, or a draft nobody touched since) with their answers, then, with the feature
 * on, reminds the practices whose opening is about to expire.
 */
export async function runOpeningsJob(db: Database, nowMs: number) {
	const deleted = await db.execute(sql`
		delete from locum.openings
		where coalesce(
			ended_at, confirmed_at + make_interval(days => ${OPENING_VALID_DAYS}), updated_at
		) < ${at(nowMs)} - make_interval(months => ${retentionMonths(OPENINGS_RETENTION)})
	`);
	return {
		deleted: deleted.count ?? 0,
		reminded: openingsEnabled() ? await remindPractices(db, nowMs) : 0,
	};
}

/**
 * Erases the answers of a person whose page went back to its rightful owner: they were given
 * under a name that was not theirs. A closed account takes its answers along by itself.
 */
export async function eraseOpeningAnswers(tx: Transaction, userId: string) {
	await tx.delete(locumOpeningAnswers).where(eq(locumOpeningAnswers.userId, userId));
}

/**
 * The account's openings for its data export (GDPR art. 15 and 20): the answers the person gave,
 * then the openings of the practices they own. Those who answered are other people: only counted.
 */
export async function exportOpenings(
	db: Executor,
	input: { userId: string; ownedOrganizationIds: readonly string[] },
) {
	const answers = await db.execute<{ id: string; message: string | null }>(sql`
		select x.id, x.opening_id as "openingId", x.status, x.message_enc as message,
			x.created_at as "createdAt", x.decided_at as "decidedAt"
		from locum.opening_answers x where x.user_id = ${input.userId} order by x.created_at, x.id
	`);
	const openings = await db.execute<Record<string, unknown>>(sql`
		select x.id, x.kind, x.status, s.name as site, x.available_from as "availableFrom",
			x.available_month as "availableMonth", x.days_per_week as "daysPerWeek", x.description,
			x.software, x.secretariat, x.home_visits as "homeVisits",
			x.monthly_fee_cents as "monthlyFeeCents", x.fee_percent as "feePercent",
			x.is_public as "isPublic", x.show_name as "showName", x.published_at as "publishedAt",
			x.confirmed_at as "confirmedAt", x.ended_at as "endedAt", x.created_at as "createdAt",
			(select count(*)::int from locum.opening_answers a where a.opening_id = x.id)
				as "answersReceived"
		from locum.openings x left join directory.sites s on s.id = x.site_id
		where x.organization_id = any (array[${sql.join(
			input.ownedOrganizationIds.map((id) => sql`${id}`),
			sql`, `,
		)}]::text[])
		order by x.created_at, x.id
	`);
	return {
		answers: [...answers].map((row) => ({
			...row,
			message: row.message === null ? null : openAnswer(row.message, row.id),
		})),
		openings: [...openings],
	};
}
