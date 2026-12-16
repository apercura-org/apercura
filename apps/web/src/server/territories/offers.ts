import "server-only";
import {
	type MissionSummary,
	type OpenMission,
	summarizeMissions,
} from "@apercura/core/territories";
import type { Database } from "@apercura/db";
import { sql } from "drizzle-orm";
import { locumEnabled } from "~/server/locum/config";
import { offered } from "~/server/locum/search";
import { openingsEnabled } from "~/server/openings/config";
import { type PublicOpening, publicOpenings } from "~/server/openings/public";
import { oneOf } from "./area";

/** What practices look for in an area, as people without an account may read it. */
export interface TerritoryOffers {
	/** The openings whose practice asked for everyone to read them; null with FEATURE_OPENINGS off. */
	openings: PublicOpening[] | null;
	/** The open replacements, as counts and days; null with FEATURE_LOCUM off. */
	missions: MissionSummary | null;
}

/**
 * Read for each request, through the conditions of the two modules themselves: an opening taken
 * back or a mission filled is gone at the next visit. The replacements leave the database without
 * their place, their profession or their title: a page without an account has no use for them.
 */
export async function territoryOffers(
	db: Database,
	placeIds: readonly number[],
	nowMs: number,
): Promise<TerritoryOffers> {
	const here = oneOf(sql`s.place_id`, placeIds);
	const openings = openingsEnabled() ? await publicOpenings(db, nowMs, here) : null;
	if (!locumEnabled()) return { openings, missions: null };
	const missions = await db.execute<OpenMission & Record<string, unknown>>(sql`
		select m.organization_id as "organizationId", m.starts_on::text as "startsOn",
			m.ends_on::text as "endsOn"
		from locum.missions m
		join directory.practitioners p on p.id = m.practitioner_id
		join directory.sites s on s.id = m.site_id
		where ${offered(nowMs)} and ${here}
	`);
	return { openings, missions: summarizeMissions([...missions]) };
}
