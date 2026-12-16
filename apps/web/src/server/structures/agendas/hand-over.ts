import {
	appointmentMessages,
	appointments,
	appointmentTypes,
	availabilityExceptions,
	availabilityRules,
	calendars,
	homeRoundSettings,
	homeVisits,
	videoAppointmentTypes,
} from "@apercura/db/schema";
import { and, asc, eq, sql } from "drizzle-orm";
import { enqueueCalendarWrites } from "../../booking/calendar-sync/writes";
import { followThreads } from "../../booking/patient-messages";
import { at } from "../../booking/sql-time";
import { recordEvents } from "../../booking/transitions";
import { closeWaitlist } from "../../booking/waitlist/lifecycle";
import type { Transaction } from "../../db-executor";
import { type AuditContext, moveAppointmentMessages, moveAppointmentPatients } from "../../phi";
import { callUnderWay, stillExpected } from "./access";

/*
 * Moving an agenda between a practitioner's practice and a structure. Each side has its own
 * calendar at the place: the one that stops keeps what is past, under its own key, until its
 * retention; the one that takes over receives what is still to come, encrypted again under its own.
 * An appointment keeps its id, so the patient's link and emails go on working.
 *
 * Everything here runs in the transaction of `practitionerTransaction`, or under the locks of a
 * closure: no booking of the practitioner happens meanwhile.
 */

type CalendarRow = typeof calendars.$inferSelect;

/**
 * What `moveUpcoming` does with each table of schema `care` that names an appointment. A table
 * added by another module must be decided here: `hand-over.test.ts` compares this with the schema.
 *
 * - `moves`: the row only changes organization;
 * - `sealed`: it also holds what the organization's key made, made again with the other's;
 * - `own rule`: see `moveUpcoming`.
 */
export const APPOINTMENT_TABLES = {
	appointment_events: "moves",
	message_threads: "moves",
	outbox: "moves",
	sms_consents: "moves",
	// The room stays open and the patient's link leads to it: neither depends on the organization.
	video_consultations: "moves",
	// The code cancels on the phone line of whoever has the appointment. A structure has no phone
	// assistant: the code opens nothing there, and works again if the appointment comes back.
	voice_bookings: "moves",
	appointment_messages: "sealed",
	home_visits: "sealed",
	calendar_writes: "own rule",
	otp_challenges: "own rule",
	sms_outbox: "own rule",
} as const satisfies Record<string, "moves" | "sealed" | "own rule">;

const MOVING_TABLES = Object.entries(APPOINTMENT_TABLES).flatMap(([table, rule]) =>
	rule === "moves" ? [table] : [],
);

/** Who decided, for the appointment's history and both access logs. */
export interface HandOverActor {
	/** `user:<id>`. */
	actor: string;
	userId: string;
	requestId?: string | null;
	ipHash?: string | null;
}

/** Appointments and requests that are not over, in one agenda; nor is one still held by video. */
export async function upcomingCount(tx: Transaction, calendarId: string, nowMs: number) {
	const [row] = await tx.execute<{ n: number }>(sql`
		select count(*)::int as n from care.appointments a
		where a.calendar_id = ${calendarId}::uuid and a.kind = 'appointment'
			and a.status in ('pending', 'confirmed') and ${stillExpected(nowMs)}
	`);
	return row?.n ?? 0;
}

/**
 * Stops an agenda: no more bookings, the patients still typing cannot finish (an `overridden` hold
 * is never revived) and nobody waits for a slot any more. Its appointments stay as they are.
 */
export async function stopCalendar(
	tx: Transaction,
	calendar: { id: string; organizationId: string },
	{ actor, nowMs }: { actor: string; nowMs: number },
) {
	await tx
		.update(calendars)
		.set({ status: "paused", updatedAt: new Date(nowMs) })
		.where(and(eq(calendars.id, calendar.id), eq(calendars.status, "open")));
	const holds = await tx.execute<{ id: string; revision: number }>(sql`
		update care.appointments
		set status = 'expired', expiry_reason = 'overridden', revision = revision + 1,
			updated_at = ${at(nowMs)}
		where calendar_id = ${calendar.id}::uuid and status = 'held'
		returning id, revision
	`);
	await recordEvents(
		tx,
		[...holds].map((row) => ({
			appointmentId: row.id,
			organizationId: calendar.organizationId,
			actor,
			event: "expire",
			fromStatus: "held",
			toStatus: "expired",
			revision: row.revision,
			data: { reason: "overridden" },
		})),
	);
	await closeWaitlist(tx, { calendarId: calendar.id }, nowMs);
}

