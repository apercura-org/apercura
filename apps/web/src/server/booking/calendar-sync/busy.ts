import type { BusyInterval } from "@apercura/core/booking";
import { appointments, calendarBusy } from "@apercura/db/schema";
import { and, eq, gt, inArray, lt } from "drizzle-orm";
import type { Executor, Transaction } from "~/server/db-executor";
import { calendarSyncEnabled } from "./config";

/**
 * Times the practitioner's own calendars hold between two instants. They count for every place
 * they work at, as their appointments do.
 */
export async function externalBusy(
	db: Executor,
	practitionerId: number,
	fromMs: number,
	untilMs: number,
): Promise<BusyInterval[]> {
	if (!calendarSyncEnabled()) return [];
	const rows = await db
		.select({ startsAt: calendarBusy.startsAt, endsAt: calendarBusy.endsAt })
		.from(calendarBusy)
		.where(
			and(
				eq(calendarBusy.practitionerId, practitionerId),
				gt(calendarBusy.endsAt, new Date(fromMs)),
				lt(calendarBusy.startsAt, new Date(untilMs)),
			),
		);
	return rows.map((row) => ({ startMs: row.startsAt.getTime(), endMs: row.endsAt.getTime() }));
}

/** Which of these appointments share their time with something in the practitioner's own calendar. */
export async function busyElsewhere(
	db: Executor,
	appointmentIds: readonly string[],
): Promise<Set<string>> {
	if (!calendarSyncEnabled() || appointmentIds.length === 0) return new Set();
	const rows = await db
		.selectDistinct({ id: appointments.id })
		.from(appointments)
		.innerJoin(
			calendarBusy,
			and(
				eq(calendarBusy.practitionerId, appointments.practitionerId),
				lt(calendarBusy.startsAt, appointments.endsAt),
				gt(calendarBusy.endsAt, appointments.startsAt),
			),
		)
		.where(inArray(appointments.id, [...appointmentIds]));
	return new Set(rows.map((row) => row.id));
}

/** Raised inside the transaction like the overlap constraint's 23P01, so callers answer alike. */
class BusyElsewhereError extends Error {
	readonly code = "23P01";
	readonly constraint = "calendar_busy";
	constructor() {
		super("The practitioner's own calendar holds that time");
		this.name = "BusyElsewhereError";
	}
}

/**
 * Throws when the practitioner's own calendar holds part of the time a patient asks for, travel
 * before a home visit included. Runs in the practitioner's transaction, which a reading of the
 * calendar takes too: a time read just before is seen, one read just after finds the appointment
 * already there. The practice itself may book over its own calendar.
 */
export async function assertNotBusyElsewhere(
	tx: Transaction,
	entry: { practitionerId: number; fromMs: number; untilMs: number; travelMin: number },
): Promise<void> {
	const fromMs = entry.fromMs - entry.travelMin * 60_000;
	const busy = await externalBusy(tx, entry.practitionerId, fromMs, entry.untilMs);
	if (busy.length > 0) throw new BusyElsewhereError();
}
