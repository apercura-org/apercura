import { randomUUID } from "node:crypto";
import {
	hasNewPatientAlerts,
	NEW_PATIENT_ALERT_UNCONFIRMED_MS,
	NEW_PATIENT_ALERTS_PER_ADDRESS,
	type NewPatientAlertRadius,
	newPatientAlertEnd,
	newPatientAlertOverSince,
	newPatientAlertRenewalSince,
} from "@apercura/core/new-patient-alerts";
import type { Database } from "@apercura/db";
import { newPatientAlertRecipients, newPatientAlerts, places } from "@apercura/db/schema";
import { and, asc, eq, gt, or } from "drizzle-orm";
import type { Locale } from "~/i18n/locales";
import { BookingError } from "~/server/booking/errors";
import { verifyProof } from "~/server/booking/proof";
import { type BookingRuntime, limit } from "~/server/booking/runtime";
import { mailErrorSummary } from "~/server/mail/error-summary";
import { newPatientAlertEmailIndex, normalizePatientEmail } from "~/server/phi";
import { sealAlertEmail } from "./address";
import { ALERT_LIMITS, newPatientAlertsEnabled } from "./config";
import { eraseIfIdle, eraseRecipient } from "./lifecycle";
import { type AnswerKind, sendAnswer } from "./mail";
import { noteOpenings } from "./openings";
import { type AlertPlace, alertPlace } from "./places";

type AskInput = {
	listingSlug: string;
	placeId: number;
	radiusKm: NewPatientAlertRadius;
	email: string;
	locale: Locale;
	/** Solved ALTCHA challenge (base64 JSON). */
	proof: string;
};

/**
 * `newPatientAlerts.ask`: a proof of work and the limits of a hold, then an alert that does nothing
 * until the button of the email is pressed. The answer never tells whether the address already
 * waits: what it has to know is in the email, which only its owner reads.
 */
export async function askNewPatientAlert(rt: BookingRuntime, input: AskInput) {
	if (!newPatientAlertsEnabled()) throw new BookingError("NOT_FOUND");
	await limit(rt, rt.clientKey("new-patient-alert"), ALERT_LIMITS.asksPerIp);
	if (!(await verifyProof(rt, input.proof))) throw new BookingError("PROOF_REQUIRED");
	const email = normalizePatientEmail(input.email);
	if (!email) throw new BookingError("INVALID_INPUT");
	const place = await alertPlace(rt.db, input.placeId);
	if (!place || !hasNewPatientAlerts(input.listingSlug)) throw new BookingError("NOT_FOUND");
	const emailBidx = newPatientAlertEmailIndex(email);
	await limit(rt, `new-patient-alert-email:${emailBidx}`, ALERT_LIMITS.asksPerAddress);

	const now = new Date(rt.nowMs());
	const asked = {
		listingSlug: input.listingSlug,
		placeId: place.id,
		radiusKm: input.radiusKm,
		locale: input.locale,
		createdAt: now,
	};
	const answer = await rt.db.transaction(
		async (tx): Promise<{ recipientId: string; kind: AnswerKind }> => {
			const id = randomUUID();
			const [row] = await tx
				.insert(newPatientAlertRecipients)
				.values({ id, emailEnc: sealAlertEmail(email, id), emailBidx, createdAt: now })
				// Changes nothing: it returns the row already there, and holds it.
				.onConflictDoUpdate({ target: newPatientAlertRecipients.emailBidx, set: { emailBidx } })
				.returning({ id: newPatientAlertRecipients.id });
			const recipientId = row?.id ?? id;
			const alerts = await tx
				.select()
				.from(newPatientAlerts)
				.where(eq(newPatientAlerts.recipientId, recipientId));
			const same = alerts.find(
				(alert) => alert.listingSlug === asked.listingSlug && alert.placeId === asked.placeId,
			);
			// Whoever typed the address changes nothing its owner confirmed.
			if (same?.status === "active") return { recipientId, kind: "already" };
			if (same) {
				await tx.update(newPatientAlerts).set(asked).where(eq(newPatientAlerts.id, same.id));
				return { recipientId, kind: "confirm" };
			}
			if (alerts.length >= NEW_PATIENT_ALERTS_PER_ADDRESS) return { recipientId, kind: "full" };
			await tx.insert(newPatientAlerts).values({ recipientId, ...asked });
			return { recipientId, kind: "confirm" };
		},
	);
	rt.defer(async () => {
		try {
			await sendAnswer({ ...answer, ...asked, email, place });
		} catch (error) {
			// The summary only: an SMTP error quotes the address.
			console.error(`New patient alert email failed: ${mailErrorSummary(error)}`);
		}
	});
	return { ok: true as const };
}

