import { randomUUID } from "node:crypto";
import {
	type AppointmentStatus,
	appointmentEnd,
	createPracticeEntry,
	effectiveStatus,
	occupancy,
} from "@apercura/core/booking";
import {
	appointments,
	appointmentTypes,
	availabilityRules,
	calendars,
	places,
	practitioners,
	sites,
	structureAgendas,
} from "@apercura/db/schema";
import { and, asc, eq, gte, inArray, lt, ne, sql } from "drizzle-orm";
import type { Locale } from "~/i18n/locales";
import type { AgendaScope } from "~/server/auth/access";
import type { Transaction } from "~/server/db-executor";
import {
	ensureOrganizationKey,
	hashOpaqueToken,
	manageTokenFor,
	newManageNonce,
	normalizePatientEmail,
	normalizePatientPhone,
	patientIndexes,
	readAppointmentPatients,
	sealAppointment,
} from "~/server/phi";
import { siteAddressLine } from "~/server/queries/site-address";
import { hostingOf } from "~/server/structures/agendas/access";
import { bookByVideo, videoAppointmentIds, videoTypeIds } from "~/server/teleconsultation/types";
import { findCalendar, findType, toCoreType } from "./availability";
import { busyElsewhere } from "./calendar-sync/busy";
import { BOOKING_LIMITS } from "./config";
import { ensureBookingConstraints } from "./constraints";
import { BookingError, isExclusionViolation, isUniqueViolation } from "./errors";
import { recordVisitPlace } from "./home-rounds/visit-places";
import { areaCommunes, checkHomeAddress, communeNames, type HomeAddressInput } from "./home-visit";
import { practitionerTransaction } from "./locks";
import { refreshNextFreeLater } from "./next-free";
import { enqueueOutbox, type OutboxEntry } from "./outbox";
import { drainLater } from "./outbox-worker";
import { entryThreads } from "./patient-messages";
import { type BookingRuntime, limit } from "./runtime";
import { at } from "./sql-time";
import {
	type AppointmentRow,
	applyTransition,
	expireStaleOverlapping,
	lifecycleEntry,
	lockAppointment,
	recordEvents,
} from "./transitions";
import { assertTravelFree } from "./travel";
import { waitlistCounts } from "./waitlist/counts";
import { endForBooking } from "./waitlist/lifecycle";

const DAY_MS = 86_400_000;

/** The signed-in staff member, organization read from the database by `memberProcedure`. */
export interface StaffContext {
	organizationId: string;
	userId: string;
	/**
	 * A locum's temporary access: one practitioner, and only what starts within its window. Null for
	 * the practice's own team. Outside it, a calendar or an entry is answered as unknown.
	 */
	scope: AgendaScope | null;
}

export const withinScope = ({ scope }: StaffContext, startMs: number, endMs = startMs) =>
	scope === null || (startMs >= scope.from.getTime() && endMs <= scope.until.getTime());

export const actorOf = (staff: StaffContext) => `user:${staff.userId}`;

/**
 * Staff may override a patient's temporary hold, never a `pending` or `confirmed` entry: live
 * holds overlapping the range are expired (`overridden`) before the insert, and the overlap
 * constraint still refuses anything else.
 */
export async function overrideHolds(
	tx: Transaction,
	staff: StaffContext,
	practitionerId: number,
	fromMs: number,
	untilMs: number,
	nowMs: number,
) {
	await expireStaleOverlapping(tx, {
		practitionerId,
		fromMs,
		untilMs,
		nowMs,
		actor: actorOf(staff),
	});
	const rows = await tx.execute<{ id: string; organization_id: string; revision: number }>(sql`
		with victims as (
			select id from care.appointments
			where practitioner_id = ${practitionerId} and status = 'held'
				and tstzrange(occupied_from, occupied_until, '[)')
					&& tstzrange(${at(fromMs)}, ${at(untilMs)}, '[)')
			for update
		)
		update care.appointments a
		set status = 'expired', expiry_reason = 'overridden', revision = a.revision + 1,
			updated_at = ${at(nowMs)}
		from victims where a.id = victims.id
		returning a.id, a.organization_id, a.revision
	`);
	await recordEvents(
		tx,
		[...rows].map((row) => ({
			appointmentId: row.id,
			organizationId: row.organization_id,
			actor: actorOf(staff),
			event: "expire",
			fromStatus: "held",
			toStatus: "expired",
			revision: row.revision,
			data: { reason: "overridden" },
		})),
	);
}

