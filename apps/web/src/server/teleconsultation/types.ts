import { appointmentTypes, videoAppointmentTypes, videoConsultations } from "@apercura/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import type { StaffContext } from "~/server/booking/agenda";
import { findCalendar } from "~/server/booking/availability";
import { BookingError } from "~/server/booking/errors";
import type { BookingRuntime } from "~/server/booking/runtime";
import type { Executor } from "~/server/db-executor";
import { teleconsultationEnabled } from "./config";

/** Which of these appointment types are held by video; none with the feature off. */
export async function videoTypeIds(
	db: Executor,
	typeIds: readonly string[],
): Promise<ReadonlySet<string>> {
	if (!teleconsultationEnabled() || typeIds.length === 0) return new Set();
	const rows = await db
		.select({ id: videoAppointmentTypes.appointmentTypeId })
		.from(videoAppointmentTypes)
		.innerJoin(appointmentTypes, eq(appointmentTypes.id, videoAppointmentTypes.appointmentTypeId))
		.where(
			and(
				inArray(videoAppointmentTypes.appointmentTypeId, [...typeIds]),
				// A type turned into home visits since is one.
				eq(appointmentTypes.location, "site"),
			),
		);
	return new Set(rows.map((row) => row.id));
}

/** Which of these appointments were booked by video; none with the feature off. */
export async function videoAppointmentIds(
	db: Executor,
	appointmentIds: readonly string[],
): Promise<ReadonlySet<string>> {
	if (!teleconsultationEnabled() || appointmentIds.length === 0) return new Set();
	const rows = await db
		.select({ id: videoConsultations.appointmentId })
		.from(videoConsultations)
		.where(inArray(videoConsultations.appointmentId, [...appointmentIds]));
	return new Set(rows.map((row) => row.id));
}

/**
 * Gives a new appointment its call when its type is held by video, in the transaction that
 * creates it.
 */
export async function bookByVideo(
	tx: Executor,
	appointment: { id: string; organizationId: string; typeId: string },
): Promise<void> {
	if (!(await videoTypeIds(tx, [appointment.typeId])).has(appointment.typeId)) return;
	await tx.insert(videoConsultations).values({
		appointmentId: appointment.id,
		organizationId: appointment.organizationId,
	});
}

/** `teleconsultation.types`: the calendar's types held by video. */
export async function listVideoTypes(
	rt: BookingRuntime,
	staff: StaffContext,
	input: { calendarId: string },
): Promise<string[]> {
	if (!teleconsultationEnabled()) throw new BookingError("NOT_FOUND");
	const calendar = await findCalendar(rt.db, input.calendarId, {
		organizationId: staff.organizationId,
	});
	const types = await rt.db
		.select({ id: appointmentTypes.id })
		.from(appointmentTypes)
		.where(eq(appointmentTypes.calendarId, calendar.id));
	return [
		...(await videoTypeIds(
			rt.db,
			types.map((type) => type.id),
		)),
	];
}

/**
 * `teleconsultation.setType`: holds a type by video, or at the practice again. Appointments
 * already booked stay what their patients were told.
 */
export async function setVideoType(
	rt: BookingRuntime,
	staff: StaffContext,
	input: { typeId: string; video: boolean },
): Promise<{ video: boolean }> {
	if (!teleconsultationEnabled()) throw new BookingError("NOT_FOUND");
	const [type] = await rt.db
		.select({ id: appointmentTypes.id, location: appointmentTypes.location })
		.from(appointmentTypes)
		.where(
			and(
				eq(appointmentTypes.id, input.typeId),
				eq(appointmentTypes.organizationId, staff.organizationId),
			),
		)
		.limit(1);
	if (!type) throw new BookingError("NOT_FOUND");
	if (input.video) {
		if (type.location !== "site") throw new BookingError("INVALID_INPUT");
		await rt.db
			.insert(videoAppointmentTypes)
			.values({ appointmentTypeId: type.id, organizationId: staff.organizationId })
			.onConflictDoNothing();
	} else {
		await rt.db
			.delete(videoAppointmentTypes)
			.where(
				and(
					eq(videoAppointmentTypes.appointmentTypeId, type.id),
					eq(videoAppointmentTypes.organizationId, staff.organizationId),
				),
			);
	}
	return { video: input.video };
}
