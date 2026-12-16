import type { Database } from "@apercura/db";
import { waitlistAlerts, waitlistEntries } from "@apercura/db/schema";
import { and, eq, inArray, type SQL, sql } from "drizzle-orm";
import type { Transaction } from "~/server/db-executor";
import { at } from "../sql-time";

/*
 * How an entry of the waiting list ends: the row (the encrypted address, what suited the person,
 * their code and their queued emails) is deleted at once, and one is added to the calendar's
 * count for the month. None of it reads FEATURE_WAITLIST: turning the feature off never leaves
 * an address behind.
 */

type WaitlistEndReason =
	| "booked"
	| "expired"
	| "alert_limit"
	| "withdrawn"
	| "calendar_closed"
	| "undeliverable";

const DAY_MS = 86_400_000;
/** An address never confirmed is erased after this long, like the details of a hold. */
const UNCONFIRMED_RETENTION_MS = DAY_MS;
/** Most rows one statement of the sweep touches; the next tick takes the rest. */
const BATCH = 2_000;

/** Ends the active entries that match `scope`, in the caller's transaction. */
export async function endEntries(
	tx: Transaction,
	scope: SQL | undefined,
	reason: WaitlistEndReason,
	nowMs: number,
): Promise<number> {
	const ending = await tx
		.select({ id: waitlistEntries.id })
		.from(waitlistEntries)
		.where(and(eq(waitlistEntries.status, "active"), scope))
		.orderBy(waitlistEntries.id)
		.limit(BATCH)
		.for("update");
	if (ending.length === 0) {
		return 0;
	}
	const ids = ending.map((entry) => entry.id);
	// An alert that has not left yet no longer counts among the people told.
	await tx
		.update(waitlistAlerts)
		.set({ status: "skipped" })
		.where(and(inArray(waitlistAlerts.entryId, ids), eq(waitlistAlerts.status, "queued")));
	const ended = await tx.delete(waitlistEntries).where(inArray(waitlistEntries.id, ids)).returning({
		organizationId: waitlistEntries.organizationId,
		calendarId: waitlistEntries.calendarId,
	});
	const perCalendar = new Map<string, { organizationId: string; people: number }>();
	for (const { calendarId, organizationId } of ended) {
		const people = (perCalendar.get(calendarId)?.people ?? 0) + 1;
		perCalendar.set(calendarId, { organizationId, people });
	}
	const month = `${new Date(nowMs).toISOString().slice(0, 7)}-01`;
	// In id order, so two transactions that end entries of the same calendars never deadlock.
	for (const [calendarId, { organizationId, people }] of [...perCalendar].sort()) {
		await tx.execute(sql`
			insert into care.waitlist_ended_counts (organization_id, calendar_id, month, reason, people)
			values (${organizationId}, ${calendarId}::uuid, ${month}::date, ${reason}, ${people})
			on conflict (calendar_id, month, reason)
			do update set people = care.waitlist_ended_counts.people + excluded.people
		`);
	}
	return ended.length;
}

/** The person has an appointment in the calendar: they no longer wait for one. */
export async function endForBooking(
	tx: Transaction,
	booking: { calendarId: string; emailBidx: string | null },
	nowMs: number,
) {
	if (!booking.emailBidx) {
		return;
	}
	await endEntries(
		tx,
		and(
			eq(waitlistEntries.calendarId, booking.calendarId),
			eq(waitlistEntries.emailBidx, booking.emailBidx),
		),
		"booked",
		nowMs,
	);
}

/** A calendar stops offering the waiting list, or its practice closes: nobody waits any more. */
export async function closeWaitlist(
	tx: Transaction,
	scope: { calendarId: string } | { organizationId: string },
	nowMs: number,
) {
	const condition =
		"calendarId" in scope
			? eq(waitlistEntries.calendarId, scope.calendarId)
			: eq(waitlistEntries.organizationId, scope.organizationId);
	while ((await endEntries(tx, condition, "calendar_closed", nowMs)) === BATCH) {
		// The next batch.
	}
	await tx.delete(waitlistEntries).where(condition);
}

/**
 * What time alone ends: addresses never confirmed within a day, entries whose latest date is
 * past (in the calendar's time zone), and the alerts of starts a day old.
 */
export async function sweepWaitlist(db: Database, nowMs: number) {
	const unconfirmed = await db.execute(sql`
		delete from care.waitlist_entries where id in (
			select id from care.waitlist_entries
			where status = 'unconfirmed' and created_at <= ${at(nowMs - UNCONFIRMED_RETENTION_MS)}
			limit ${BATCH}
		)
	`);
	const expired = await db.transaction((tx) =>
		endEntries(
			tx,
			sql`${waitlistEntries.lastDate} < (
				select (${at(nowMs)} at time zone c.time_zone)::date
				from care.calendars c where c.id = ${waitlistEntries.calendarId}
			)`,
			"expired",
			nowMs,
		),
	);
	const alerts = await db.execute(sql`
		delete from care.waitlist_alerts where id in (
			select id from care.waitlist_alerts where starts_at <= ${at(nowMs - DAY_MS)} limit ${BATCH}
		)
	`);
	return { unconfirmed: unconfirmed.count ?? 0, expired, oldAlerts: alerts.count ?? 0 };
}