/** `agenda.list`: entries of the organization in a range, patient data decrypted (and audited). */
export async function listAgenda(
	rt: BookingRuntime,
	staff: StaffContext,
	input: {
		calendarId?: string | undefined;
		from: Date;
		to: Date;
		/** Only entries stored with these statuses (e.g. the requests waiting for an answer). */
		statuses?: readonly AppointmentStatus[] | undefined;
	},
) {
	const span = input.to.getTime() - input.from.getTime();
	if (span <= 0 || span > BOOKING_LIMITS.agendaMaxDays * DAY_MS) {
		throw new BookingError("INVALID_INPUT");
	}
	// Per person, not per IP: a hospital ward shares one address.
	await limit(rt, `agenda-list:${staff.userId}`, BOOKING_LIMITS.agendaListsPerUser);
	if (input.calendarId) {
		await findCalendar(rt.db, input.calendarId, calendarScope(staff));
	}
	const { scope } = staff;
	const from = scope && scope.from > input.from ? scope.from : input.from;
	const to = scope && scope.until < input.to ? scope.until : input.to;
	const rows = await rt.db
		.select()
		.from(appointments)
		.where(
			and(
				eq(appointments.organizationId, staff.organizationId),
				input.calendarId ? eq(appointments.calendarId, input.calendarId) : undefined,
				scope ? eq(appointments.practitionerId, scope.practitionerId) : undefined,
				gte(appointments.startsAt, from),
				lt(appointments.startsAt, to),
				ne(appointments.status, "expired"),
				input.statuses?.length ? inArray(appointments.status, [...input.statuses]) : undefined,
			),
		)
		.orderBy(asc(appointments.startsAt));
	const nowMs = rt.nowMs();
	// A live hold is someone still typing their details: nothing to read yet.
	const withPatient = rows.filter(
		(row) => row.kind === "appointment" && row.purgedAt === null && row.status !== "held",
	);
	const audit = {
		organizationId: staff.organizationId,
		actor: actorOf(staff),
		userId: staff.userId,
		purpose: "agenda_list",
		requestId: rt.requestId,
		ipHash: rt.ipHash,
	};
	const patients = await readAppointmentPatients(
		rt.db,
		audit,
		withPatient.map((row) => row.id),
		["firstName", "lastName", "email", "phone"],
	);
	// The address of a home visit is read (and logged) for home visits only.
	const addresses = await readAppointmentPatients(
		rt.db,
		audit,
		withPatient.filter((row) => row.location === "home").map((row) => row.id),
		["address", "commune"],
	);
	const communes = await communeNames(
		rt.db,
		[...addresses.values()].map((address) => address.commune),
	);
	const homeOf = (address: { address: string | null; commune: string | null } | undefined) =>
		address && (address.address || address.commune)
			? {
					street: address.address,
					communeCode: address.commune,
					communeName: address.commune ? (communes.get(address.commune) ?? null) : null,
				}
			: null;
	const overlaps = await busyElsewhere(
		rt.db,
		rows.filter((row) => row.kind === "appointment").map((row) => row.id),
	);
	const threads = await entryThreads(rt, rows);
	const byVideo = await videoAppointmentIds(
		rt.db,
		withPatient.map((row) => row.id),
	);
	return rows
		.map((row) => ({ row, status: effectiveStatus(lifecycleEntry(row), nowMs) }))
		.filter(({ status }) => status !== "expired")
		.map(({ row, status }) => {
			const patient = patients.get(row.id);
			return {
				id: row.id,
				calendarId: row.calendarId,
				kind: row.kind as "appointment" | "block",
				status,
				source: row.source,
				typeName: row.typeName,
				/** `home`: a home visit, at the patient's address (shown to the practice only). */
				location: row.location === "home" ? ("home" as const) : ("site" as const),
				/** Held by video: no one comes to the practice. */
				video: byVideo.has(row.id),
				startsAt: row.startsAt,
				endsAt: row.endsAt,
				expiresAt: row.expiresAt,
				revision: row.revision,
				patient: patient
					? {
							firstName: patient.firstName,
							lastName: patient.lastName,
							email: patient.email,
							phone: patient.phone,
							isNew: row.patientIsNew,
							emailConfirmed: row.emailVerifiedAt !== null,
							home: homeOf(addresses.get(row.id)),
						}
					: null,
				/** Emails could not be delivered: call the patient. */
				unreachable: row.patientUnreachableAt !== null,
				/** The practitioner's own calendar holds something else at that time. */
				busyElsewhere: (status === "pending" || status === "confirmed") && overlaps.has(row.id),
				/** The thread with the patient, null where there is none to open. */
				messages: threads.get(row.id) ?? null,
			};
		});
}

