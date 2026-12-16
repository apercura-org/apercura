import { newPatientAlertOverSince, peopleAskingRounded } from "@apercura/core/new-patient-alerts";
import type { Database } from "@apercura/db";
import { newPatientAlertsEnabled } from "./config";

/**
 * How many people asked to be told of new patients taken near each of a practitioner's places, for
 * the practitioner alone: a rounded number, nothing under 5, and never who.
 */
export async function peopleAskingNear(
	db: Pick<Database, "$client">,
	input: { practitionerId: number; siteIds: number[]; nowMs: number },
): Promise<Map<number, number>> {
	if (!newPatientAlertsEnabled() || input.siteIds.length === 0) return new Map();
	const over = new Date(newPatientAlertOverSince(input.nowMs)).toISOString();
	const rows = await db.$client<{ siteId: number; people: number }[]>`
		SELECT s.id AS "siteId", count(DISTINCT a.recipient_id)::integer AS people
		FROM directory.practitioners p
		JOIN care.new_patient_alerts a ON a.listing_slug = p.listing_slug AND a.status = 'active'
			AND a.confirmed_at > ${over}::timestamptz
		JOIN directory.places c ON c.id = a.place_id
		JOIN directory.sites s ON s.id = ANY (${input.siteIds}::integer[])
			AND ST_DWithin(s.location, c.centroid, a.radius_km * 1000)
		WHERE p.id = ${input.practitionerId} AND p.country = 'FR'
		GROUP BY s.id
	`;
	return new Map(
		rows.flatMap(({ siteId, people }) => {
			const told = peopleAskingRounded(people);
			return told === null ? [] : [[siteId, told] as const];
		}),
	);
}
