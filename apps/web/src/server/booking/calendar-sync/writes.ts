import { calendarLinks, calendarWrites } from "@apercura/db/schema";
import { and, eq, sql } from "drizzle-orm";
import type { Executor } from "~/server/db-executor";
import { calendarSyncEnabled } from "./config";

/** Changes of a confirmed appointment that leave its event as it is. */
const SILENT = new Set(["complete", "mark_no_show", "confirm_email"]);

/**
 * Queues the appointments whose event must follow (created, moved or deleted) in the external
 * calendar of their own calendar, when the practitioner turned writing on. Called where every
 * lifecycle event is recorded, in the same transaction.
 */
export async function enqueueCalendarWrites(
	db: Executor,
	events: readonly {
		appointmentId: string;
		event: string;
		fromStatus: string | null;
		toStatus: string | null;
	}[],
): Promise<void> {
	if (!calendarSyncEnabled()) return;
	const ids = events
		.filter(
			({ event, fromStatus, toStatus }) =>
				(fromStatus === "confirmed" || toStatus === "confirmed") && !SILENT.has(event),
		)
		.map(({ appointmentId }) => sql`${appointmentId}::uuid`);
	if (ids.length > 0) {
		await enqueue(db, sql`a.id in (${sql.join(ids, sql`, `)})`);
	}
}

/** Queues every confirmed appointment still to come of a link (writing was just turned on). */
export async function enqueueUpcoming(db: Executor, linkId: string, now: Date): Promise<void> {
	await enqueue(
		db,
		sql`l.id = ${linkId}::uuid and a.status = 'confirmed'
			and a.ends_at > ${now.toISOString()}::timestamptz`,
	);
}

/** Appointments given up after too many failures are tried again. */
export async function retryDeadWrites(db: Executor, linkId: string, now: Date): Promise<void> {
	await db
		.update(calendarWrites)
		.set({ status: "pending", attempts: 0, nextAttemptAt: now, lastError: null })
		.where(and(eq(calendarWrites.linkId, linkId), eq(calendarWrites.status, "dead")));
}

/** A row being sent keeps its lease: the new version goes out once that request is over. */
function enqueue(db: Executor, which: ReturnType<typeof sql>) {
	return db.execute(sql`
		insert into ${calendarWrites} (appointment_id, link_id, next_attempt_at)
		select a.id, l.id, a.updated_at
		from care.appointments a
		join ${calendarLinks} l on l.calendar_id = a.calendar_id and l.write_enabled
		where a.kind = 'appointment' and ${which}
		on conflict (appointment_id) do update
		set link_id = excluded.link_id, version = care.calendar_writes.version + 1,
			status = 'pending', attempts = 0, next_attempt_at = excluded.next_attempt_at,
			last_error = null
	`);
}