export interface CreateEntryInput {
	calendarId: string;
	typeId: string;
	startsAt: Date;
	patient: {
		firstName: string;
		lastName: string;
		email?: string | null;
		phone?: string | null;
		homeAddress?: HomeAddressInput | null;
	};
	locale: Locale;
	idempotencyKey?: string | null;
}

export type StaffWriteResult =
	| { status: "created"; appointmentId: string }
	| { status: "slot_taken" };

/**
 * `agenda.create`: an appointment taken by phone, confirmed at once. It ignores availability
 * rules, never the overlap constraint. An email address typed by the practice first gets a
 * neutral message with a confirmation link (a typo would otherwise send health data to a
 * stranger).
 */
export async function createEntry(
	rt: BookingRuntime,
	staff: StaffContext,
	input: CreateEntryInput,
): Promise<StaffWriteResult> {
	await ensureBookingConstraints(rt.db.$client);
	const calendar = await findCalendar(rt.db, input.calendarId, calendarScope(staff));
	if (!withinScope(staff, input.startsAt.getTime())) throw new BookingError("OUTSIDE_ACCESS");
	const type = await findType(rt.db, calendar.id, input.typeId, true);
	const firstName = input.patient.firstName.trim();
	const lastName = input.patient.lastName.trim();
	const email = input.patient.email?.trim() ? normalizePatientEmail(input.patient.email) : null;
	const phone = input.patient.phone?.trim() ? normalizePatientPhone(input.patient.phone) : null;
	if (
		!firstName ||
		!lastName ||
		(input.patient.email?.trim() && !email) ||
		(input.patient.phone?.trim() && !phone)
	) {
		throw new BookingError("INVALID_INPUT");
	}
	// A practice may leave the address out (it knows it); one it types must be in the area.
	const home = checkHomeAddress(type, input.patient.homeAddress, { required: false });
	const nowMs = rt.nowMs();
	const startMs = input.startsAt.getTime();
	const coreType = toCoreType(type);
	const occupied = occupancy(coreType, startMs);
	const endMs = appointmentEnd(coreType, startMs);
	const travelMin = coreType.travelMin ?? 0;
	const state = createPracticeEntry(nowMs);
	const id = randomUUID();
	const nonce = newManageNonce();
	const { emailBidx, phoneBidx } = patientIndexes(staff.organizationId, { email, phone });

	try {
		await ensureOrganizationKey(rt.db, staff.organizationId);
		const ids = await practitionerTransaction(rt.db, calendar.practitionerId, async (tx) => {
			await assertRunning(tx, calendar);
			await overrideHolds(
				tx,
				staff,
				calendar.practitionerId,
				occupied.fromMs,
				occupied.untilMs,
				nowMs,
			);
			await assertTravelFree(tx, {
				practitionerId: calendar.practitionerId,
				fromMs: occupied.fromMs,
				untilMs: occupied.untilMs,
				travelMin,
				nowMs,
				place: { calendarId: calendar.id, location: type.location, commune: home?.communeCode },
			});
			const sealed = await sealAppointment(tx, staff.organizationId, id, {
				firstName,
				lastName,
				email,
				phone,
				...(home ? { address: home.street, commune: home.communeCode } : {}),
			});
			await tx.insert(appointments).values({
				id,
				organizationId: staff.organizationId,
				calendarId: calendar.id,
				practitionerId: calendar.practitionerId,
				appointmentTypeId: type.id,
				kind: "appointment",
				typeName: type.name,
				location: type.location === "home" ? "home" : "site",
				travelMin,
				startsAt: new Date(startMs),
				endsAt: new Date(endMs),
				occupiedFrom: new Date(occupied.fromMs),
				occupiedUntil: new Date(occupied.untilMs),
				status: state.status,
				bookedAt: new Date(nowMs),
				revision: 1,
				idempotencyKey: input.idempotencyKey ?? null,
				source: "practice",
				createdByUserId: staff.userId,
				...sealed,
				emailBidx,
				phoneBidx,
				patientLocale: input.locale,
				manageTokenHash: hashOpaqueToken(manageTokenFor(id, nonce)),
				manageTokenNonce: nonce,
				purgeAfter: new Date(endMs + calendar.retentionDays * DAY_MS),
				createdAt: new Date(nowMs),
				updatedAt: new Date(nowMs),
			});
			if (type.location === "home") {
				await recordVisitPlace(tx, {
					appointmentId: id,
					organizationId: staff.organizationId,
					commune: home?.communeCode ?? null,
				});
			}
			await bookByVideo(tx, { id, organizationId: staff.organizationId, typeId: type.id });
			await recordEvents(tx, [
				{
					appointmentId: id,
					organizationId: staff.organizationId,
					actor: actorOf(staff),
					event: "create",
					fromStatus: null,
					toStatus: state.status,
					revision: 1,
				},
			]);
			await endForBooking(tx, { calendarId: calendar.id, emailBidx }, nowMs);
			return email
				? enqueueOutbox(tx, [
						{
							organizationId: staff.organizationId,
							kind: "practice_entry",
							appointmentId: id,
							revision: null,
							expectedStatuses: ["confirmed"],
							dedupeKey: `practice_entry:${id}`,
						},
					])
				: [];
		});
		drainLater(rt, ids);
		refreshNextFreeLater(rt, calendar.practitionerId);
		return { status: "created", appointmentId: id };
	} catch (error) {
		if (isExclusionViolation(error)) {
			return { status: "slot_taken" };
		}
		if (isUniqueViolation(error, "appointments_idempotency_key_uq")) {
			throw new BookingError("IDEMPOTENCY_CONFLICT");
		}
		throw error;
	}
}

