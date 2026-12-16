import {
	appointmentEnd,
	effectiveStatus,
	occupancy,
	PENDING_LEAD_MS,
	transition,
} from "@apercura/core/booking";
import {
	appointments,
	appointmentTypes,
	calendars,
	practitioners,
	sites,
} from "@apercura/db/schema";
import { and, eq, isNull } from "drizzle-orm";
import { replacedDaysOf, replacementsAt } from "~/server/locum/handover/public-name";
import { hashOpaqueToken, readAppointmentPatients } from "~/server/phi";
import { siteAddressLine } from "~/server/queries/site-address";
import { smsEnabled } from "~/server/sms/config";
import { smsReminderAwaited, withdrawSmsConsent } from "~/server/sms/consent";
import { videoAppointmentIds } from "~/server/teleconsultation/types";
import { callWindow } from "~/server/teleconsultation/window";
import {
	type AppointmentTypeRow,
	findCalendar,
	findType,
	isOnGrid,
	nearestAlternatives,
	slotGrid,
	toCoreType,
} from "./availability";
import { assertNotBusyElsewhere } from "./calendar-sync/busy";
import { BOOKING_LIMITS, bookingEnabled } from "./config";
import { ensureBookingConstraints } from "./constraints";
import { BookingError, isExclusionViolation } from "./errors";
import { communeNames } from "./home-visit";
import { practitionerTransaction } from "./locks";
import { refreshNextFreeLater } from "./next-free";
import { enqueueOutbox } from "./outbox";
import { drainLater } from "./outbox-worker";
import { addPatientMessage, patientThread } from "./patient-messages";
import { type BookingRuntime, limit } from "./runtime";
import {
	type AppointmentRow,
	applyTransition,
	expireStaleOverlapping,
	lifecycleEntry,
	lockAppointment,
	recordEvents,
} from "./transitions";
import { assertTravelFree } from "./travel";
import { endForBooking } from "./waitlist/lifecycle";

const DAY_MS = 86_400_000;

/**
 * The type an appointment moves with: today's durations, but the place and travel time frozen
 * when it was booked. A type that changed place since (a home visit turned into care at the
 * practice, or the reverse) cannot move the appointment: the address it holds, or lacks, would
 * no longer match. Refused with `TRANSITION_REFUSED`.
 */
function rescheduleType(row: AppointmentRow, type: AppointmentTypeRow): AppointmentTypeRow {
	if (type.location !== row.location) {
		throw new BookingError("TRANSITION_REFUSED", "LOCATION_CHANGED");
	}
	return { ...type, travelMin: row.travelMin };
}

/*
 * The patient's manage page (`/rdv#t=…`). Every procedure takes the token in a
 * POST body: mail scanners open links on their own, so nothing a GET reaches
 * may change an appointment.
 */

async function byToken(rt: BookingRuntime, token: string): Promise<AppointmentRow> {
	if (!bookingEnabled()) {
		throw new BookingError("BOOKING_DISABLED");
	}
	await limit(rt, rt.clientKey("booking-manage"), BOOKING_LIMITS.managePerIp);
	const [row] = await rt.db
		.select()
		.from(appointments)
		.where(
			and(
				eq(appointments.manageTokenHash, hashOpaqueToken(token)),
				eq(appointments.kind, "appointment"),
				isNull(appointments.purgedAt),
			),
		)
		.limit(1);
	if (!row) {
		throw new BookingError("NOT_FOUND");
	}
	return row;
}

async function cancellationCutoff(rt: BookingRuntime, row: AppointmentRow) {
	const calendar = await findCalendar(rt.db, row.calendarId);
	return { calendar, cutoffMin: calendar.cancellationCutoffMin };
}

