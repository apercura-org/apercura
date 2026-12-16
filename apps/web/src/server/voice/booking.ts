import "server-only";
import { randomUUID } from "node:crypto";
import { appointmentEnd, createHold, occupancy } from "@apercura/core/booking";
import { localToInstant, parseLocalDate } from "@apercura/core/time";
import type { VoiceLanguage } from "@apercura/core/voice";
import { appointments, calendars, voiceBookings } from "@apercura/db/schema";
import { and, count, eq, gt, inArray, isNotNull, sql } from "drizzle-orm";
import {
	findCalendar,
	findType,
	isOnGrid,
	nearestAlternatives,
	occupiesAt,
	toCoreType,
} from "~/server/booking/availability";
import { assertNotBusyElsewhere } from "~/server/booking/calendar-sync/busy";
import { BOOKING_LIMITS } from "~/server/booking/config";
import { ensureBookingConstraints } from "~/server/booking/constraints";
import { BookingError, isExclusionViolation } from "~/server/booking/errors";
import { practitionerTransaction } from "~/server/booking/locks";
import { cancelManaged } from "~/server/booking/manage";
import { refreshNextFreeLater } from "~/server/booking/next-free";
import { enqueueOutbox } from "~/server/booking/outbox";
import { drainLater } from "~/server/booking/outbox-worker";
import { type BookingRuntime, limit } from "~/server/booking/runtime";
import {
	applyTransition,
	expireStaleOverlapping,
	lockAppointment,
	recordEvents,
} from "~/server/booking/transitions";
import { assertTravelFree } from "~/server/booking/travel";
import { needsManualValidation } from "~/server/booking/verify";
import type { Transaction } from "~/server/db-executor";
import { notify } from "~/server/notifications/notify";
import {
	ensureOrganizationKey,
	hashOpaqueToken,
	manageTokenFor,
	newManageNonce,
	newOtp,
	otpMatches,
	patientIndexes,
	sealAppointment,
} from "~/server/phi";
import { videoTypeIds } from "~/server/teleconsultation/types";
import { VOICE_SERVER_LIMITS } from "./config";

/*
 * Appointments taken by phone. They go through the same locks, constraints and transitions as
 * those taken online; what differs is the proof. Online, a code sent by email says that the
 * person is there. On the phone the caller is there, and says yes to the time that was read back;
 * they have no email, so no link: a code spoken once lets them cancel.
 */

const DAY_MS = 86_400_000;

/** Whose agenda a call may write to. */
export interface CallScope {
	callId: string;
	organizationId: string;
	practitionerId: number;
}

/** In the column of the browser's cookie: one live hold per call, kept by the same index. */
const callKeyHash = (callId: string) => hashOpaqueToken(`voice-call:${callId}`);

/** Frees the time a call holds, if any. */
async function releaseHolds(tx: Transaction, callId: string, now: Date, by: string) {
	const released = await tx
		.update(appointments)
		.set({
			status: "expired",
			expiryReason: "released",
			revision: sql`${appointments.revision} + 1`,
			updatedAt: now,
		})
		.where(
			and(eq(appointments.browserKeyHash, callKeyHash(callId)), eq(appointments.status, "held")),
		)
		.returning({
			id: appointments.id,
			organizationId: appointments.organizationId,
			revision: appointments.revision,
		});
	await recordEvents(
		tx,
		released.map((row) => ({
			appointmentId: row.id,
			organizationId: row.organizationId,
			actor: "patient",
			event: "expire",
			fromStatus: "held",
			toStatus: "expired",
			revision: row.revision,
			data: { reason: "released", by },
		})),
	);
	return released.length;
}

export interface PhonePatient {
	firstName: string;
	lastName: string;
	/** E.164. The practice has no other way to reach the person. */
	phone: string;
	isNew: boolean;
}

export type PhoneHold =
	| { status: "held"; appointmentId: string; typeName: string }
	| { status: "slot_taken"; alternatives: Date[] };