/** `agenda.block`: a one-off block (meeting, absence), protected by the same constraint. */
export async function blockTime(
	rt: BookingRuntime,
	staff: StaffContext,
	input: { calendarId: string; startsAt: Date; endsAt: Date },
): Promise<StaffWriteResult> {
	await ensureBookingConstraints(rt.db.$client);
	const calendar = await findCalendar(rt.db, input.calendarId, calendarScope(staff));
	const fromMs = input.startsAt.getTime();
	const untilMs = input.endsAt.getTime();
	if (!(untilMs > fromMs) || untilMs - fromMs > 31 * DAY_MS) {
		throw new BookingError("INVALID_INPUT");
	}
	if (!withinScope(staff, fromMs, untilMs)) throw new BookingError("OUTSIDE_ACCESS");
	const nowMs = rt.nowMs();
	const id = randomUUID();
	try {
		await practitionerTransaction(rt.db, calendar.practitionerId, async (tx) => {
			await assertRunning(tx, calendar);
			await overrideHolds(tx, staff, calendar.practitionerId, fromMs, untilMs, nowMs);
			// A block is an absence: it must leave the travel before a home visit free.
			await assertTravelFree(tx, {
				practitionerId: calendar.practitionerId,
				fromMs,
				untilMs,
				travelMin: 0,
				nowMs,
			});
			await tx.insert(appointments).values({
				id,
				organizationId: staff.organizationId,
				calendarId: calendar.id,
				practitionerId: calendar.practitionerId,
				kind: "block",
				startsAt: input.startsAt,
				endsAt: input.endsAt,
				occupiedFrom: input.startsAt,
				occupiedUntil: input.endsAt,
				status: "confirmed",
				bookedAt: new Date(nowMs),
				source: "practice",
				createdByUserId: staff.userId,
				createdAt: new Date(nowMs),
				updatedAt: new Date(nowMs),
			});
			await recordEvents(tx, [
				{
					appointmentId: id,
					organizationId: staff.organizationId,
					actor: actorOf(staff),
					event: "block",
					fromStatus: null,
					toStatus: "confirmed",
					revision: 1,
				},
			]);
		});
	} catch (error) {
		if (isExclusionViolation(error)) {
			return { status: "slot_taken" };
		}
		throw error;
	}
	refreshNextFreeLater(rt, calendar.practitionerId);
	return { status: "created", appointmentId: id };
}

/** Whether detailed emails may go to the patient's address (proved, or typed by the patient). */
const mayEmailPatient = (row: AppointmentRow) => row.emailVerifiedAt !== null;