/**
 * Lifts the blocks still to come of an agenda nobody runs any more. The overlap constraint covers
 * every place the practitioner works at, so a meeting left there would close their own agenda.
 */
export async function liftBlocks(
	tx: Transaction,
	calendar: { id: string; organizationId: string },
	{ actor, nowMs }: { actor: string; nowMs: number },
) {
	const blocks = await tx.execute<{ id: string; revision: number }>(sql`
		update care.appointments
		set status = 'cancelled_by_practice', revision = revision + 1, updated_at = ${at(nowMs)}
		where calendar_id = ${calendar.id}::uuid and kind = 'block' and status = 'confirmed'
			and ends_at > ${at(nowMs)}
		returning id, revision
	`);
	await recordEvents(
		tx,
		[...blocks].map((row) => ({
			appointmentId: row.id,
			organizationId: calendar.organizationId,
			actor,
			event: "cancel_by_practice",
			fromStatus: "confirmed",
			toStatus: "cancelled_by_practice",
			revision: row.revision,
			data: { reason: "agenda_ended" },
		})),
	);
}

/** Whether a type is held by video, whatever FEATURE_TELECONSULTATION says now. */
async function isVideoType(tx: Transaction, typeId: string) {
	const [row] = await tx
		.select({ id: videoAppointmentTypes.appointmentTypeId })
		.from(videoAppointmentTypes)
		.where(eq(videoAppointmentTypes.appointmentTypeId, typeId));
	return row !== undefined;
}

/** A copy of a type in another calendar. Held by video, it stays so: patients are sent no address. */
async function copyType(
	tx: Transaction,
	{ id, createdAt: _created, updatedAt: _updated, ...type }: typeof appointmentTypes.$inferSelect,
	target: CalendarRow,
	changes: { active?: boolean } = {},
) {
	const { organizationId } = target;
	const [copy] = await tx
		.insert(appointmentTypes)
		.values({ ...type, ...changes, organizationId, calendarId: target.id })
		.returning({ id: appointmentTypes.id });
	if (!copy) throw new Error("The appointment type could not be copied");
	if (await isVideoType(tx, id)) {
		await tx.insert(videoAppointmentTypes).values({ appointmentTypeId: copy.id, organizationId });
	}
	return copy.id;
}

/**
 * Copies reasons, weekly hours, exceptions, the types named by their new ids, and how travel is
 * counted: the home visits offered would otherwise leave less time than those already taken.
 */
async function copySetup(tx: Transaction, source: CalendarRow, target: CalendarRow) {
	const owned = { organizationId: target.organizationId, calendarId: target.id };
	const types = await tx
		.select()
		.from(appointmentTypes)
		.where(eq(appointmentTypes.calendarId, source.id))
		.orderBy(asc(appointmentTypes.position), asc(appointmentTypes.createdAt));
	const copies = new Map<string, string>();
	for (const type of types) copies.set(type.id, await copyType(tx, type, target));
	const renamed = (ids: readonly string[]) =>
		ids.flatMap((id) => {
			const copy = copies.get(id);
			return copy ? [copy] : [];
		});
	const rules = await tx
		.select()
		.from(availabilityRules)
		.where(eq(availabilityRules.calendarId, source.id));
	if (rules.length > 0) {
		await tx.insert(availabilityRules).values(
			rules.map(({ id: _id, createdAt: _created, typeIds, ...rule }) => ({
				...rule,
				...owned,
				typeIds: renamed(typeIds),
			})),
		);
	}
	const exceptions = await tx
		.select()
		.from(availabilityExceptions)
		.where(eq(availabilityExceptions.calendarId, source.id));
	if (exceptions.length > 0) {
		await tx.insert(availabilityExceptions).values(
			exceptions.map(({ id: _id, createdAt: _created, typeIds, ...exception }) => ({
				...exception,
				...owned,
				typeIds: renamed(typeIds),
			})),
		);
	}
	const [rounds] = await tx
		.select({ travelMode: homeRoundSettings.travelMode, pace: homeRoundSettings.pace })
		.from(homeRoundSettings)
		.where(eq(homeRoundSettings.calendarId, source.id));
	if (rounds) await tx.insert(homeRoundSettings).values({ ...owned, ...rounds });
}

