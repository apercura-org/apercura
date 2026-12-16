import "server-only";
import { PUBLIC_PRACTICE_KINDS } from "@apercura/core";
import { FR_FINESS_SCHEME } from "@apercura/core/taxonomy";
import { type StatedCount, statedCount } from "@apercura/core/territories";
import type { Sql } from "@apercura/db";
import { cacheLife, cacheTag } from "next/cache";
import { cacheTags } from "~/server/cache-tags";
import { getDb } from "~/server/db";
import type { PlaceRef } from "~/server/queries/types";
import { shownPlaces, stillShown } from "~/server/schedule/read";
import { territoryArea } from "./area";

export type KindCount = { listingSlug: string; count: number };
/** A chosen place with a page in the directory, the pages it lists, and its department's slug. */
export type TerritoryPlace = PlaceRef & { count: number; departmentSlug: string };

export interface TerritoryFacts {
	/** Practitioners with a page and a place of practice in the area, by listing, the most first. */
	practitioners: KindCount[];
	/** Establishments, the same way. */
	establishments: KindCount[];
	/** Practitioners who say, less than 90 days ago, that they take new patients; `few` under 5. */
	newPatients: StatedCount;
	/** The places chosen for the territory that list someone, departments first, then by name. */
	places: TerritoryPlace[];
	/** The departments the area is in, whose pages say where to find a pharmacy on duty. */
	departments: PlaceRef[];
}

/**
 * The facts of an area, from the rows the directory's own pages are built from and under their
 * conditions. Someone who practises in two towns of it is counted once, which the sum of the towns'
 * pages would not do.
 */
export async function readTerritoryFacts(
	sql: Sql,
	territoryId: string,
	placeIds: readonly number[],
	nowMs: number,
): Promise<TerritoryFacts> {
	const ids = [...placeIds];
	const kinds = await sql<(KindCount & { establishment: boolean })[]>`
		SELECT p.listing_slug AS "listingSlug", p.id_scheme = ${FR_FINESS_SCHEME} AS establishment,
			count(DISTINCT p.id)::integer AS count
		FROM directory.sites s
		JOIN directory.activities a ON a.site_id = s.id AND a.removed_at IS NULL AND NOT a.hidden
			AND a.practice_kind = ANY (${[...PUBLIC_PRACTICE_KINDS]}::text[])
		JOIN directory.practitioners p ON p.id = a.practitioner_id AND p.indexable
			AND p.listing_slug IS NOT NULL
		WHERE s.place_id = ANY (${ids}::integer[]) AND s.removed_at IS NULL
		GROUP BY 1, 2
		ORDER BY 3 DESC, 1
	`;
	const [stated] = await sql<{ count: number }[]>`
		SELECT count(DISTINCT p.id)::integer AS count
		FROM ${shownPlaces(sql)}
		JOIN directory.practitioner_new_patients n ON n.practitioner_id = p.id AND n.site_id = s.id
		WHERE s.place_id = ANY (${ids}::integer[]) AND p.indexable
			AND n.status = 'open' AND ${stillShown(sql, nowMs)}
	`;
	const departments = await sql<PlaceRef[]>`
		SELECT d.id, d.kind, d.code, d.name, d.slug, d.department_code AS "departmentCode",
			d.region_code AS "regionCode"
		FROM directory.places d
		WHERE d.kind = 'department' AND d.removed_at IS NULL AND EXISTS (
			SELECT 1 FROM directory.places p
			WHERE p.id = ANY (${ids}::integer[]) AND p.country = d.country
				AND (p.id = d.id OR p.department_code = d.code)
		)
		ORDER BY d.code
	`;
	const places = await sql<TerritoryPlace[]>`
		SELECT DISTINCT p.id, p.kind, p.code, p.name, p.slug, p.department_code AS "departmentCode",
			p.region_code AS "regionCode", pc.practitioner_count AS count, d.slug AS "departmentSlug"
		FROM directory.territory_places t
		JOIN directory.places chosen ON chosen.id = t.place_id
		JOIN directory.places p ON p.id = coalesce(chosen.successor_id, chosen.id)
			AND p.removed_at IS NULL
		JOIN directory.place_counts pc ON pc.place_id = p.id AND pc.practitioner_count > 0
		JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
			AND (d.id = p.id OR d.code = p.department_code)
		WHERE t.territory_id = ${territoryId}::uuid
	`;
	const byKind = (establishment: boolean) =>
		kinds
			.filter((row) => row.establishment === establishment)
			.map(({ listingSlug, count }) => ({ listingSlug, count }));
	return {
		practitioners: byKind(false),
		establishments: byKind(true),
		newPatients: statedCount(stated?.count ?? 0),
		places: [...places].sort(
			(a, b) =>
				Number(b.kind === "department") - Number(a.kind === "department") ||
				a.name.localeCompare(b.name, "fr"),
		),
		departments: [...departments],
	};
}

/**
 * `readTerritoryFacts` for the public page, kept for a day: an import that changes a listing of one
 * of its departments expires it (a department's hub tag follows its communes), and an administrator
 * who changes the places does at once. The statements about new patients lapse by themselves, a day
 * late here at most.
 */
export async function getTerritoryFacts(territoryId: string): Promise<TerritoryFacts> {
	"use cache";
	cacheLife("days");
	const db = getDb();
	const placeIds = await territoryArea(db, territoryId);
	const facts = await readTerritoryFacts(db.$client, territoryId, placeIds, Date.now());
	cacheTag(
		cacheTags.territory(territoryId),
		cacheTags.coarse.hub,
		cacheTags.coarse.listing,
		cacheTags.coarse.practitioner,
		cacheTags.coarse.place,
		...facts.departments.map((department) => cacheTags.hub(department.id)),
	);
	return facts;
}