/** `agenda.cancel`: cancels an appointment or a block, optionally with a message to the patient. */
export async function cancelEntry(
	rt: BookingRuntime,
	staff: StaffContext,
	input: { appointmentId: string; message?: string | null },
) {
	const nowMs = rt.nowMs();
	if (input.message?.trim()) {
		await ensureOrganizationKey(rt.db, staff.organizationId);
	}
	const practitionerId = await practitionerOf(rt, input.appointmentId, staff);
	const result = await practitionerTransaction(rt.db, practitionerId, async (tx) => {
		const row = await lockAppointment(tx, input.appointmentId, staff.organizationId);
		const message = input.message?.trim() ? input.message.trim() : null;
		const sealed =
			message && row.kind === "appointment"
				? await sealAppointment(tx, staff.organizationId, row.id, { practiceMessage: message })
				: {};
		const outbox = (next: { revision: number }): OutboxEntry[] =>
			row.kind === "appointment" && mayEmailPatient(row)
				? [
						{
							organizationId: row.organizationId,
							kind: "booking_cancelled_by_practice",
							appointmentId: row.id,
							revision: next.revision,
							expectedStatuses: ["cancelled_by_practice"],
						},
					]
				: [];
		await applyTransition(
			tx,
			row,
			{ type: "cancel_by_practice", nowMs },
			{ actor: actorOf(staff), set: sealed, outbox: (next) => outbox(next) },
		);
		return row;
	});
	drainLater(rt, await pendingOutboxOf(rt, result.id));
	refreshNextFreeLater(rt, result.practitionerId);
	return { status: "cancelled_by_practice" as const };
}

/** `agenda.decide`: accepts or declines a pending request. */
export async function decideRequest(
	rt: BookingRuntime,
	staff: StaffContext,
	input: { appointmentId: string; decision: "approve" | "decline" },
) {
	const nowMs = rt.nowMs();
	const practitionerId = await practitionerOf(rt, input.appointmentId, staff);
	const row = await practitionerTransaction(rt.db, practitionerId, async (tx) => {
		const locked = await lockAppointment(tx, input.appointmentId, staff.organizationId);
		const approve = input.decision === "approve";
		const { row: updated } = await applyTransition(
			tx,
			locked,
			{ type: approve ? "confirm" : "decline", nowMs },
			{
				actor: actorOf(staff),
				outbox: (next) => [
					{
						organizationId: locked.organizationId,
						kind: approve ? "booking_accepted" : "booking_declined",
						appointmentId: locked.id,
						revision: next.revision,
						expectedStatuses: [next.status],
					},
				],
			},
		);
		if (approve) {
			await endForBooking(tx, updated, nowMs);
		}
		return updated;
	});
	drainLater(rt, await pendingOutboxOf(rt, row.id));
	refreshNextFreeLater(rt, row.practitionerId);
	return { status: row.status };
}

/** `agenda.noShow`: the patient did not come (after the start only). */
export async function markNoShow(
	rt: BookingRuntime,
	staff: StaffContext,
	input: { appointmentId: string },
) {
	const nowMs = rt.nowMs();
	const practitionerId = await practitionerOf(rt, input.appointmentId, staff);
	await practitionerTransaction(rt.db, practitionerId, async (tx) => {
		const row = await lockAppointment(tx, input.appointmentId, staff.organizationId);
		await applyTransition(tx, row, { type: "mark_no_show", nowMs }, { actor: actorOf(staff) });
	});
	return { status: "no_show" as const };
}

/**
 * Nothing new in an agenda a structure no longer runs: its practitioner agreed until the end of
 * the agreement, and what was already booked is all that is left to honour. Asked under the
 * practitioner's lock, which the end of an agreement takes too.
 */
async function assertRunning(tx: Transaction, calendar: { id: string; organizationId: string }) {
	const hosting = await hostingOf(tx, calendar);
	if (hosting === "ending" || hosting === "over") throw new BookingError("AGENDA_NOT_READY");
}

/** The calendars the caller may name. */
export const calendarScope = ({ organizationId, scope }: StaffContext) => ({
	organizationId,
	...(scope ? { practitionerId: scope.practitionerId } : {}),
});

/**
 * The practitioner of an entry the caller may change (it never changes), to lock their agenda.
 */
export async function practitionerOf(
	rt: BookingRuntime,
	appointmentId: string,
	{ organizationId, scope }: StaffContext,
): Promise<number> {
	const [row] = await rt.db
		.select({ practitionerId: appointments.practitionerId })
		.from(appointments)
		.where(
			and(
				eq(appointments.id, appointmentId),
				eq(appointments.organizationId, organizationId),
				scope
					? and(
							eq(appointments.practitionerId, scope.practitionerId),
							gte(appointments.startsAt, scope.from),
							lt(appointments.startsAt, scope.until),
						)
					: undefined,
			),
		)
		.limit(1);
	if (!row) {
		throw new BookingError("NOT_FOUND");
	}
	return row.practitionerId;
}

