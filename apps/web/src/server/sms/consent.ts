import { isMobileNumber } from "@apercura/core/sms";
import { appointments, smsConsents, smsOutbox, smsSettings } from "@apercura/db/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { Executor, Transaction } from "../db-executor";
import { smsBilling } from "./billing";
import { smsEnabled } from "./config";

/** Where reminders can be asked for: each practice that turned them on, with its delay in hours. */
export async function smsOffers(
	db: Executor,
	organizationIds: readonly string[],
): Promise<Map<string, number>> {
	const offers = new Map<string, number>();
	if (!smsEnabled() || organizationIds.length === 0) return offers;
	const rows = await db
		.select({ organizationId: smsSettings.organizationId, delayHours: smsSettings.delayHours })
		.from(smsSettings)
		.where(
			and(
				inArray(smsSettings.organizationId, [...new Set(organizationIds)]),
				eq(smsSettings.enabled, true),
			),
		);
	for (const row of rows) {
		if (await smsBilling.allowed(db, row.organizationId)) {
			offers.set(row.organizationId, row.delayHours);
		}
	}
	return offers;
}

/**
 * Keeps the consent given with a booking, in the transaction that creates the appointment. Nothing
 * is kept, and the booking goes on, when the practice stopped offering reminders meanwhile or the
 * number is not a mobile one: there is nothing to agree to.
 */
export async function recordSmsConsent(
	tx: Transaction,
	input: { organizationId: string; appointmentId: string; phone: string | null; now: Date },
): Promise<boolean> {
	if (!input.phone || !isMobileNumber(input.phone)) return false;
	if (!(await smsOffers(tx, [input.organizationId])).has(input.organizationId)) return false;
	await tx.insert(smsConsents).values({
		appointmentId: input.appointmentId,
		organizationId: input.organizationId,
		consentedAt: input.now,
	});
	return true;
}

/** Whether a reminder by text message is still to come for an appointment: what can be withdrawn. */
export async function smsReminderAwaited(db: Executor, appointmentId: string): Promise<boolean> {
	if (!smsEnabled()) return false;
	const [row] = await db
		.select({ status: smsOutbox.status })
		.from(smsConsents)
		.leftJoin(smsOutbox, eq(smsOutbox.appointmentId, smsConsents.appointmentId))
		.where(and(eq(smsConsents.appointmentId, appointmentId), isNull(smsConsents.withdrawnAt)))
		.limit(1);
	return row !== undefined && (row.status === null || row.status === "pending");
}

/**
 * Withdraws the consent of an appointment. The lock on the appointment orders it with a message
 * about to leave (`reserve`, outbox.ts): only one already handed to the provider can still arrive.
 */
export async function withdrawSmsConsent(tx: Transaction, appointmentId: string, now: Date) {
	await tx
		.select({ id: appointments.id })
		.from(appointments)
		.where(eq(appointments.id, appointmentId))
		.for("update");
	await tx
		.update(smsConsents)
		.set({ withdrawnAt: now })
		.where(and(eq(smsConsents.appointmentId, appointmentId), isNull(smsConsents.withdrawnAt)));
	await tx
		.update(smsOutbox)
		.set({ status: "skipped", lastError: "CONSENT_WITHDRAWN" })
		.where(and(eq(smsOutbox.appointmentId, appointmentId), eq(smsOutbox.status, "pending")));
}