/** `manage.get`: what the patient sees. Reading their own name is audited like any decryption. */
export async function getManaged(rt: BookingRuntime, token: string) {
	const row = await byToken(rt, token);
	const nowMs = rt.nowMs();
	const [place] = await rt.db
		.select({
			timeZone: calendars.timeZone,
			siteId: calendars.siteId,
			calendarStatus: calendars.status,
			titleCode: practitioners.titleCode,
			firstName: practitioners.firstName,
			lastName: practitioners.lastName,
			slug: practitioners.slug,
			siteName: sites.name,
			addressLine: siteAddressLine,
			postcode: sites.postcode,
			communeLabel: sites.communeLabel,
			phone: sites.phone,
		})
		.from(calendars)
		.innerJoin(practitioners, eq(practitioners.id, calendars.practitionerId))
		.innerJoin(sites, eq(sites.id, calendars.siteId))
		.where(eq(calendars.id, row.calendarId))
		.limit(1);
	const patient = (
		await readAppointmentPatients(
			rt.db,
			{
				organizationId: row.organizationId,
				actor: "patient",
				purpose: "manage",
				requestId: rt.requestId,
				ipHash: rt.ipHash,
			},
			[row.id],
			// A home visit shows its commune ("À domicile — Lyon"), never the street.
			row.location === "home" ? ["firstName", "lastName", "commune"] : ["firstName", "lastName"],
		)
	).get(row.id);
	const commune = patient?.commune
		? ((await communeNames(rt.db, [patient.commune])).get(patient.commune) ?? null)
		: null;
	const { cutoffMin } = await cancellationCutoff(rt, row);
	const [currentType] = row.appointmentTypeId
		? await rt.db
				.select({ location: appointmentTypes.location })
				.from(appointmentTypes)
				.where(eq(appointmentTypes.id, row.appointmentTypeId))
				.limit(1)
		: [];
	const canCancel = transition(lifecycleEntry(row), {
		type: "cancel_by_patient",
		nowMs,
		cancellationCutoffMin: cutoffMin,
	}).ok;
	const replaced = await replacedDaysOf(rt.db.$client, row.practitionerId, nowMs);
	const smsReminder = await smsReminderAwaited(rt.db, row.id);
	const byVideo = (await videoAppointmentIds(rt.db, [row.id])).has(row.id);
	return {
		appointmentId: row.id,
		status: effectiveStatus(lifecycleEntry(row), nowMs),
		startsAt: row.startsAt,
		endsAt: row.endsAt,
		timeZone: place?.timeZone ?? "Europe/Paris",
		typeName: row.typeName,
		/** `home`: the care happens at the patient's address, in `homeCommune`. */
		location: row.location === "home" ? ("home" as const) : ("site" as const),
		homeCommune: commune,
		/** Held by video: when its link opens and closes. */
		video: byVideo ? callWindow(row) : null,
		calendarId: row.calendarId,
		typeId: row.appointmentTypeId,
		pendingUntil: row.status === "pending" ? row.expiresAt : null,
		practitioner: place
			? {
					titleCode: place.titleCode,
					firstName: place.firstName,
					lastName: place.lastName,
					slug: place.slug,
				}
			: null,
		site: place
			? {
					name: place.siteName,
					addressLine: place.addressLine,
					postcode: place.postcode,
					communeLabel: place.communeLabel,
					/**
					 * E.164 number of the place: past the cutoff, the patient calls. Shown even where the
					 * page's owner hid its phone on public pages (`ownerShowsPhone`): that choice is about
					 * the public, not a patient the practice has booked.
					 */
					phone: place.phone,
				}
			: null,
		patient: { firstName: patient?.firstName ?? null, lastName: patient?.lastName ?? null },
		/** An address typed by the practice that the patient has not confirmed yet. */
		needsConfirmation: row.source === "practice" && row.emailVerifiedAt === null,
		/** The days someone else receives the patients: said before the appointment moves there. */
		replacements: place ? replacementsAt(replaced, place.siteId) : [],
		canCancel,
		/** The patient agreed to a reminder by text message, which has not left yet. */
		smsReminder,
		/** Online cancellation and moves close this many minutes before the start. */
		cancellationCutoffMin: cutoffMin,
		canReschedule:
			canCancel &&
			row.appointmentTypeId !== null &&
			place?.calendarStatus === "open" &&
			currentType?.location === row.location,
		/** The messages with the practice, read here; null where there are none to show or write. */
		messages: await patientThread(rt, row),
	};
}

/** `manage.sendMessage`: the patient writes to the practice; answers the thread as it now is. */
export async function sendManagedMessage(
	rt: BookingRuntime,
	input: { token: string; text: string },
) {
	const row = await byToken(rt, input.token);
	await addPatientMessage(rt, row, input.text);
	return patientThread(rt, row);
}

/**
 * `manage.confirm`: the patient confirms an address the practice typed (the first email to it
 * was neutral). Until then, no reminder or detailed email goes to that address.
 */