/** The organization's calendar for this practitioner at this place, if it ever had one. */
export async function calendarAt(
	tx: Transaction,
	place: { organizationId: string; practitionerId: number; siteId: number },
): Promise<CalendarRow | null> {
	const [row] = await tx
		.select()
		.from(calendars)
		.where(
			and(
				eq(calendars.organizationId, place.organizationId),
				eq(calendars.practitionerId, place.practitionerId),
				eq(calendars.siteId, place.siteId),
			),
		)
		.limit(1);
	return row ?? null;
}

/**
 * The calendar an organization takes over with, at the place of `source`: the one it already had
 * there, or a copy of its settings. Never open: whoever runs it now turns online booking on once
 * they have looked at it.
 */
export async function takeOverCalendar(
	tx: Transaction,
	source: CalendarRow,
	organizationId: string,
): Promise<CalendarRow> {
	const existing = await calendarAt(tx, { ...source, organizationId });
	if (existing) return existing;
	const [target] = await tx
		.insert(calendars)
		.values({
			organizationId,
			practitionerId: source.practitionerId,
			siteId: source.siteId,
			timeZone: source.timeZone,
			status: "paused",
			minNoticeMin: source.minNoticeMin,
			horizonDays: source.horizonDays,
			stepMin: source.stepMin,
			manualValidation: source.manualValidation,
			acceptsNewPatients: source.acceptsNewPatients,
			cancellationCutoffMin: source.cancellationCutoffMin,
			requirePhone: source.requirePhone,
			askFirstVisit: source.askFirstVisit,
			patientMessagesEnabled: source.patientMessagesEnabled,
			retentionDays: source.retentionDays,
			publicInstructions: source.publicInstructions,
		})
		.returning();
	if (!target) throw new Error("The calendar could not be created");
	await copySetup(tx, source, target);
	return target;
}

/**
 * The reason of a moved appointment in its new agenda: the same one (name, duration, place or
 * video), or a copy that is not offered to patients.
 */
async function typeIn(tx: Transaction, target: CalendarRow, typeId: string) {
	const [type] = await tx
		.select()
		.from(appointmentTypes)
		.where(eq(appointmentTypes.id, typeId))
		.limit(1);
	if (!type) return null;
	const video = sql`exists (
		select 1 from care.video_appointment_types v where v.appointment_type_id = ${appointmentTypes.id}
	)`;
	const [same] = await tx
		.select({ id: appointmentTypes.id })
		.from(appointmentTypes)
		.where(
			and(
				eq(appointmentTypes.calendarId, target.id),
				eq(appointmentTypes.name, type.name),
				eq(appointmentTypes.durationMin, type.durationMin),
				eq(appointmentTypes.location, type.location),
				sql`${video} = ${await isVideoType(tx, type.id)}`,
			),
		)
		.orderBy(asc(appointmentTypes.position))
		.limit(1);
	return same?.id ?? copyType(tx, type, target, { active: false });
}

/**
 * Moves what is still to come of one agenda into another: appointments, requests and blocks that
 * have not started. Nothing is cancelled and no patient is written to: their appointment is the
 * same, at the same place, with the same professional. Returns how many patients are expected.
 *
 * A consultation by video may be under way before its time. It stays with those who hold it, whose
 * page speaks for their organization, like any appointment that has started. Unless the source
 * closes (`closing`): the call then moves, so that the practitioner can still end it.
 */
