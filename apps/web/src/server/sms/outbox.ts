import { randomUUID } from "node:crypto";
import {
	isMobileNumber,
	isSmsNight,
	type SmsDelay,
	smsLength,
	smsMorningAfter,
	smsReminderAt,
} from "@apercura/core/sms";
import type { Database } from "@apercura/db";
import {
	appointments,
	calendars,
	organization,
	smsConsents,
	smsOutbox,
	smsSettings,
} from "@apercura/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { toLocale } from "~/i18n/locales";
import { manageUrl } from "../booking/format";
import { retryDelay } from "../booking/outbox-worker";
import { at } from "../booking/sql-time";
import type { AppointmentRow } from "../booking/transitions";
import type { Executor } from "../db-executor";
import { manageTokenFor, readAppointmentPatients } from "../phi";
import { videoAppointmentIds } from "../teleconsultation/types";
import { smsBilling } from "./billing";
import { SMS_LIMITS, serverMonthlyCap } from "./config";
import { reminderText } from "./message";
import { SmsError, type SmsProvider } from "./provider";

/*
 * The text messages to send, on the model of the emails' outbox (booking/outbox-worker.ts) with one
 * difference: an email may leave twice after a crash, a text message never does. A row taken by a
 * worker that did not come back, or whose provider did not answer, has failed for good.
 */

const DAY_MS = 86_400_000;

const errorName = (error: unknown) => (error instanceof Error ? error.name : "unknown");

/** First day of the month of `ms` (UTC): what the cap counts by. */
export function smsMonth(ms: number): string {
	return `${new Date(ms).toISOString().slice(0, 7)}-01`;
}

/**
 * Queues the reminders whose time has come: confirmed appointments of patients who agreed to one,
 * in practices that send them. An appointment booked after its reminder's time gets none (the
 * patient has just read its confirmation), nor does one about to start. The unique index on the
 * appointment and kind makes a second run, or a moved appointment, queue nothing more.
 */
export async function enqueueSmsReminders(db: Database, nowMs: number): Promise<number> {
	const rows = await db.execute<{
		id: string;
		organization_id: string;
		starts_at: Date;
		booked_at: Date | null;
		time_zone: string;
		delay_hours: number;
	}>(sql`
		select a.id, a.organization_id, a.starts_at, a.booked_at, c.time_zone, s.delay_hours
		from care.sms_consents k
		join care.appointments a on a.id = k.appointment_id
		join care.calendars c on c.id = a.calendar_id
		join care.sms_settings s on s.organization_id = a.organization_id and s.enabled
		where k.withdrawn_at is null
			and a.status = 'confirmed' and a.kind = 'appointment' and a.purged_at is null
			and a.email_verified_at is not null
			and a.starts_at > ${at(nowMs + SMS_LIMITS.minLeadMs)}
			-- Two days, the evening before them, and the hours of both.
			and a.starts_at <= ${at(nowMs + 4 * DAY_MS)}
			and not exists (
				select 1 from care.sms_outbox o where o.appointment_id = a.id and o.kind = 'reminder'
			)
	`);
	const due = [...rows].filter((row) => {
		const remindAt = smsReminderAt(
			new Date(row.starts_at).getTime(),
			row.delay_hours as SmsDelay,
			row.time_zone,
		);
		const bookedAt = row.booked_at ? new Date(row.booked_at).getTime() : 0;
		return remindAt <= nowMs && bookedAt <= remindAt;
	});
	if (due.length === 0) return 0;
	const queued = await db
		.insert(smsOutbox)
		.values(
			due.map((row) => ({
				organizationId: row.organization_id,
				appointmentId: row.id,
				nextAttemptAt: new Date(nowMs),
				createdAt: new Date(nowMs),
			})),
		)
		.onConflictDoNothing({ target: [smsOutbox.appointmentId, smsOutbox.kind] })
		.returning({ id: smsOutbox.id });
	return queued.length;
}

/** Parts counted this month against a practice's cap: sent, being sent, or lost on the way. */
async function segmentsUsed(db: Executor, organizationId: string, month: string): Promise<number> {
	const [row] = await db
		.select({ used: sql<number>`coalesce(sum(${smsOutbox.segments}), 0)::int` })
		.from(smsOutbox)
		.where(and(eq(smsOutbox.organizationId, organizationId), eq(smsOutbox.month, month)));
	return row?.used ?? 0;
}

