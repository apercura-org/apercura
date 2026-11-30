import type { Sql } from "@apercura/db";

export type PlaceAreaScope = {
	placeId: number;
	country: string;
	/** A city: its arrondissements too. */
	isCity: boolean;
	/** A department page's code: its communes and arrondissements too. */
	departmentCode: string | null;
	/** A region page's code, where the page lists the region's places: every one of them. */
	regionCode: string | null;
};

/**
 * The ids of the places a page covers, as an SQL subquery (one `id` column): the place itself,
 * a city's arrondissements, a department's communes and arrondissements, every place of a
 * region.
 *
 * The hub and listing queries join their sites to it (`JOIN area ON area.id = s.place_id`)
 * instead of OR-ing these conditions over every site joined to its place (#225): no index
 * serves such an OR, so each page read the sites of every market. Each branch here is an index
 * scan (the place's id, places_parent_idx, places_local_slug_uq) or a scan of the places (a
 * region's, 75,000 rows). Only a department itself and its communes and arrondissements carry
 * its code, so the department branch matches what `department_code = $code` did.
 */
export function placeArea(sql: Sql, scope: PlaceAreaScope) {
	const { placeId, country, isCity, departmentCode, regionCode } = scope;
	return sql`
		SELECT ${placeId}::integer AS id
		UNION
		SELECT id FROM directory.places WHERE ${isCity} AND parent_id = ${placeId}
		UNION
		SELECT id FROM directory.places
		WHERE country = ${country} AND department_code = ${departmentCode}
			AND kind IN ('commune', 'arrondissement')
		UNION
		SELECT id FROM directory.places
		-- A one-time filter: a generic plan never scans the places for a page of no region.
		WHERE ${regionCode !== null} AND country = ${country} AND region_code = ${regionCode}
	`;
}