export async function confirmManagedEmail(rt: BookingRuntime, token: string) {
	const row = await byToken(rt, token);
	const nowMs = rt.nowMs();
	if (row.emailVerifiedAt) {
		return { confirmed: true };
	}
	await practitionerTransaction(rt.db, row.practitionerId, async (tx) => {
		const locked = await lockAppointment(tx, row.id);
		if (locked.emailVerifiedAt) {
			return;
		}
		await tx
			.update(appointments)
			.set({ emailVerifiedAt: new Date(nowMs) })
			.where(eq(appointments.id, locked.id));
		await recordEvents(tx, [
			{
				appointmentId: locked.id,
				organizationId: locked.organizationId,
				actor: "patient",
				event: "confirm_email",
				fromStatus: locked.status,
				toStatus: locked.status,
				revision: locked.revision,
			},
		]);
	});
	return { confirmed: true };
}

/**
 * `manage.declineSms`: the patient no longer wants the reminder by text message they agreed to when
 * booking. The appointment does not change.
 */
export async function declineManagedSms(rt: BookingRuntime, token: string) {
	if (!smsEnabled()) {
		throw new BookingError("NOT_FOUND");
	}
	const row = await byToken(rt, token);
	await rt.db.transaction((tx) => withdrawSmsConsent(tx, row.id, new Date(rt.nowMs())));
	return { smsReminder: false as const };
}

/** `manage.cancel`: `pending` at any time; `confirmed` before the cutoff or within 10 minutes. */
export async function cancelManaged(rt: BookingRuntime, token: string) {
	const found = await byToken(rt, token);
	const nowMs = rt.nowMs();
	const { cutoffMin } = await cancellationCutoff(rt, found);
	const ids = await practitionerTransaction(rt.db, found.practitionerId, async (tx) => {
		const row = await lockAppointment(tx, found.id);
		const notify = row.emailVerifiedAt !== null;
		const { row: updated } = await applyTransition(
			tx,
			row,
			{ type: "cancel_by_patient", nowMs, cancellationCutoffMin: cutoffMin },
			{ actor: "patient" },
		);
		return enqueueOutbox(tx, [
			...(notify
				? [
						{
							organizationId: updated.organizationId,
							kind: "booking_cancelled_by_patient" as const,
							appointmentId: updated.id,
							revision: updated.revision,
							expectedStatuses: ["cancelled_by_patient"],
						},
					]
				: []),
			{
				organizationId: updated.organizationId,
				kind: "practice_cancelled",
				appointmentId: updated.id,
				revision: updated.revision,
				expectedStatuses: ["cancelled_by_patient"],
			},
		]);
	});
	drainLater(rt, ids);
	refreshNextFreeLater(rt, found.practitionerId);
	return { status: "cancelled_by_patient" as const };
}

/** `manage.slots`: free starts of the same type, the patient's own appointment not counted. */
export async function managedSlots(
	rt: BookingRuntime,
	input: { token: string; fromDate: string; days: number },
) {
	const row = await byToken(rt, input.token);
	if (!row.appointmentTypeId) {
		throw new BookingError("NOT_FOUND");
	}
	const calendar = await findCalendar(rt.db, row.calendarId, { openOnly: true });
	const type = rescheduleType(row, await findType(rt.db, calendar.id, row.appointmentTypeId));
	const { free, taken } = await slotGrid(
		rt.db,
		calendar,
		type,
		{ fromDate: input.fromDate, days: input.days },
		rt.nowMs(),
		{ excludeAppointmentId: row.id },
	);
	return {
		timeZone: calendar.timeZone,
		slots: free.map((ms) => new Date(ms)),
		/** Grid starts that cannot be booked: start instants only, never who holds them. */
		taken: taken.map((ms) => new Date(ms)),
	};
}

export type RescheduleResult =
	| { status: "rescheduled"; startsAt: Date; revision: number }
	| { status: "slot_taken"; alternatives: Date[] };

/**
 * `manage.reschedule`: moves the appointment in place (`revision + 1`), allowed while the patient
 * could still cancel. The overlap constraint checks the new range against everyone else.
 */