async function pendingOutboxOf(rt: BookingRuntime, appointmentId: string): Promise<string[]> {
	const rows = await rt.db.execute<{ id: string }>(
		sql`select id from care.outbox where appointment_id = ${appointmentId} and status = 'pending'`,
	);
	return [...rows].map((row) => row.id);
}

/**
 * `agenda.calendars`: what every member with agenda access needs to draw the agenda (assistants
 * included): calendars with their site, time zone, appointment types and weekly opening windows.
 * No patient data.
 */
export async function listAgendaCalendars(rt: BookingRuntime, staff: StaffContext) {
	const rows = await rt.db
		.select({
			id: calendars.id,
			practitionerId: calendars.practitionerId,
			siteId: calendars.siteId,
			timeZone: calendars.timeZone,
			status: calendars.status,
			stepMin: calendars.stepMin,
			manualValidation: calendars.manualValidation,
			siteName: sql<string | null>`coalesce(${sites.name}, ${sites.finessName})`,
			addressLine: siteAddressLine,
			postcode: sites.postcode,
			placeName: places.name,
			/** Whose agenda it is: a structure runs several. */
			practitioner: {
				titleCode: practitioners.titleCode,
				civilityCode: practitioners.civilityCode,
				firstName: practitioners.firstName,
				lastName: practitioners.lastName,
			},
			/** Run by a structure: `accepted`, or `ending` (nothing new). Null: no such agreement. */
			hosting: structureAgendas.status,
		})
		.from(calendars)
		.innerJoin(sites, eq(sites.id, calendars.siteId))
		.innerJoin(practitioners, eq(practitioners.id, calendars.practitionerId))
		.leftJoin(places, eq(places.id, sites.placeId))
		.leftJoin(structureAgendas, eq(structureAgendas.calendarId, calendars.id))
		.where(
			and(
				eq(calendars.organizationId, staff.organizationId),
				staff.scope ? eq(calendars.practitionerId, staff.scope.practitionerId) : undefined,
			),
		)
		.orderBy(asc(calendars.createdAt));
	if (rows.length === 0) {
		return [];
	}
	const ids = rows.map((row) => row.id);
	const [types, rules, waiting] = await Promise.all([
		rt.db
			.select({
				id: appointmentTypes.id,
				calendarId: appointmentTypes.calendarId,
				name: appointmentTypes.name,
				durationMin: appointmentTypes.durationMin,
				active: appointmentTypes.active,
				location: appointmentTypes.location,
				serviceAreaCodes: appointmentTypes.serviceAreaCodes,
			})
			.from(appointmentTypes)
			.where(inArray(appointmentTypes.calendarId, ids))
			.orderBy(asc(appointmentTypes.position), asc(appointmentTypes.createdAt)),
		rt.db
			.select({
				calendarId: availabilityRules.calendarId,
				weekday: availabilityRules.weekday,
				startTime: availabilityRules.startTime,
				endTime: availabilityRules.endTime,
				validFrom: availabilityRules.validFrom,
				validUntil: availabilityRules.validUntil,
			})
			.from(availabilityRules)
			.where(inArray(availabilityRules.calendarId, ids)),
		waitlistCounts(rt.db, staff.organizationId),
	]);
	const communes = new Map(
		(await areaCommunes(rt.db, [...new Set(types.flatMap((type) => type.serviceAreaCodes))])).map(
			(commune) => [commune.code, commune.name],
		),
	);
	const byVideo = await videoTypeIds(
		rt.db,
		types.map((type) => type.id),
	);
	return rows.map((row) => ({
		...row,
		types: types
			.filter((type) => type.calendarId === row.id)
			.map(({ serviceAreaCodes, ...type }) => ({
				...type,
				location: type.location === "home" ? ("home" as const) : ("site" as const),
				/** Held by video: the patient needs an email address, where the link goes. */
				video: byVideo.has(type.id),
				/** Home visits: the communes of the area, to note a patient's address. */
				serviceArea: serviceAreaCodes.map((code) => ({ code, name: communes.get(code) ?? code })),
			})),
		rules: rules.filter((rule) => rule.calendarId === row.id),
		/**
		 * People on the waiting list by reason, and only how many; null where it is not offered.
		 */
		waitlist: waiting.get(row.id) ?? null,
	}));
}
