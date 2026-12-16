import type { TravelPoint } from "@apercura/core/booking";
import { places } from "@apercura/db/schema";
import { and, inArray, isNotNull, sql } from "drizzle-orm";
import type { Executor } from "~/server/db-executor";
import { isBookingCommune } from "../home-visit";

/** The centre of each commune the directory can place. */
export async function communeCentres(
	db: Executor,
	codes: readonly string[],
): Promise<Map<string, TravelPoint>> {
	if (codes.length === 0) {
		return new Map();
	}
	const rows = await db
		.select({
			code: places.code,
			latitude: sql<number>`st_y(${places.centroid}::geometry)`.mapWith(Number),
			longitude: sql<number>`st_x(${places.centroid}::geometry)`.mapWith(Number),
		})
		.from(places)
		.where(and(isBookingCommune, inArray(places.code, [...codes]), isNotNull(places.centroid)));
	return new Map(
		rows.map(({ code, latitude, longitude }) => [code, { latitude, longitude }] as const),
	);
}
