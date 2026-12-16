import type { Database } from "@apercura/db";
import { appointmentTypes, calendars, waitlistEntries } from "@apercura/db/schema";
import { and, asc, count, eq } from "drizzle-orm";
import { waitlistEnabled } from "../config";

interface WaitlistCount {
	typeId: string;
	name: string;
	people: number;
}

/**
 * How many people wait in each calendar of a practice that offers the waiting list, by reason.
 * The practice never learns more: not who they are, nor which days suit them.
 */
export async function waitlistCounts(
	db: Database,
	organizationId: string,
): Promise<Map<string, WaitlistCount[]>> {
	if (!waitlistEnabled()) {
		return new Map();
	}
	const [offering, rows] = await Promise.all([
		db
			.select({ id: calendars.id })
			.from(calendars)
			.where(
				and(eq(calendars.organizationId, organizationId), eq(calendars.waitlistEnabled, true)),
			),
		db
			.select({
				calendarId: waitlistEntries.calendarId,
				typeId: appointmentTypes.id,
				name: appointmentTypes.name,
				people: count(),
			})
			.from(waitlistEntries)
			.innerJoin(appointmentTypes, eq(appointmentTypes.id, waitlistEntries.appointmentTypeId))
			.where(
				and(
					eq(waitlistEntries.organizationId, organizationId),
					eq(waitlistEntries.status, "active"),
				),
			)
			.groupBy(waitlistEntries.calendarId, appointmentTypes.id)
			.orderBy(asc(appointmentTypes.position), asc(appointmentTypes.name)),
	]);
	const counts = new Map<string, WaitlistCount[]>(offering.map(({ id }) => [id, []]));
	for (const { calendarId, ...row } of rows) {
		counts.get(calendarId)?.push(row);
	}
	return counts;
}
