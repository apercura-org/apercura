import "server-only";
import { addDays } from "@apercura/core/locum";
import type { Database } from "@apercura/db";
import { locumProfiles, locumStudentLicences } from "@apercura/db/schema";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { at } from "~/server/booking/sql-time";
import type { Executor, Transaction } from "~/server/db-executor";
import { mailErrorSummary } from "~/server/mail/error-summary";
import { notify } from "~/server/notifications/notify";
import { matchAgain } from "./applications";
import { todayInParis } from "./clock";
import { departmentName } from "./eligibility";
import { LICENCE_PATH, sendLicenceNotice, tellLicenceEnded } from "./licence-notices";
import { LICENCE_REMINDER_DAYS } from "./licences";

/*
 * What happens to students' licences with time, when a person leaves, and in the data export. As
 * the rest of the module, the cleanup never reads FEATURE_LOCUM.
 */

/**
 * Writes down the licences whose last day is over everywhere in France (the reads never wait for
 * it), and tells both sides of a replacement one of them no longer covers.
 */
export async function expireLicences(db: Database, nowMs: number): Promise<number> {
	const over = await db.execute<{ id: string; user_id: string }>(sql`
		select id, user_id from locum.student_licences
		where status = 'approved' and expires_on < (${at(nowMs)} at time zone 'UTC')::date - 1
		order by expires_on, id limit 500
	`);
	let expired = 0;
	for (const { id, user_id: userId } of over) {
		expired += await db.transaction(async (tx) => {
			const [profile] = await tx
				.select()
				.from(locumProfiles)
				.where(eq(locumProfiles.userId, userId))
				.for("no key update");
			const [licence] = await tx
				.update(locumStudentLicences)
				.set({ status: "expired", endedAt: new Date(nowMs) })
				.where(and(eq(locumStudentLicences.id, id), eq(locumStudentLicences.status, "approved")))
				.returning();
			// Replaced or revoked meanwhile.
			if (!licence) return 0;
			if (profile) {
				await matchAgain(tx, profile.id);
				await tellLicenceEnded(
					tx,
					{ profile, licence: { id, coversUntil: licence.expiresOn } },
					nowMs,
				);
			}
			return 1;
		});
	}
	return expired;
}

/**
 * Tells each student once, a month ahead, that their licence ends: a message in their space and an
 * email. The slot is taken before sending (`reminded_at`) and given back when the email fails, so
 * the next run tries again. Someone whose renewal waits for an answer already knows.
 */
export async function remindLicences(
	db: Database,
	nowMs: number,
	send: typeof sendLicenceNotice = sendLicenceNotice,
): Promise<number> {
	const today = todayInParis(nowMs);
	const due = await db.execute<{ id: string }>(sql`
		select l.id from locum.student_licences l
		join directory."user" u on u.id = l.user_id and u.frozen_at is null
		where l.status = 'approved' and l.reminded_at is null
			and l.expires_on between ${today}::date and ${addDays(today, LICENCE_REMINDER_DAYS)}::date
			and not exists (
				select 1 from locum.student_licences x where x.user_id = l.user_id and x.status = 'pending'
			)
		order by l.expires_on, l.id limit 500
	`);
	let reminded = 0;
	for (const { id } of due) {
		const taken = await db.transaction(async (tx) => {
			const [licence] = await tx
				.update(locumStudentLicences)
				.set({ remindedAt: new Date(nowMs) })
				.where(
					and(
						eq(locumStudentLicences.id, id),
						eq(locumStudentLicences.status, "approved"),
						sql`${locumStudentLicences.remindedAt} is null`,
					),
				)
				.returning({
					userId: locumStudentLicences.userId,
					expiresOn: locumStudentLicences.expiresOn,
				});
			if (!licence) return null;
			await notify(tx, {
				to: [licence.userId],
				kind: "licence_expiring",
				params: { until: licence.expiresOn },
				path: LICENCE_PATH,
				dedupeKey: `licence:${id}:expiring`,
			});
			return licence;
		});
		if (!taken) continue;
		try {
			await send(db, taken, "licenceReminder");
			reminded += 1;
		} catch (error) {
			console.error(`Licence reminder failed: ${mailErrorSummary(error)}`);
			await db
				.update(locumStudentLicences)
				.set({ remindedAt: null })
				.where(eq(locumStudentLicences.id, id));
		}
	}
	return reminded;
}

/**
 * Deletes the requests that led to nothing once their document is gone (30 days after a refusal,
 * at once after a withdrawal), and the licences that ended before `limit`.
 */
export async function purgeLicences(db: Executor, limit: SQL): Promise<number> {
	const purged = await db.execute(sql`
		delete from locum.student_licences
		where purged_at is not null and (
			status in ('refused', 'withdrawn')
			or (status in ('revoked', 'replaced', 'expired') and ended_at < ${limit})
		)
	`);
	return purged.count ?? 0;
}

/** Profiles of students nothing names any more: every licence they were approved for is gone. */
export async function profilesWithoutLicence(db: Executor): Promise<string[]> {
	const rows = await db.execute<{ user_id: string }>(sql`
		select f.user_id from locum.profiles f
		where f.via = 'student_licence'
			and not exists (
				select 1 from locum.student_licences l
				where l.user_id = f.user_id and (l.approved_at is not null or l.status = 'pending')
			)
			and not exists (
				select 1 from directory.claims c where c.user_id = f.user_id and c.status = 'verified'
			)
		order by f.id
	`);
	return [...rows].map((row) => row.user_id);
}

/**
 * The documents of an account being deleted, whose rows go with it. Called once the account's row
 * is locked, so that no request can slip in behind it. The keys are also queued for the job: a
 * storage that does not answer now leaves nothing behind.
 */
export async function takeLicenceDocuments(tx: Transaction, userId: string): Promise<string[]> {
	const rows = await tx.execute<{ storage_key: string }>(sql`
		select storage_key from locum.student_licences
		where user_id = ${userId} and purged_at is null
	`);
	const keys = [...rows].map((row) => row.storage_key);
	if (keys.length > 0) {
		await tx.execute(sql`
			insert into directory.storage_deletions (key)
			values ${sql.join(
				keys.map((key) => sql`(${key})`),
				sql`, `,
			)}
			on conflict (key) do nothing
		`);
	}
	return keys;
}

/** The person's licences for their data export: what they typed and what was decided. */
export async function exportLicences(db: Executor, userId: string) {
	const rows = await db.execute<Record<string, unknown>>(sql`
		select l.status, l.first_name as "firstName", l.last_name as "lastName",
			l.profession_code as "professionCode", l.listing_slug as "listing",
			${departmentName(sql.raw("l.council_code"))} as "council", l.expires_on as "expiresOn", l.rpps,
			l.reason, l.council_channel as "councilChannel",
			l.council_confirmed_on as "councilConfirmedOn",
			json_build_object('contentType', l.content_type, 'byteSize', l.byte_size,
				'deletedAt', l.purged_at) as document,
			l.created_at as "createdAt", l.decided_at as "decidedAt", l.ended_at as "endedAt",
			l.reminded_at as "remindedAt"
		from locum.student_licences l where l.user_id = ${userId} order by l.created_at
	`);
	return [...rows];
}
