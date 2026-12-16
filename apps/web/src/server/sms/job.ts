import type { Database } from "@apercura/db";
import { sql } from "drizzle-orm";
import { at } from "../booking/sql-time";
import { SMS_LIMITS, smsEnabled } from "./config";
import { enqueueSmsReminders, sendDueSms } from "./outbox";
import { configuredProvider, type SmsProvider } from "./provider";

/**
 * Deletes the consents of appointments whose patient data was erased, and the messages of
 * appointments that are over, once the count of their month is no longer read.
 */
export async function purgeSms(db: Database, nowMs: number) {
	const consents = await db.execute(sql`
		delete from care.sms_consents k using care.appointments a
		where a.id = k.appointment_id and a.purged_at is not null
	`);
	const messages = await db.execute(sql`
		delete from care.sms_outbox o using care.appointments a
		where a.id = o.appointment_id and a.ends_at <= ${at(nowMs)}
			and o.created_at <= ${at(nowMs - SMS_LIMITS.retentionMs)}
	`);
	return { consents: consents.count ?? 0, messages: messages.count ?? 0 };
}

/**
 * One run of the reminders by text message: what is over is deleted whatever FEATURE_SMS says,
 * then the reminders due are queued and sent, for a minute at most.
 */
export async function runSms(
	db: Database,
	options: { now: () => number; provider?: SmsProvider | null },
) {
	const purged = await purgeSms(db, options.now());
	const provider = options.provider ?? configuredProvider();
	if (!smsEnabled() || !provider) return { purged, queued: null, messages: null };
	const queued = await enqueueSmsReminders(db, options.now());
	const messages = await sendDueSms(db, {
		now: options.now,
		provider,
		untilMs: Date.now() + SMS_LIMITS.tickBudgetMs,
	});
	return { purged, queued, messages };
}
