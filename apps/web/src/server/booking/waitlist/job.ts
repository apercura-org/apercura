import {
	type DayHalf,
	nextKnownFree,
	planWaitlistAlerts,
	WAITLIST_WAVE_MS,
	type WaitlistOffer,
	type WaitlistPerson,
	waitlistStart,
} from "@apercura/core/booking";
import { instantToLocalDate } from "@apercura/core/time";
import type { Database } from "@apercura/db";
import {
	appointments,
	appointmentTypes,
	calendars,
	waitlistAlerts,
	waitlistEntries,
} from "@apercura/db/schema";
import { and, asc, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { type CalendarRow, toCoreType } from "../availability";
import { BOOKING_LIMITS, inBookingMarket, runnable, waitlistEnabled } from "../config";
import { enqueueWaitlistMail } from "../outbox";
import { at } from "../sql-time";
import { sweepWaitlist } from "./lifecycle";
import { bookableStarts } from "./openings";

/** Calendars one run compares; the next run takes the ones checked longest ago. */
const CALENDARS_PER_RUN = 200;

/**
 * The waiting list, every tick: entries and alerts past their time are deleted, then the people
 * of each calendar are compared with the starts it really offers. Nothing listens to what freed a
 * slot (a cancellation, a refused or lapsed request, a removed block, wider hours): the offer
 * itself is read, so a run that failed or was missed is caught up by the next one.
 */
export async function runWaitlist(db: Database, nowMs: number) {
	const swept = await sweepWaitlist(db, nowMs);
	if (!waitlistEnabled()) {
		return { ...swept, calendars: 0, alerts: 0 };
	}
	const due = await db
		.select({ id: calendars.id })
		.from(calendars)
		.where(
			and(
				eq(calendars.status, "open"),
				eq(calendars.waitlistEnabled, true),
				inBookingMarket(),
				runnable(),
				sql`exists (
					select 1 from ${waitlistEntries}
					where ${waitlistEntries.calendarId} = ${calendars.id}
						and ${waitlistEntries.status} = 'active'
				)`,
			),
		)
		.orderBy(sql`${calendars.waitlistCheckedAt} asc nulls first`, asc(calendars.id))
		.limit(CALENDARS_PER_RUN);
	let alerts = 0;
	for (const { id } of due) {
		alerts += await planCalendar(db, id, nowMs);
	}
	return { ...swept, calendars: due.length, alerts };
}

/**
 * Compares one calendar in one transaction: its row is locked (another run skips it), then its
 * entries in the order of their registration. Writes the alerts and their emails together; the
 * outbox checks each slot once more when the email leaves.
 */
async function planCalendar(db: Database, calendarId: string, nowMs: number): Promise<number> {
	return db.transaction(async (tx) => {
		const [calendar]: CalendarRow[] = await tx
			.select()
			.from(calendars)
			.where(
				and(
					eq(calendars.id, calendarId),
					eq(calendars.status, "open"),
					eq(calendars.waitlistEnabled, true),
				),
			)
			.for("no key update", { skipLocked: true })
			.limit(1);
		if (!calendar) {
			return 0;
		}
		// By hand: the pass is not a change of the settings, `updated_at` stays.
		await tx.execute(sql`
			update care.calendars set waitlist_checked_at = ${at(nowMs)} where id = ${calendar.id}
		`);
		const entries = await tx
			.select()
			.from(waitlistEntries)
			.where(and(eq(waitlistEntries.calendarId, calendar.id), eq(waitlistEntries.status, "active")))
			.orderBy(asc(waitlistEntries.confirmedAt), asc(waitlistEntries.id))
			.limit(BOOKING_LIMITS.waitlistPerCalendar)
			.for("update", { skipLocked: true });
		if (entries.length === 0) {
			return 0;
		}

		const told = await tx
			.select()
			.from(waitlistAlerts)
			.where(
				and(
					eq(waitlistAlerts.calendarId, calendar.id),
					ne(waitlistAlerts.status, "skipped"),
					gt(waitlistAlerts.startsAt, new Date(nowMs)),
					or(
						isNull(waitlistAlerts.goneAt),
						eq(waitlistAlerts.status, "queued"),
						gt(waitlistAlerts.sentAt, new Date(nowMs - WAITLIST_WAVE_MS)),
					),
				),
			);
		const types = await tx
			.select()
			.from(appointmentTypes)
			.where(
				and(
					eq(appointmentTypes.calendarId, calendar.id),
					eq(appointmentTypes.active, true),
					inArray(appointmentTypes.id, [
						...new Set([...entries, ...told].map((row) => row.appointmentTypeId)),
					]),
				),
			);
		const lastDay = [
			instantToLocalDate(nowMs, calendar.timeZone).toString(),
			...entries.map((entry) => entry.lastDate),
			...told.map((alert) =>
				instantToLocalDate(alert.startsAt.getTime(), calendar.timeZone).toString(),
			),
		]
			.sort()
			.at(-1) as string;
		const offers = new Map<string, WaitlistOffer>();
		for (const type of types) {
			const starts = await bookableStarts(tx, calendar, type, lastDay, nowMs);
			offers.set(type.id, {
				type: toCoreType(type),
				starts: starts.map((ms) => waitlistStart(ms, calendar.timeZone)),
			});
		}

		// A start told of that is no longer offered: if it comes free again, it is news again.
		const isOffered = (alert: (typeof told)[number]) =>
			offers
				.get(alert.appointmentTypeId)
				?.starts.some((start) => start.ms === alert.startsAt.getTime()) ?? false;
		const gone = told.filter((alert) => alert.goneAt === null && !isOffered(alert));
		if (gone.length > 0) {
			await tx
				.update(waitlistAlerts)
				.set({ goneAt: new Date(nowMs) })
				.where(
					inArray(
						waitlistAlerts.id,
						gone.map((alert) => alert.id),
					),
				);
		}
		const goneIds = new Set(gone.map((alert) => alert.id));

		// Someone whose request waits for the practice is not told of other times meanwhile.
		const asking = new Map(
			(
				await tx
					.select({ emailBidx: appointments.emailBidx, bookedAt: appointments.bookedAt })
					.from(appointments)
					.where(
						and(
							eq(appointments.calendarId, calendar.id),
							eq(appointments.status, "pending"),
							gt(appointments.expiresAt, new Date(nowMs)),
							inArray(
								appointments.emailBidx,
								entries.map((entry) => entry.emailBidx),
							),
						),
					)
			).map((row) => [row.emailBidx, row.bookedAt?.getTime() ?? 0]),
		);
		const queued = new Set(
			told.filter((alert) => alert.status === "queued").map((alert) => alert.entryId),
		);
		const people = entries.map((entry): WaitlistPerson => {
			const person = {
				id: entry.id,
				typeId: entry.appointmentTypeId,
				lastDate: entry.lastDate,
				weekdays: entry.weekdays,
				dayHalves: entry.dayHalves as DayHalf[],
				knownFreeMs: entry.knownFreeAt?.getTime() ?? null,
				lastAlertMs: entry.lastAlertAt?.getTime() ?? null,
				onHold:
					queued.has(entry.id) ||
					(asking.get(entry.emailBidx) ?? 0) > (entry.confirmedAt?.getTime() ?? 0),
			};
			const offer = offers.get(person.typeId);
			return offer ? { ...person, knownFreeMs: nextKnownFree(person, offer.starts) } : person;
		});
		for (const [index, person] of people.entries()) {
			if (person.knownFreeMs !== (entries[index]?.knownFreeAt?.getTime() ?? null)) {
				await tx
					.update(waitlistEntries)
					.set({ knownFreeAt: person.knownFreeMs === null ? null : new Date(person.knownFreeMs) })
					.where(eq(waitlistEntries.id, person.id));
			}
		}

		const planned = planWaitlistAlerts({
			people,
			offers,
			told: told.map((alert) => ({
				entryId: alert.entryId,
				typeId: alert.appointmentTypeId,
				startMs: alert.startsAt.getTime(),
				toldMs: (alert.sentAt ?? alert.createdAt).getTime(),
				gone: alert.goneAt !== null || goneIds.has(alert.id),
			})),
			nowMs,
		});
		if (planned.length === 0) {
			return 0;
		}
		const rows = await tx
			.insert(waitlistAlerts)
			.values(
				planned.map((alert) => ({
					organizationId: calendar.organizationId,
					calendarId: calendar.id,
					entryId: alert.entryId,
					appointmentTypeId: alert.typeId,
					startsAt: new Date(alert.startMs),
					createdAt: new Date(nowMs),
				})),
			)
			.returning({ id: waitlistAlerts.id, entryId: waitlistAlerts.entryId });
		await enqueueWaitlistMail(
			tx,
			rows.map((alert) => ({
				organizationId: calendar.organizationId,
				kind: "waitlist_alert",
				entryId: alert.entryId ?? "",
				alertId: alert.id,
				dedupeKey: `waitlist_alert:${alert.id}`,
			})),
		);
		return rows.length;
	});
}