/** Nobody would pay for the message: no subscription opens it, or its spending cap is reached. */
const BILLING_REFUSED = "BILLING_REFUSED";

/** What becomes of a claimed row, before anything is sent. */
type Decision =
	| { kind: "send"; to: string; text: string; segments: number }
	/** It has no reason to leave any more: final. */
	| { kind: "skip"; reason: string }
	/** Its time is not yet (moved to a later day, or it is night): tried again then. */
	| { kind: "wait"; untilMs: number }
	/** Moved further away than the reminder's delay: the job queues it again in time. */
	| { kind: "forget" };

interface ClaimedSms extends Record<string, unknown> {
	id: string;
	organization_id: string;
	appointment_id: string;
	attempts: number;
}

interface Subject {
	appointment: AppointmentRow;
	timeZone: string;
	practiceName: string;
	withdrawnAt: Date | null;
	enabled: boolean | null;
	delayHours: number | null;
}

async function loadSubject(db: Executor, appointmentId: string): Promise<Subject | null> {
	const [row] = await db
		.select({
			appointment: appointments,
			timeZone: calendars.timeZone,
			practiceName: organization.name,
			withdrawnAt: smsConsents.withdrawnAt,
			enabled: smsSettings.enabled,
			delayHours: smsSettings.delayHours,
		})
		.from(appointments)
		.innerJoin(smsConsents, eq(smsConsents.appointmentId, appointments.id))
		.innerJoin(calendars, eq(calendars.id, appointments.calendarId))
		.innerJoin(organization, eq(organization.id, appointments.organizationId))
		.leftJoin(smsSettings, eq(smsSettings.organizationId, appointments.organizationId))
		.where(eq(appointments.id, appointmentId))
		.limit(1);
	return row ?? null;
}

async function decide(
	db: Database,
	row: ClaimedSms,
	subject: Subject | null,
	nowMs: number,
): Promise<Decision> {
	if (!subject || subject.appointment.purgedAt !== null) return { kind: "skip", reason: "GONE" };
	const { appointment, timeZone } = subject;
	// Handed over to another practice since it was taken: taken again at once, as that one's.
	if (appointment.organizationId !== row.organization_id) return { kind: "wait", untilMs: nowMs };
	if (appointment.status !== "confirmed") return { kind: "skip", reason: "NOT_CONFIRMED" };
	if (subject.withdrawnAt) return { kind: "skip", reason: "CONSENT_WITHDRAWN" };
	if (!subject.enabled) return { kind: "skip", reason: "TURNED_OFF" };
	// Before the number is read: no need to open it for a message that cannot leave.
	if (!(await smsBilling.allowed(db, row.organization_id, nowMs))) {
		return { kind: "skip", reason: BILLING_REFUSED };
	}
	const startMs = appointment.startsAt.getTime();
	if (startMs - nowMs <= SMS_LIMITS.minLeadMs) return { kind: "skip", reason: "TOO_LATE" };
	const delay: SmsDelay = subject.delayHours === 48 ? 48 : 24;
	if (smsReminderAt(startMs, delay, timeZone) > nowMs) return { kind: "forget" };
	if (isSmsNight(nowMs, timeZone)) {
		return { kind: "wait", untilMs: smsMorningAfter(nowMs, timeZone) };
	}
	if (!appointment.manageTokenNonce) return { kind: "skip", reason: "NO_LINK" };
	const patient = (
		await readAppointmentPatients(
			db,
			{
				organizationId: row.organization_id,
				actor: "system:notify",
				purpose: "notify:sms_reminder",
				requestId: row.id,
			},
			[appointment.id],
			["phone"],
		)
	).get(appointment.id);
	// Gone or handed over between the two readings: decided again at once, on what it has become.
	if (!patient) return { kind: "wait", untilMs: nowMs };
	if (!patient.phone || !isMobileNumber(patient.phone)) {
		return { kind: "skip", reason: "NOT_MOBILE" };
	}
	const locale = toLocale(appointment.patientLocale);
	const text = reminderText({
		startsAtMs: startMs,
		timeZone,
		locale,
		practiceName: subject.practiceName,
		byVideo: (await videoAppointmentIds(db, [appointment.id])).has(appointment.id),
		link: manageUrl(locale, manageTokenFor(appointment.id, appointment.manageTokenNonce)),
	});
	return { kind: "send", to: patient.phone, text, segments: smsLength(text).segments };
}