/** Holds a time at the practice for the caller; an earlier hold of the same call is released. */
export async function holdByPhone(
	rt: BookingRuntime,
	scope: CallScope,
	input: {
		calendarId: string;
		typeId: string;
		startsAt: Date;
		patient: PhonePatient;
		language: VoiceLanguage;
	},
): Promise<PhoneHold> {
	await ensureBookingConstraints(rt.db.$client);
	const { organizationId, practitionerId } = scope;
	const nowMs = rt.nowMs();
	const now = new Date(nowMs);
	const { patient } = input;
	const { phoneBidx } = patientIndexes(organizationId, { phone: patient.phone });
	if (!phoneBidx) throw new BookingError("INVALID_INPUT");
	await limit(rt, `voice-hold:${organizationId}:${phoneBidx}`, VOICE_SERVER_LIMITS.holdsPerPhone);

	const calendar = await findCalendar(rt.db, input.calendarId, {
		organizationId,
		practitionerId,
		openOnly: true,
	});
	const type = await findType(rt.db, calendar.id, input.typeId);
	// A visit at home needs a checked address: the practice takes the request and calls back.
	if (type.location === "home") throw new BookingError("INVALID_INPUT");
	const startMs = input.startsAt.getTime();
	if (!(await isOnGrid(rt.db, calendar, type, startMs, nowMs))) {
		throw new BookingError("INVALID_SLOT");
	}
	const coreType = toCoreType(type);
	const occupied = occupancy(coreType, startMs);
	const held = createHold(nowMs);
	const appointmentId = randomUUID();
	await ensureOrganizationKey(rt.db, organizationId);
	try {
		await practitionerTransaction(rt.db, practitionerId, async (tx) => {
			// Again under the lock: a structure may have taken the agenda of this place over.
			await findCalendar(tx, calendar.id, { openOnly: true });
			await releaseHolds(tx, scope.callId, now, "new_hold");
			const [live] = await tx
				.select({ n: count() })
				.from(appointments)
				.where(
					and(
						eq(appointments.practitionerId, practitionerId),
						eq(appointments.status, "held"),
						gt(appointments.expiresAt, now),
					),
				);
			const [mine] = await tx
				.select({ n: count() })
				.from(appointments)
				.where(
					and(
						eq(appointments.calendarId, calendar.id),
						eq(appointments.phoneBidx, phoneBidx),
						eq(appointments.source, "phone"),
						gt(appointments.startsAt, now),
						inArray(appointments.status, ["held", "pending", "confirmed"]),
						occupiesAt(now),
					),
				);
			if (
				(live?.n ?? 0) >= BOOKING_LIMITS.liveHoldsPerPractitioner ||
				(mine?.n ?? 0) >= VOICE_SERVER_LIMITS.activePerPhonePerCalendar
			) {
				throw new BookingError("RATE_LIMITED");
			}
			const range = {
				practitionerId,
				fromMs: occupied.fromMs,
				untilMs: occupied.untilMs,
			};
			await expireStaleOverlapping(tx, { ...range, nowMs, actor: "patient" });
			await assertTravelFree(tx, { ...range, travelMin: 0, nowMs });
			await assertNotBusyElsewhere(tx, { ...range, travelMin: 0 });
			// Turned to video since its times were given: the caller has no email for the link.
			if ((await videoTypeIds(tx, [type.id])).has(type.id)) {
				throw new BookingError("INVALID_INPUT");
			}
			await tx.insert(appointments).values({
				id: appointmentId,
				organizationId,
				calendarId: calendar.id,
				practitionerId,
				appointmentTypeId: type.id,
				kind: "appointment",
				typeName: type.name,
				location: "site",
				travelMin: 0,
				startsAt: new Date(startMs),
				endsAt: new Date(appointmentEnd(coreType, startMs)),
				occupiedFrom: new Date(occupied.fromMs),
				occupiedUntil: new Date(occupied.untilMs),
				status: held.status,
				expiresAt: new Date(held.expiresAtMs ?? nowMs),
				revision: 1,
				source: "phone",
				...(await sealAppointment(tx, organizationId, appointmentId, {
					firstName: patient.firstName,
					lastName: patient.lastName,
					phone: patient.phone,
				})),
				phoneBidx,
				patientLocale: input.language,
				patientIsNew: patient.isNew,
				browserKeyHash: callKeyHash(scope.callId),
				createdAt: now,
				updatedAt: now,
			});
			await recordEvents(tx, [
				{
					appointmentId,
					organizationId,
					actor: "patient",
					event: "hold",
					fromStatus: null,
					toStatus: "held",
					revision: 1,
					data: { by: "phone" },
				},
			]);
		});
	} catch (error) {
		if (!isExclusionViolation(error)) throw error;
		const alternatives = await nearestAlternatives(
			rt.db,
			calendar,
			type,
			startMs,
			nowMs,
			BOOKING_LIMITS.alternatives,
		);
		return { status: "slot_taken", alternatives: alternatives.map((ms) => new Date(ms)) };
	}
	refreshNextFreeLater(rt, practitionerId);
	return { status: "held", appointmentId, typeName: type.name };
}

/** The caller said no, hung up or was transferred: what the call held is free again. */
export async function releaseByPhone(rt: BookingRuntime, scope: CallScope): Promise<void> {
	const released = await practitionerTransaction(rt.db, scope.practitionerId, (tx) =>
		releaseHolds(tx, scope.callId, new Date(rt.nowMs()), "caller"),
	);
	if (released > 0) refreshNextFreeLater(rt, scope.practitionerId);
}

/**
 * The caller said yes to the time read back: the hold becomes an appointment, or a request when
 * the practice confirms by hand. Returns null when the hold lapsed meanwhile. Run again after a
 * crash, it finds the appointment already taken and only gives it a new code.
 */
