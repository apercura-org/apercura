import type { Database } from "@apercura/db";
import { CITY_IS_DEPARTMENT } from "~/lib/places";
import type { PlaceRef } from "~/server/queries/types";

export type AlertPlace = Pick<PlaceRef, "id" | "kind" | "code" | "name" | "departmentCode">;

/** Code of the one department that is a city: its listing is the city's, so it can be asked around. */
const CITY_DEPARTMENT = (CITY_IS_DEPARTMENT.FR ?? "").slice(0, 2);

/** Whether a distance from this place means something: a town's, never a department's. */
export const isAlertPlace = (place: { kind: string; code: string }): boolean =>
	place.kind === "commune" ||
	place.kind === "arrondissement" ||
	(place.kind === "department" && place.code === CITY_DEPARTMENT);

/**
 * The French town an alert is asked around, from the id of a page's place: itself, or Paris for its
 * department. Null for anything else, and for a town without a position.
 */
export async function alertPlace(
	db: Pick<Database, "$client">,
	placeId: number,
): Promise<AlertPlace | null> {
	const [place] = await db.$client<AlertPlace[]>`
		SELECT town.id, town.kind, town.code, town.name, town.department_code AS "departmentCode"
		FROM directory.places asked
		JOIN directory.places town ON town.id = asked.id
			OR (asked.kind = 'department' AND asked.code = ${CITY_DEPARTMENT}
				AND town.country = asked.country AND town.kind = 'commune'
				AND town.code = ${CITY_IS_DEPARTMENT.FR ?? ""})
		WHERE asked.id = ${placeId} AND asked.country = 'FR'
			AND town.kind IN ('commune', 'arrondissement')
			AND town.removed_at IS NULL AND town.centroid IS NOT NULL
		LIMIT 1
	`;
	return place ?? null;
}
