import type { TravelPace } from "@apercura/core/booking";
import { appointments, homeRoundSettings, homeVisits } from "@apercura/db/schema";
import { and, eq, gt, inArray, isNull } from "drizzle-orm";
import { communeIndex, readAppointmentPatients } from "~/server/phi";
import { actorOf, type StaffContext } from "../agenda";
import { findCalendar } from "../availability";
import { homeRoundsEnabled } from "../config";
import { BookingError } from "../errors";
import { refreshNextFreeLater } from "../next-free";
import type { BookingRuntime } from "../runtime";

export interface RoundSettings {
	/** `fixed`: each type's own travel time. `distance`: from the communes, that time at least. */
	travelMode: "fixed" | "distance";
	pace: TravelPace;
}

export function requireHomeRounds(): void {
	if (!homeRoundsEnabled()) {
		throw new BookingError("NOT_FOUND");
	}
}

/** `homeRounds.settings`: how a calendar counts travel; the fixed time until its owner chose. */
export async function readRoundSettings(
	rt: BookingRuntime,
	staff: StaffContext,
	calendarId: string,
): Promise<RoundSettings> {
	requireHomeRounds();
	const calendar = await findCalendar(rt.db, calendarId, {
		organizationId: staff.organizationId,
	});
	return storedSettings(rt, calendar.id);
}

export async function storedSettings(
	rt: BookingRuntime,
	calendarId: string,
): Promise<RoundSettings> {
	const [row] = await rt.db
		.select({ travelMode: homeRoundSettings.travelMode, pace: homeRoundSettings.pace })
		.from(homeRoundSettings)
		.where(eq(homeRoundSettings.calendarId, calendarId))
		.limit(1);
	return {
		travelMode: row?.travelMode === "distance" ? "distance" : "fixed",
		pace: row?.pace === "country" ? "country" : "town",
	};
}

/**
 * `homeRounds.saveSettings` (owner). Appointments already taken keep their times: the choice
 * changes the times offered and accepted from now on.
 */
export async function saveRoundSettings(
	rt: BookingRuntime,
	staff: StaffContext,
	input: RoundSettings & { calendarId: string },
): Promise<RoundSettings> {
	requireHomeRounds();
	const calendar = await findCalendar(rt.db, input.calendarId, {
		organizationId: staff.organizationId,
	});
	const values = {
		travelMode: input.travelMode,
		pace: input.pace,
		updatedAt: new Date(rt.nowMs()),
	};
	if (input.travelMode === "distance") {
		await placeUpcomingVisits(rt, staff, calendar.id);
	}
	await rt.db
		.insert(homeRoundSettings)
		.values({ calendarId: calendar.id, organizationId: staff.organizationId, ...values })
		.onConflictDoUpdate({ target: homeRoundSettings.calendarId, set: values });
	refreshNextFreeLater(rt, calendar.practitionerId);
	return { travelMode: input.travelMode, pace: input.pace };
}

/**
 * Visits taken before FEATURE_HOME_ROUNDS have nothing kept of their commune: it is read once,
 * with the audit row of any read, so the travel around them counts too.
 */
async function placeUpcomingVisits(rt: BookingRuntime, staff: StaffContext, calendarId: string) {
	const rows = await rt.db
		.select({ id: appointments.id })
		.from(appointments)
		.leftJoin(homeVisits, eq(homeVisits.appointmentId, appointments.id))
		.where(
			and(
				eq(appointments.calendarId, calendarId),
				eq(appointments.organizationId, staff.organizationId),
				eq(appointments.kind, "appointment"),
				eq(appointments.location, "home"),
				inArray(appointments.status, ["pending", "confirmed"]),
				gt(appointments.startsAt, new Date(rt.nowMs())),
				isNull(appointments.purgedAt),
				isNull(homeVisits.communeBidx),
			),
		);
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
		rows.map((row) => row.id),
		["commune"],
	);
	for (const [appointmentId, { commune }] of patients) {
		if (commune) {
			const communeBidx = communeIndex(staff.organizationId, commune);
			await rt.db
				.insert(homeVisits)
				.values({ appointmentId, organizationId: staff.organizationId, communeBidx })
				.onConflictDoUpdate({ target: homeVisits.appointmentId, set: { communeBidx } });
		}
	}
}
