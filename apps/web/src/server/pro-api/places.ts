import "server-only";
import { apiPlaceSources } from "@apercura/core/api";
import type { Sql } from "@apercura/db";
import { suggestPlaces } from "../queries/search";
import { PRO_API_LIMITS } from "./config";
import { creditsOf } from "./credits";
import { decodeCursor, encodeCursor } from "./cursor";
import type { ApiPlace, PlacesQuery } from "./schemas";

type Row = Pick<ApiPlace, "id" | "kind" | "code" | "name" | "population"> & {
	departmentCode: string | null;
	regionCode: string | null;
};

const placeOf = (row: Row, country: string): ApiPlace => ({
	id: row.id,
	country,
	kind: row.kind,
	code: row.code,
	name: row.name,
	department_code: row.departmentCode,
	region_code: row.regionCode,
	population: row.population,
});

/** Every place of a country, by id. */
async function readPlaces(sql: Sql, { country, cursor, limit }: PlacesQuery) {
	const after = decodeCursor(cursor, 1)?.[0] ?? 0;
	const rows = await sql<Row[]>`
		SELECT id, kind, code, name, population, department_code AS "departmentCode",
			region_code AS "regionCode"
		FROM directory.places
		WHERE country = ${country} AND removed_at IS NULL AND id > ${after}::integer
		ORDER BY id
		LIMIT ${limit + 1}
	`;
	const page = rows.slice(0, limit);
	const last = page.at(-1);
	return { page, next: rows.length > limit && last ? encodeCursor([last.id]) : null };
}

/**
 * The places `place` filters name: by name or postcode as the website's search reads them
 * (`suggestPlaces`, best first, no next page), or all of them by id.
 */
export async function listPlaces(sql: Sql, query: PlacesQuery) {
	const { page, next } = query.q
		? {
				page: await suggestPlaces(
					query.q,
					Math.min(query.limit, PRO_API_LIMITS.namedPlaces),
					query.country,
				),
				next: null,
			}
		: await readPlaces(sql, query);
	return {
		data: page.map((row) => placeOf(row, query.country)),
		next_cursor: next,
		...(await creditsOf(query.country, apiPlaceSources(query.country))),
	};
}