/**
 * The last check before a message leaves, in one short transaction: the appointment is as it was
 * when the text was written and the patient still agrees (the shared lock waits for a cancellation
 * or a withdrawal being written), then its parts are counted against the practice's cap, one
 * message at a time (the lock on its settings), and recorded where the practice pays for them. A
 * refusal commits: the notice that the spending cap was reached is in the transaction.
 */
async function reserve(
	db: Database,
	row: ClaimedSms,
	input: { leaseToken: string; revision: number; segments: number; nowMs: number },
): Promise<"reserved" | "changed" | "capped" | "unpaid"> {
	return db.transaction(async (tx) => {
		const [current] = await tx
			.select({
				organizationId: appointments.organizationId,
				revision: appointments.revision,
				status: appointments.status,
			})
			.from(appointments)
			.where(eq(appointments.id, row.appointment_id))
			.for("share");
		const [consent] = await tx
			.select({ withdrawnAt: smsConsents.withdrawnAt })
			.from(smsConsents)
			.where(eq(smsConsents.appointmentId, row.appointment_id));
		const [settings] = await tx
			.select({ enabled: smsSettings.enabled, monthlyCap: smsSettings.monthlyCap })
			.from(smsSettings)
			.where(eq(smsSettings.organizationId, row.organization_id))
			.for("update");
		if (
			current?.status !== "confirmed" ||
			current.organizationId !== row.organization_id ||
			current.revision !== input.revision ||
			!consent ||
			consent.withdrawnAt !== null ||
			!settings?.enabled
		) {
			return "changed";
		}
		const month = smsMonth(input.nowMs);
		const used = await segmentsUsed(tx, row.organization_id, month);
		if (used + input.segments > Math.min(settings.monthlyCap, serverMonthlyCap())) return "capped";
		const mine = and(eq(smsOutbox.id, row.id), eq(smsOutbox.leaseToken, input.leaseToken));
		const held = await tx.select({ id: smsOutbox.id }).from(smsOutbox).where(mine).for("update");
		if (held.length === 0) return "changed";
		const isPaid = await smsBilling.reserve(tx, {
			organizationId: row.organization_id,
			messageId: row.id,
			segments: input.segments,
			nowMs: input.nowMs,
		});
		if (!isPaid) return "unpaid";
		await tx.update(smsOutbox).set({ segments: input.segments, month }).where(mine);
		return "reserved";
	});
}

interface SendSmsOptions {
	/** Current instant in milliseconds. */
	now: () => number;
	provider: SmsProvider;
	/** Only these rows; otherwise every due one. */
	ids?: readonly string[];
	/** Real time after which no new message is started. */
	untilMs?: number;
	random?: () => number;
}

interface SendSmsResult {
	sent: number;
	skipped: number;
	/** Held for later: at night, after a failure, or moved to another day. */
	waiting: number;
	failed: number;
}

/**
 * Sends the due messages one after the other. Each is taken with `FOR UPDATE SKIP LOCKED` and a
 * lease, decided on what the appointment is now, then handed to the provider outside of any
 * transaction. Only a message the provider certainly did not take is tried again, after the same
 * delays as the emails.
 */