export type AlertView = {
	id: string;
	confirmed: boolean;
	listingSlug: string;
	place: AlertPlace;
	radiusKm: number;
	/** When it ends unless the person goes on; null before its confirmation. */
	endsMs: number | null;
	/** It ends soon: the person may go on. */
	renewable: boolean;
};

/** The alerts not over yet: a page never shows, nor confirms, one the sweep is about to delete. */
const stillThere = (nowMs: number) =>
	or(
		and(
			eq(newPatientAlerts.status, "unconfirmed"),
			gt(newPatientAlerts.createdAt, new Date(nowMs - NEW_PATIENT_ALERT_UNCONFIRMED_MS)),
		),
		and(
			eq(newPatientAlerts.status, "active"),
			gt(newPatientAlerts.confirmedAt, new Date(newPatientAlertOverSince(nowMs))),
		),
	);

/** What an address asked, for the page its signed link opens. */
export async function alertsOf(
	db: Database,
	recipientId: string,
	nowMs: number,
): Promise<AlertView[]> {
	const rows = await db
		.select({
			id: newPatientAlerts.id,
			listingSlug: newPatientAlerts.listingSlug,
			radiusKm: newPatientAlerts.radiusKm,
			confirmedAt: newPatientAlerts.confirmedAt,
			placeId: places.id,
			kind: places.kind,
			code: places.code,
			name: places.name,
			departmentCode: places.departmentCode,
		})
		.from(newPatientAlerts)
		.innerJoin(places, eq(places.id, newPatientAlerts.placeId))
		.where(and(eq(newPatientAlerts.recipientId, recipientId), stillThere(nowMs)))
		.orderBy(asc(newPatientAlerts.createdAt), asc(newPatientAlerts.id));
	return rows.map(({ id, listingSlug, radiusKm, confirmedAt, placeId, kind, ...place }) => {
		const confirmedMs = confirmedAt?.getTime() ?? null;
		return {
			id,
			confirmed: confirmedMs !== null,
			listingSlug,
			radiusKm,
			place: { ...place, id: placeId, kind: kind as AlertPlace["kind"] },
			endsMs: confirmedMs === null ? null : newPatientAlertEnd(confirmedMs),
			renewable: confirmedMs !== null && confirmedMs <= newPatientAlertRenewalSince(nowMs),
		};
	});
}

export type AlertChange =
	| { kind: "confirm" | "renew" | "stop"; alertId: string }
	| { kind: "radius"; alertId: string; radiusKm: NewPatientAlertRadius }
	| { kind: "stop_all" };

/**
 * What a button of that page does, always to an alert of the address the link was signed for. An
 * alert already gone is left so: pressing "Stop" twice is the same success.
 */
export async function changeAlert(
	db: Database,
	recipientId: string,
	change: AlertChange,
	nowMs: number,
) {
	const now = new Date(nowMs);
	// What says yes by now is on the pages already: only what comes after is news for this alert.
	if (change.kind === "confirm") await noteOpenings(db.$client, nowMs);
	await db.transaction(async (tx) => {
		// The address's row orders its requests, its changes and the job's messages.
		const [recipient] = await tx
			.select({ id: newPatientAlertRecipients.id })
			.from(newPatientAlertRecipients)
			.where(eq(newPatientAlertRecipients.id, recipientId))
			.for("update")
			.limit(1);
		if (!recipient) return;
		if (change.kind === "stop_all") {
			await eraseRecipient(tx, recipientId);
			return;
		}
		const asked = and(
			eq(newPatientAlerts.id, change.alertId),
			eq(newPatientAlerts.recipientId, recipientId),
		);
		const active = and(asked, eq(newPatientAlerts.status, "active"), stillThere(nowMs));
		switch (change.kind) {
			case "confirm":
				await tx
					.update(newPatientAlerts)
					.set({ status: "active", confirmedAt: now, checkedAt: now })
					.where(and(asked, eq(newPatientAlerts.status, "unconfirmed"), stillThere(nowMs)));
				return;
			case "renew":
				await tx
					.update(newPatientAlerts)
					.set({ confirmedAt: now, renewalSentAt: null })
					.where(active);
				return;
			case "radius":
				await tx.update(newPatientAlerts).set({ radiusKm: change.radiusKm }).where(active);
				return;
			case "stop":
				await tx.delete(newPatientAlerts).where(asked);
				await eraseIfIdle(tx, recipientId);
		}
	});
}
