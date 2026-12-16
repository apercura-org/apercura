import { effectiveStatus, planRound, proposeRound, type RoundStop } from "@apercura/core/booking";
import { localToInstant, parseLocalDate } from "@apercura/core/time";
import { appointments, homeVisits, places, sites } from "@apercura/db/schema";
import { and, asc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { type PatientField, readAppointmentPatients } from "~/server/phi";
import {
	actorOf,
	calendarScope,
	overrideHolds,
	practitionerOf,
	type StaffContext,
	withinScope,
} from "../agenda";
import { type CalendarRow, findCalendar } from "../availability";
import { BOOKING_LIMITS } from "../config";
import { ensureBookingConstraints } from "../constraints";
import { BookingError, isExclusionViolation } from "../errors";
import { COMMUNE_KINDS, communeNames } from "../home-visit";
import { practitionerTransaction } from "../locks";
import { refreshNextFreeLater } from "../next-free";
import { enqueueOutbox } from "../outbox";
import { drainLater } from "../outbox-worker";
import { type BookingRuntime, limit } from "../runtime";
import { type AppointmentRow, lifecycleEntry, lockAppointment, recordEvents } from "../transitions";
import { assertTravelFree } from "../travel";
import { endForBooking } from "../waitlist/lifecycle";
import { requireHomeRounds, storedSettings } from "./settings";
import { loadTravelTable } from "./travel-times";

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

/** Statuses of an entry that is, or was, part of the day. */
const IN_ROUND = ["pending", "confirmed", "completed", "no_show"];

export interface RoundDay {
	calendarId: string;
	/** Local day of the calendar, `YYYY-MM-DD`. */
	date: string;
}

type DayEntry = AppointmentRow & { movable: boolean };

/** The entries of a day with the stops they make, and the travel between any two of them. */
async function loadDay(
	rt: BookingRuntime,
	staff: StaffContext,
	input: RoundDay,
	fields: readonly PatientField[],
) {
	requireHomeRounds();
	// The same allowance as the agenda: each call decrypts and audits.
	await limit(rt, `agenda-list:${staff.userId}`, BOOKING_LIMITS.agendaListsPerUser);
	const calendar = await findCalendar(rt.db, input.calendarId, calendarScope(staff));
	let from: Date;
	let until: Date;
	try {
		const day = parseLocalDate(input.date);
		from = new Date(localToInstant(day, 0, calendar.timeZone));
		until = new Date(localToInstant(day.add({ days: 1 }), 0, calendar.timeZone));
	} catch {
		throw new BookingError("INVALID_INPUT");
	}
	const { scope } = staff;
	const rows = await rt.db
		.select({ entry: appointments, movable: homeVisits.movable })
		.from(appointments)
		.leftJoin(homeVisits, eq(homeVisits.appointmentId, appointments.id))
		.where(
			and(
				eq(appointments.organizationId, staff.organizationId),
				eq(appointments.calendarId, calendar.id),
				gte(appointments.startsAt, scope && scope.from > from ? scope.from : from),
				lt(appointments.startsAt, scope && scope.until < until ? scope.until : until),
				inArray(appointments.status, IN_ROUND),
			),
		)
		.orderBy(asc(appointments.startsAt));
	const nowMs = rt.nowMs();
	const entries = rows
		.map(({ entry, movable }): DayEntry => ({ ...entry, movable: movable ?? false }))
		.filter((entry) => IN_ROUND.includes(effectiveStatus(lifecycleEntry(entry), nowMs)));
	const visits = entries.filter((entry) => entry.location === "home" && entry.purgedAt === null);
	const patients = await readAppointmentPatients(
		rt.db,
		{
			organizationId: staff.organizationId,
			actor: actorOf(staff),
			userId: staff.userId,
			purpose: "agenda_list",
			requestId: rt.requestId,
			ipHash: rt.ipHash,
		},
		visits.map((visit) => visit.id),
		fields,
	);
	const [settings, base] = await Promise.all([
		storedSettings(rt, calendar.id),
		practiceCommune(rt, calendar),
	]);
	const placeOf = (entry: DayEntry) =>
		entry.location === "home"
			? (patients.get(entry.id)?.commune ?? null)
			: // Nobody knows where a block is spent.
				entry.kind === "block"
				? null
				: (base?.code ?? null);
	const stops = entries.map(
		(entry): RoundStop => ({
			id: entry.id,
			place: placeOf(entry),
			startMs: entry.startsAt.getTime(),
			beforeMin: (entry.startsAt.getTime() - entry.occupiedFrom.getTime()) / MINUTE_MS,
			stayMin:
				(entry.occupiedUntil.getTime() - entry.startsAt.getTime()) / MINUTE_MS - entry.travelMin,
			floorMin: entry.travelMin,
		}),
	);
	const codes = [base?.code ?? null, ...stops.map((stop) => stop.place)].filter(
		(code): code is string => code !== null,
	);
	const travel = await loadTravelTable(rt.db, codes, codes, settings.pace);
	return { calendar, entries, patients, stops, base, travel, settings, nowMs };
}

async function practiceCommune(rt: BookingRuntime, calendar: CalendarRow) {
	const [row] = await rt.db
		.select({ code: places.code, name: places.name })
		.from(sites)
		.innerJoin(places, eq(places.id, sites.placeId))
		.where(and(eq(sites.id, calendar.siteId), inArray(places.kind, COMMUNE_KINDS)))
		.limit(1);
	return row ?? null;
}

/**
 * Whether the practice may still give an entry another time: a visit to come, confirmed. A request
 * is answered first, against its own deadline.
 */
const isUpcoming = (entry: AppointmentRow, nowMs: number) =>
	entry.kind === "appointment" &&
	entry.location === "home" &&
	entry.status === "confirmed" &&
	entry.startsAt.getTime() > nowMs;

/**
 * `homeRounds.day`: the home visits of a day in order, with the address (decrypted and audited as
 * the agenda does), and the travel between them. The other entries only say that the time is
 * taken: they are not visits, so their patients stay unread.
 */
export async function readRound(rt: BookingRuntime, staff: StaffContext, input: RoundDay) {
	const day = await loadDay(rt, staff, input, [
		"firstName",
		"lastName",
		"phone",
		"address",
		"commune",
	]);
	const plan = planRound(day.stops, day.base?.code ?? null, day.travel);
	const communes = await communeNames(
		rt.db,
		[...day.patients.values()].map((patient) => patient.commune),
	);
	return {
		timeZone: day.calendar.timeZone,
		practiceCommune: day.base?.name ?? null,
		travelMode: day.settings.travelMode,
		returnMin: plan.returnMin,
		totalMin: plan.totalMin,
		stops: day.entries.map((entry, index) => {
			const patient = day.patients.get(entry.id);
			const leg = plan.legs[index] ?? { travelMin: 0, known: false, lateMin: 0 };
			return {
				id: entry.id,
				kind:
					entry.kind === "block"
						? ("block" as const)
						: entry.location === "home"
							? ("visit" as const)
							: ("practice" as const),
				startsAt: entry.startsAt,
				endsAt: entry.endsAt,
				typeName: entry.typeName,
				isPending: entry.status === "pending",
				revision: entry.revision,
				patient: patient
					? {
							firstName: patient.firstName,
							lastName: patient.lastName,
							phone: patient.phone,
							street: patient.address,
							communeName: patient.commune
								? (communes.get(patient.commune) ?? patient.commune)
								: null,
						}
					: null,
				travelMin: leg.travelMin,
				/** False when a commune is unknown: the fixed travel time stands in. */
				travelKnown: leg.known,
				lateMin: leg.lateMin,
				movable: entry.movable,
				canMove: isUpcoming(entry, day.nowMs),
			};
		}),
	};
}

/**
 * `homeRounds.proposal`: an order with less travel, where only the visits the practice marked may
 * change time. Null when there is none. Nothing is changed: {@link moveVisits} does.
 */
export async function proposeDay(rt: BookingRuntime, staff: StaffContext, input: RoundDay) {
	const day = await loadDay(rt, staff, input, ["commune"]);
	const proposal = proposeRound({
		stops: day.stops,
		movable: new Set(
			day.entries
				.filter((entry) => entry.movable && isUpcoming(entry, day.nowMs))
				.map((entry) => entry.id),
		),
		base: day.base?.code ?? null,
		travel: day.travel,
		earliestMs: day.nowMs,
	});
	return (
		proposal && {
			currentMin: proposal.currentMin,
			proposedMin: proposal.proposedMin,
			moves: proposal.moves.map((move) => ({
				appointmentId: move.id,
				startsAt: new Date(move.startMs),
			})),
		}
	);
}

/** `homeRounds.setMovable`: whether the practice may propose another time for a visit. */
export async function setMovable(
	rt: BookingRuntime,
	staff: StaffContext,
	input: { appointmentId: string; movable: boolean },
) {
	requireHomeRounds();
	const practitionerId = await practitionerOf(rt, input.appointmentId, staff);
	await practitionerTransaction(rt.db, practitionerId, async (tx) => {
		const row = await lockAppointment(tx, input.appointmentId, staff.organizationId);
		if (!isUpcoming(row, rt.nowMs())) {
			throw new BookingError("TRANSITION_REFUSED");
		}
		await tx
			.insert(homeVisits)
			.values({
				appointmentId: row.id,
				organizationId: row.organizationId,
				movable: input.movable,
			})
			.onConflictDoUpdate({
				target: homeVisits.appointmentId,
				set: { movable: input.movable },
			});
	});
	return { movable: input.movable };
}

export interface VisitMove {
	appointmentId: string;
	startsAt: Date;
	/** The revision the practice saw: an appointment changed since is not moved. */
	revision: number;
}

export type MoveResult =
	/** `toCall`: patients without a confirmed e-mail address, whom nobody has told. */
	{ status: "moved"; toCall: string[] } | { status: "slot_taken" };

/**
 * Far enough that a parked visit meets no appointment. In hours, the same length in every time
 * zone, so visits parked together keep their distances.
 */
const PARKED = sql`interval '8760000 hours'`;

/**
 * `homeRounds.move`: gives the times the practice confirmed, all of them or none. Two visits may
 * trade places, so they first leave the day together (the overlap constraint is checked row by
 * row), then each is checked against everything else as any write is. The patient gets the
 * message of a moved appointment; a time once given is fixed again.
 */
export async function moveVisits(
	rt: BookingRuntime,
	staff: StaffContext,
	input: { calendarId: string; moves: readonly VisitMove[] },
): Promise<MoveResult> {
	requireHomeRounds();
	await ensureBookingConstraints(rt.db.$client);
	const calendar = await findCalendar(rt.db, input.calendarId, calendarScope(staff));
	const nowMs = rt.nowMs();
	const now = new Date(nowMs);
	const moves = [...input.moves].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
	const ids = moves.map((move) => move.appointmentId);
	if (ids.length === 0 || new Set(ids).size !== ids.length) {
		throw new BookingError("INVALID_INPUT");
	}
	if (moves.some((move) => !withinScope(staff, move.startsAt.getTime()))) {
		throw new BookingError("OUTSIDE_ACCESS");
	}
	if (moves.some((move) => move.startsAt <= now)) {
		throw new BookingError("INVALID_INPUT");
	}
	try {
		const result = await practitionerTransaction(rt.db, calendar.practitionerId, async (tx) => {
			const planned: { row: AppointmentRow; startMs: number }[] = [];
			for (const move of moves) {
				const row = await lockAppointment(tx, move.appointmentId, staff.organizationId);
				const [visit] = await tx
					.select({ movable: homeVisits.movable })
					.from(homeVisits)
					.where(eq(homeVisits.appointmentId, row.id))
					.limit(1);
				if (row.calendarId !== calendar.id || !withinScope(staff, row.startsAt.getTime())) {
					throw new BookingError("NOT_FOUND");
				}
				if (!isUpcoming(row, nowMs) || !visit?.movable || row.revision !== move.revision) {
					throw new BookingError("TRANSITION_REFUSED");
				}
				planned.push({ row, startMs: move.startsAt.getTime() });
			}
			await tx
				.update(appointments)
				.set({
					startsAt: sql`${appointments.startsAt} + ${PARKED}`,
					endsAt: sql`${appointments.endsAt} + ${PARKED}`,
					occupiedFrom: sql`${appointments.occupiedFrom} + ${PARKED}`,
					occupiedUntil: sql`${appointments.occupiedUntil} + ${PARKED}`,
				})
				.where(inArray(appointments.id, ids));
			const outboxIds: string[] = [];
			const toCall: string[] = [];
			for (const { row, startMs } of planned) {
				const updated = await place(tx, staff, calendar, row, startMs, nowMs);
				if (row.emailVerifiedAt) {
					outboxIds.push(
						...(await enqueueOutbox(tx, [
							{
								organizationId: updated.organizationId,
								kind: "booking_rescheduled",
								appointmentId: updated.id,
								revision: updated.revision,
								expectedStatuses: [updated.status],
							},
						])),
					);
				} else {
					toCall.push(row.id);
				}
			}
			await tx
				.update(homeVisits)
				.set({ movable: false })
				.where(inArray(homeVisits.appointmentId, ids));
			return { outboxIds, toCall };
		});
		drainLater(rt, result.outboxIds);
		refreshNextFreeLater(rt, calendar.practitionerId);
		return { status: "moved", toCall: result.toCall };
	} catch (error) {
		if (isExclusionViolation(error)) {
			return { status: "slot_taken" };
		}
		throw error;
	}
}

/** Writes one visit at its new time, with the durations it was booked with. */
async function place(
	tx: Parameters<typeof lockAppointment>[0],
	staff: StaffContext,
	calendar: CalendarRow,
	row: AppointmentRow,
	startMs: number,
	nowMs: number,
): Promise<AppointmentRow> {
	const shift = startMs - row.startsAt.getTime();
	const moved = (date: Date) => new Date(date.getTime() + shift);
	const occupiedFrom = moved(row.occupiedFrom);
	const occupiedUntil = moved(row.occupiedUntil);
	const endsAt = moved(row.endsAt);
	const range = { fromMs: occupiedFrom.getTime(), untilMs: occupiedUntil.getTime() };
	await overrideHolds(tx, staff, row.practitionerId, range.fromMs, range.untilMs, nowMs);
	await assertTravelFree(tx, {
		practitionerId: row.practitionerId,
		...range,
		travelMin: row.travelMin,
		nowMs,
		excludeId: row.id,
		place: { calendarId: row.calendarId, location: row.location, appointmentId: row.id },
	});
	const [updated] = await tx
		.update(appointments)
		.set({
			startsAt: new Date(startMs),
			endsAt,
			occupiedFrom,
			occupiedUntil,
			revision: row.revision + 1,
			reminderSentAt: null,
			purgeAfter: new Date(endsAt.getTime() + calendar.retentionDays * DAY_MS),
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
			actor: actorOf(staff),
			event: "reschedule",
			fromStatus: row.status,
			toStatus: updated.status,
			revision: updated.revision,
			data: { from: row.startsAt.toISOString(), to: updated.startsAt.toISOString() },
		},
	]);
	if (updated.status === "confirmed" && updated.startsAt < row.startsAt) {
		// An earlier time is what the waiting list is for.
		await endForBooking(tx, updated, nowMs);
	}
	return updated;
}