export async function sendDueSms(db: Database, options: SendSmsOptions): Promise<SendSmsResult> {
	const result: SendSmsResult = { sent: 0, skipped: 0, waiting: 0, failed: 0 };
	if (options.ids?.length === 0) return result;
	const only = options.ids
		? sql`and o.id in (${sql.join(
				options.ids.map((id) => sql`${id}::uuid`),
				sql`, `,
			)})`
		: sql``;
	const lost = await db.execute(sql`
		update care.sms_outbox o
		set status = 'failed', last_error = 'INTERRUPTED', lease_token = null, lease_until = null
		where status = 'sending' and lease_until < ${at(options.now())} ${only}
	`);
	result.failed += lost.count ?? 0;

	while (options.untilMs === undefined || Date.now() < options.untilMs) {
		const nowMs = options.now();
		const leaseToken = randomUUID();
		const [row] = await db.execute<ClaimedSms>(sql`
			with due as (
				select o.id, a.organization_id from care.sms_outbox o
				join care.appointments a on a.id = o.appointment_id
				where o.status = 'pending' and o.next_attempt_at <= ${at(nowMs)} ${only}
				order by o.next_attempt_at
				limit 1
				for update of o skip locked
			)
			update care.sms_outbox o
			-- The practice that has the appointment now sends it, and pays for it.
			set organization_id = due.organization_id, status = 'sending', lease_token = ${leaseToken},
				lease_until = ${at(nowMs + SMS_LIMITS.leaseMs)}, attempts = o.attempts + 1
			from due where o.id = due.id
			returning o.id, o.organization_id, o.appointment_id, o.attempts
		`);
		if (!row) break;

		const mine = and(eq(smsOutbox.id, row.id), eq(smsOutbox.leaseToken, leaseToken));
		const finish = (set: Partial<typeof smsOutbox.$inferInsert>, executor: Executor = db) =>
			executor
				.update(smsOutbox)
				.set({ leaseToken: null, leaseUntil: null, ...set })
				.where(mine);
		/** The end of one counted that certainly did not leave: its parts are given back with it. */
		const giveBack = (set: Partial<typeof smsOutbox.$inferInsert>) =>
			db.transaction(async (tx) => {
				await finish({ ...set, segments: null, month: null }, tx);
				await smsBilling.release(tx, { organizationId: row.organization_id, messageId: row.id });
			});
		const skip = async (reason: string) => {
			await finish({ status: "skipped", lastError: reason });
			result.skipped += 1;
		};
		const wait = async (untilMs: number) => {
			await finish({
				status: "pending",
				nextAttemptAt: new Date(untilMs),
				lastError: null,
				// Only a request to the provider counts as an attempt.
				attempts: row.attempts - 1,
			});
			result.waiting += 1;
		};

		const subject = await loadSubject(db, row.appointment_id);
		let decision: Decision;
		try {
			decision = await decide(db, row, subject, nowMs);
		} catch (error) {
			// Nothing left. A number that cannot be read (a missing key) is the operator's to repair:
			// the message is tried again until it is too late for it. Its name only: no personal data.
			console.error(`[sms] message ${row.id} not prepared: ${errorName(error)}`);
			await wait(nowMs + (retryDelay(1, options.random) ?? 0));
			continue;
		}
		if (decision.kind === "skip") {
			await skip(decision.reason);
			continue;
		}
		if (decision.kind === "wait") {
			await wait(decision.untilMs);
			continue;
		}
		if (decision.kind === "forget") {
			await db.delete(smsOutbox).where(mine);
			result.waiting += 1;
			continue;
		}

		const reservation = await reserve(db, row, {
			leaseToken,
			revision: subject?.appointment.revision ?? 0,
			segments: decision.segments,
			nowMs,
		});
		if (reservation === "capped") {
			await skip("CAP_REACHED");
			continue;
		}
		if (reservation === "unpaid") {
			await skip(BILLING_REFUSED);
			continue;
		}
		if (reservation === "changed") {
			// Decided again at once, on what the appointment has become.
			await wait(nowMs);
			continue;
		}

		const { name } = options.provider;
		try {
			const { providerMessageId } = await options.provider.send({
				to: decision.to,
				text: decision.text,
				reference: row.id,
			});
			await finish({
				status: "sent",
				sentAt: new Date(options.now()),
				provider: name,
				providerMessageId,
				lastError: null,
			});
			result.sent += 1;
		} catch (error) {
			if (!(error instanceof SmsError)) {
				// Anything but a provider's refusal may have happened after it took the message.
				console.error(`[sms] message ${row.id} not recorded: ${errorName(error)}`);
				await finish({ status: "failed", provider: name, lastError: "NOT_RECORDED" });
				result.failed += 1;
				continue;
			}
			const delay = error.failure === "retry" ? retryDelay(row.attempts, options.random) : null;
			if (delay !== null) {
				await giveBack({
					status: "pending",
					nextAttemptAt: new Date(nowMs + delay),
					lastError: error.code,
				});
				result.waiting += 1;
				continue;
			}
			const failed = { status: "failed", provider: name, lastError: error.code } as const;
			// One that may have left stays counted, and paid for: the provider may bill it.
			await (error.failure === "unknown" ? finish(failed) : giveBack(failed));
			result.failed += 1;
		}
	}
	return result;
}