export async function confirmByPhone(
	rt: BookingRuntime,
	scope: CallScope,
	appointmentId: string,
): Promise<{ startsAt: Date; pending: boolean; code: string } | null> {
	const nowMs = rt.nowMs();
	const otp = newOtp();
	const outcome = await practitionerTransaction(rt.db, scope.practitionerId, async (tx) => {
		const row = await lockAppointment(tx, appointmentId, scope.organizationId);
		const again =
			(row.status === "confirmed" || row.status === "pending") &&
			row.browserKeyHash === callKeyHash(scope.callId);
		if (!again && (row.status !== "held" || !row.expiresAt || row.expiresAt.getTime() <= nowMs)) {
			return null;
		}
		let booked = row;
		let outboxIds: string[] = [];
		if (!again) {
			const calendar = await findCalendar(tx, row.calendarId);
			const type = row.appointmentTypeId
				? await findType(tx, calendar.id, row.appointmentTypeId, true).catch(() => null)
				: null;
			const nonce = newManageNonce();
			const { row: updated } = await applyTransition(
				tx,
				row,
				{
					type: "verify",
					nowMs,
					manualValidation: needsManualValidation(calendar, type, row.patientIsNew),
				},
				{
					actor: "patient",
					data: { by: "phone" },
					set: {
						// Never sent to anyone: the cancellation by code goes through the same door.
						manageTokenHash: hashOpaqueToken(manageTokenFor(row.id, nonce)),
						manageTokenNonce: nonce,
						purgeAfter: new Date(row.endsAt.getTime() + calendar.retentionDays * DAY_MS),
					},
				},
			);
			booked = updated;
			const pending = updated.status === "pending";
			outboxIds = await enqueueOutbox(tx, [
				{
					organizationId: updated.organizationId,
					kind: pending ? "practice_request" : "practice_new",
					appointmentId: updated.id,
					revision: updated.revision,
					expectedStatuses: [updated.status],
				},
			]);
			await notify(tx, {
				to: { membersWho: { agenda: ["write"] } },
				organizationId: updated.organizationId,
				kind: pending ? "booking_request" : "booking_confirmed",
				params: { startsAt: updated.startsAt.getTime(), timeZone: calendar.timeZone },
				path: pending ? "/pro/aujourdhui" : "/pro/agenda",
				dedupeKey: `appointment:${updated.id}:${updated.status}`,
			});
		}
		const secret = { codeHash: otp.hash, codeSalt: otp.salt };
		await tx
			.insert(voiceBookings)
			.values({ appointmentId: booked.id, organizationId: booked.organizationId, ...secret })
			.onConflictDoUpdate({ target: voiceBookings.appointmentId, set: secret });
		return { booked, outboxIds };
	});
	if (!outcome) return null;
	drainLater(rt, outcome.outboxIds);
	refreshNextFreeLater(rt, scope.practitionerId);
	return {
		startsAt: outcome.booked.startsAt,
		pending: outcome.booked.status === "pending",
		code: otp.code,
	};
}

export type PhoneCancellation =
	| { status: "cancelled"; startsAt: Date }
	/** No such appointment, or a wrong code: the same answer, which tells nothing about anyone. */
	| { status: "not_found" }
	/** Too close to the appointment: the practice has to be called. */
	| { status: "too_late" };

/** Cancels an appointment taken by phone, by its local day, its time and its code. */
export async function cancelByPhone(
	rt: BookingRuntime,
	scope: CallScope,
	input: { date: string; time: string; code: string },
): Promise<PhoneCancellation> {
	const { organizationId, practitionerId } = scope;
	await limit(
		rt,
		`voice-cancel:${organizationId}:${input.date}T${input.time}`,
		VOICE_SERVER_LIMITS.codesPerTime,
	);
	await limit(rt, `voice-cancel:${organizationId}`, VOICE_SERVER_LIMITS.codesPerPractice);
	const zones = await rt.db
		.selectDistinct({ timeZone: calendars.timeZone })
		.from(calendars)
		.where(
			and(
				eq(calendars.organizationId, organizationId),
				eq(calendars.practitionerId, practitionerId),
			),
		);
	if (zones.length === 0) return { status: "not_found" };
	let starts: Date[];
	try {
		const day = parseLocalDate(input.date);
		const [hours = 0, minutes = 0] = input.time.split(":").map(Number);
		starts = zones.map(
			({ timeZone }) => new Date(localToInstant(day, hours * 60 + minutes, timeZone)),
		);
	} catch {
		return { status: "not_found" };
	}
	const rows = await rt.db
		.select({
			id: appointments.id,
			startsAt: appointments.startsAt,
			nonce: appointments.manageTokenNonce,
			codeHash: voiceBookings.codeHash,
			codeSalt: voiceBookings.codeSalt,
		})
		.from(voiceBookings)
		.innerJoin(appointments, eq(appointments.id, voiceBookings.appointmentId))
		.where(
			and(
				eq(voiceBookings.organizationId, organizationId),
				eq(appointments.practitionerId, practitionerId),
				inArray(appointments.startsAt, starts),
				inArray(appointments.status, ["pending", "confirmed"]),
				isNotNull(appointments.manageTokenNonce),
			),
		);
	const found = rows.find((row) => otpMatches(input.code, row.codeSalt, row.codeHash));
	if (!found?.nonce) return { status: "not_found" };
	try {
		await cancelManaged(rt, manageTokenFor(found.id, found.nonce));
	} catch (error) {
		if (error instanceof BookingError && error.code === "TRANSITION_REFUSED") {
			return { status: "too_late" };
		}
		throw error;
	}
	return { status: "cancelled", startsAt: found.startsAt };
}
