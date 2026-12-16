import {
	NEW_PATIENT_ALERT_REPEAT_DAYS,
	NEW_PATIENT_ALERT_UNCONFIRMED_MS,
	newPatientAlertOverSince,
} from "@apercura/core/new-patient-alerts";
import type { Database } from "@apercura/db";
import { newPatientAlertRecipients, newPatientAlerts } from "@apercura/db/schema";
import { eq, sql } from "drizzle-orm";
import { at } from "~/server/booking/sql-time";
import type { Transaction } from "~/server/db-executor";

/*
 * How an alert ends: its row is deleted at once, and the address with the last one. None of it reads
 * FEATURE_NEW_PATIENT_ALERTS: turning the feature off never leaves an address behind.
 */

const DAY_MS = 86_400_000;
/** Most rows one statement of the sweep touches; the next tick takes the rest. */
const BATCH = 2_000;

/** Erases the address when it waits for nothing any more. The caller holds its row. */
export async function eraseIfIdle(tx: Transaction, recipientId: string) {
	const [left] = await tx
		.select({ id: newPatientAlerts.id })
		.from(newPatientAlerts)
		.where(eq(newPatientAlerts.recipientId, recipientId))
		.limit(1);
	if (!left) await eraseRecipient(tx, recipientId);
}

/** Erases an address with everything it asked and was told (the rows cascade). */
export async function eraseRecipient(db: Database | Transaction, recipientId: string) {
	await db.delete(newPatientAlertRecipients).where(eq(newPatientAlertRecipients.id, recipientId));
}

/**
 * What time alone ends: addresses never confirmed within a day, alerts 180 days after their last
 * confirmation, then the addresses left without any, and the pages told of more than 60 days ago.
 */
export async function sweepNewPatientAlerts(db: Database, nowMs: number) {
	const unconfirmed = await db.execute(sql`
		delete from care.new_patient_alerts where id in (
			select id from care.new_patient_alerts
			where status = 'unconfirmed' and created_at <= ${at(nowMs - NEW_PATIENT_ALERT_UNCONFIRMED_MS)}
			limit ${BATCH}
		)
	`);
	const over = await db.execute(sql`
		delete from care.new_patient_alerts where id in (
			select id from care.new_patient_alerts
			where status = 'active' and confirmed_at <= ${at(newPatientAlertOverSince(nowMs))}
			limit ${BATCH}
		)
	`);
	const erased = await db.transaction(async (tx) => {
		const idle = await tx.execute<{ id: string }>(sql`
			select r.id from care.new_patient_alert_recipients r
			where not exists (select 1 from care.new_patient_alerts a where a.recipient_id = r.id)
			order by r.id limit ${BATCH}
			for update skip locked
		`);
		// Read again once the rows are held: one may have asked again in between.
		for (const { id } of idle) await eraseIfIdle(tx, id);
		return idle.length;
	});
	const pages = await db.execute(sql`
		delete from care.new_patient_alert_pages where (recipient_id, practitioner_id) in (
			select recipient_id, practitioner_id from care.new_patient_alert_pages
			where sent_at <= ${at(nowMs - NEW_PATIENT_ALERT_REPEAT_DAYS * DAY_MS)}
			limit ${BATCH}
		)
	`);
	return {
		unconfirmed: unconfirmed.count ?? 0,
		over: over.count ?? 0,
		erased,
		pages: pages.count ?? 0,
	};
}
