import type { Database } from "@apercura/db";
import { sql } from "drizzle-orm";
import { at } from "~/server/booking/sql-time";
import { forgetRoom } from "./calls";
import { CALL_LIMITS, livekitConfig } from "./config";
import { closeRoom } from "./rooms";
import { CALL_STATUS } from "./window";

/**
 * Closes what was left open: the room of a call ended while the media server did not answer, or
 * never ended by anyone (two hours after the planned end, or once the appointment is cancelled).
 * What only served the call is erased with it. Runs whatever FEATURE_TELECONSULTATION says.
 */
export async function closeLapsedCalls(db: Database, nowMs: number) {
	const lapsed = nowMs - CALL_LIMITS.runsAfterMs;
	const rows = await db.execute<{ appointment_id: string; room_name: string | null }>(sql`
		update care.video_consultations v
		set patient_waiting_at = null, admitted_at = null,
			ended_at = coalesce(v.ended_at, case when v.started_at is not null then ${at(nowMs)} end)
		from care.appointments a
		where a.id = v.appointment_id
			and (v.room_name is not null or v.patient_waiting_at is not null or v.admitted_at is not null)
			and (v.ended_at is not null or a.status <> ${CALL_STATUS} or a.ends_at <= ${at(lapsed)})
		returning v.appointment_id, v.room_name
	`);
	const config = livekitConfig();
	const rooms = [...rows].flatMap((row) =>
		row.room_name ? [{ appointmentId: row.appointment_id, name: row.room_name }] : [],
	);
	let closed = 0;
	for (const room of rooms) {
		try {
			// Without a media server there is no room any more: only its name is left.
			if (config) await closeRoom(config, room.name);
		} catch {
			// It would refuse the others too: the names are kept, the next tick tries again.
			break;
		}
		await forgetRoom(db, room.appointmentId, room.name);
		closed += 1;
	}
	return { closed, left: rooms.length - closed };
}