export async function rescheduleManaged(
	rt: BookingRuntime,
	input: { token: string; startsAt: Date },
): Promise<RescheduleResult> {
	await ensureBookingConstraints(rt.db.$client);
	const found = await byToken(rt, input.token);
	const nowMs = rt.nowMs();
	if (!found.appointmentTypeId) {
		throw new BookingError("NOT_FOUND");
	}
	const calendar = await findCalendar(rt.db, found.calendarId, { openOnly: true });
	const type = rescheduleType(found, await findType(rt.db, calendar.id, found.appointmentTypeId));
	const startMs = input.startsAt.getTime();
	if (!(await isOnGrid(rt.db, calendar, type, startMs, nowMs))) {
		throw new BookingError("INVALID_SLOT");
	}
	const occupied = occupancy(toCoreType(type), startMs);
	const endMs = appointmentEnd(toCoreType(type), startMs);
	try {
		const result = await practitionerTransaction(rt.db, found.practitionerId, async (tx) => {
			const row = await lockAppointment(tx, found.id);
			// Again under the lock: the appointment may have been handed over, its agenda stopped.
			await findCalendar(tx, row.calendarId, { openOnly: true });
			const allowed = transition(lifecycleEntry(row), {
				type: "cancel_by_patient",
				nowMs,
				cancellationCutoffMin: calendar.cancellationCutoffMin,
			});
			if (!allowed.ok) {
				throw new BookingError("TRANSITION_REFUSED", allowed.error.code);
			}
			let expiresAt = row.expiresAt;
			if (row.status === "pending") {
				const latest = startMs - PENDING_LEAD_MS;
				expiresAt = new Date(Math.min(row.expiresAt?.getTime() ?? latest, latest));
				if (expiresAt.getTime() <= nowMs) {
					throw new BookingError("TRANSITION_REFUSED", "VALIDATION_WINDOW_CLOSED");
				}
			}
			await expireStaleOverlapping(tx, {
				practitionerId: row.practitionerId,
				fromMs: occupied.fromMs,
				untilMs: occupied.untilMs,
				nowMs,
				actor: "patient",
				excludeId: row.id,
			});
			await assertTravelFree(tx, {
				practitionerId: row.practitionerId,
				fromMs: occupied.fromMs,
				untilMs: occupied.untilMs,
				travelMin: row.travelMin,
				nowMs,
				excludeId: row.id,
				place: { calendarId: row.calendarId, location: row.location, appointmentId: row.id },
			});
			await assertNotBusyElsewhere(tx, {
				practitionerId: row.practitionerId,
				fromMs: occupied.fromMs,
				untilMs: occupied.untilMs,
				travelMin: row.travelMin,
			});
			const [updated] = await tx
				.update(appointments)
				.set({
					startsAt: new Date(startMs),
					endsAt: new Date(endMs),
					occupiedFrom: new Date(occupied.fromMs),
					occupiedUntil: new Date(occupied.untilMs),
					typeName: type.name,
					expiresAt,
					revision: row.revision + 1,
					reminderSentAt: null,
					purgeAfter: new Date(endMs + calendar.retentionDays * DAY_MS),
					updatedAt: new Date(nowMs),
				})
				.where(eq(appointments.id, row.id))
				.returning();
			if (!updated) {
				throw new BookingError("NOT_FOUND");
			}
			await recordEvents(tx, [
				{
					appointmentId: row.id,
					organizationId: row.organizationId,
					actor: "patient",
					event: "reschedule",
					fromStatus: row.status,
					toStatus: updated.status,
					revision: updated.revision,
					data: { from: row.startsAt.toISOString(), to: updated.startsAt.toISOString() },
				},
			]);
			const ids = await enqueueOutbox(tx, [
				{
					organizationId: updated.organizationId,
					kind: "booking_rescheduled",
					appointmentId: updated.id,
					revision: updated.revision,
					expectedStatuses: [updated.status],
				},
				{
					organizationId: updated.organizationId,
					kind: "practice_rescheduled",
					appointmentId: updated.id,
					revision: updated.revision,
					expectedStatuses: [updated.status],
				},
			]);
			if (updated.status === "confirmed" && updated.startsAt < row.startsAt) {
				// An earlier time is what the waiting list is for.
				await endForBooking(tx, updated, nowMs);
			}
			return { updated, ids };
		});
		drainLater(rt, result.ids);
		refreshNextFreeLater(rt, found.practitionerId);
		return {
			status: "rescheduled",
			startsAt: result.updated.startsAt,
			revision: result.updated.revision,
		};
	} catch (error) {
		if (isExclusionViolation(error)) {
			const alternatives = await nearestAlternatives(
				rt.db,
				calendar,
				type,
				startMs,
				nowMs,
				BOOKING_LIMITS.alternatives,
				found.id,
			);
			return { status: "slot_taken", alternatives: alternatives.map((ms) => new Date(ms)) };
		}
		throw error;
	}
}