export async function moveUpcoming(
	tx: Transaction,
	input: {
		source: CalendarRow;
		target: CalendarRow;
		by: HandOverActor;
		nowMs: number;
		closing?: boolean;
	},
): Promise<number> {
	const { source, target, by, nowMs, closing = false } = input;
	// Before looking at the calls: none is opened meanwhile.
	await tx.execute(sql`
		select 1 from care.video_consultations v join care.appointments a on a.id = v.appointment_id
		where a.calendar_id = ${source.id}::uuid and a.status = 'confirmed'
		for update of v
	`);
	const toCome = sql`${appointments.startsAt} > ${at(nowMs)}`;
	const underWay = callUnderWay(sql`${appointments.id}`);
	const rows = await tx
		.select({
			id: appointments.id,
			kind: appointments.kind,
			status: appointments.status,
			revision: appointments.revision,
			typeId: appointments.appointmentTypeId,
		})
		.from(appointments)
		.where(
			and(
				eq(appointments.calendarId, source.id),
				sql`${appointments.status} in ('pending', 'confirmed')`,
				closing ? sql`(${toCome} or ${underWay})` : sql`${toCome} and not ${underWay}`,
			),
		)
		.orderBy(asc(appointments.startsAt))
		.for("update");
	if (rows.length === 0) return 0;
	const audit: AuditContext = {
		organizationId: source.organizationId,
		actor: by.actor,
		userId: by.userId,
		purpose: "agenda_handover",
		requestId: by.requestId ?? null,
		ipHash: by.ipHash ?? null,
	};
	const expected = rows.filter((row) => row.kind === "appointment");
	const patients = await moveAppointmentPatients(
		tx,
		audit,
		target.organizationId,
		expected.map((row) => row.id),
	);
	// Before the rows change calendar: the event written into the practitioner's own calendar is
	// found by the agenda they leave, and goes with it.
	const events = rows.map((row) => ({
		appointmentId: row.id,
		organizationId: target.organizationId,
		actor: by.actor,
		event: "hand_over",
		fromStatus: row.status,
		toStatus: row.status,
		revision: row.revision,
	}));
	await enqueueCalendarWrites(tx, events);

	const types = new Map<string, string | null>();
	for (const row of rows) {
		if (row.typeId && !types.has(row.typeId)) {
			types.set(row.typeId, await typeIn(tx, target, row.typeId));
		}
		// The revision does not move: patients see no change, and their waiting emails stay valid.
		await tx
			.update(appointments)
			.set({
				organizationId: target.organizationId,
				calendarId: target.id,
				appointmentTypeId: row.typeId ? (types.get(row.typeId) ?? null) : null,
				updatedAt: new Date(nowMs),
				...patients.get(row.id)?.columns,
			})
			.where(eq(appointments.id, row.id));
	}
	const ids = sql.join(
		rows.map((row) => sql`${row.id}::uuid`),
		sql`, `,
	);
	for (const table of MOVING_TABLES) {
		await tx.execute(sql`
			update ${sql.raw(`care.${table}`)} set organization_id = ${target.organizationId}
			where appointment_id in (${ids})
		`);
	}
	// Codes already used or lapsed, sealed under the key of the agenda they leave.
	await tx.execute(sql`delete from care.otp_challenges where appointment_id in (${ids})`);
	// A text message still to leave is sent, and paid for, by who has the appointment then. One
	// that left, or may have, stays counted where it was paid for; its row keeps a second one from
	// leaving, whoever runs the agenda.
	await tx.execute(sql`
		update care.sms_outbox set organization_id = ${target.organizationId}
		where appointment_id in (${ids}) and status = 'pending'
	`);
	for (const [id, { communeBidx }] of patients) {
		await tx
			.update(homeVisits)
			.set({ organizationId: target.organizationId, communeBidx })
			.where(eq(homeVisits.appointmentId, id));
	}
	const moved = expected.map((row) => row.id);
	const texts = await moveAppointmentMessages(tx, audit, target.organizationId, moved);
	for (const [id, textEnc] of texts) {
		await tx
			.update(appointmentMessages)
			.set({ organizationId: target.organizationId, textEnc })
			.where(eq(appointmentMessages.id, id));
	}
	await followThreads(tx, source.organizationId, moved);
	await recordEvents(tx, events);
	return expected.length;
}
