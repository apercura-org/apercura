/**
 * Writing the points of a market's postcodes (`directory.postcodes`, migration 0055), which the
 * search lists the places of care nearest to (#366), and placing each code in a place of the
 * market, which the search page names it by ("Near 20144 Hamburg").
 *
 * A market's rows are replaced whole, set-based, in one transaction: the codes the sources no
 * longer give are deleted, the others inserted or updated. Then every code of the market is
 * placed again (places and places of care change between runs), in the first place that holds
 * it:
 *
 * 1. a place whose own postcode list has the code (France's, Switzerland's, Slovenia's,
 *    Cyprus's, Austria's, Slovakia's), an arrondissement rather than its city (Lyon 3e for
 *    69003), the nearest when several share it (Ljubljana for 1000);
 * 2. else the place most of the places of care whose address has the code are in (Hamburg for
 *    20144, Warszawa for 00-950), the code's area for the markets whose codes are areas
 *    (`SW1A` and `SW1A 1` for `SW1A 1AA`, `D02` for `D02 X285`, `VLT` for `VLT 1000`, `1012` for
 *    `1012 AB`);
 * 3. else the place whose boundary holds the code's point (`directory.place_lookup`);
 * 4. else the place whose centre is nearest the point, within 30 km.
 *
 * A code none of these places stays without a place: the search names it by its source's town.
 * So does it a code whose place is a district of the city its town names, the code not being the
 * district's own (Zagreb's 10000, Tallinn's 10111: `postcodeNamedByTown`, #378).
 */
import type { PostcodePoint } from "../sources/geonames/postcodes";
import type { Sql, TransactionSql } from "./db";

/** How far a place's centre may be from a postcode's point for the postcode to be placed in it. */
export const NEAREST_PLACE_KM = 30;

/** Markets whose postcodes nest in areas the table also holds (`postcodePointCodes`). */
const AREA_MARKETS = ["GB", "IE", "MT", "NL"] as const;

export type PostcodesStats = {
	/** Codes the sources gave. */
	codes: number;
	/** Rows of the market before and after the write. */
	before: number;
	after: number;
	inserted: number;
	/** Codes whose point (by a metre or more), town or source changed. */
	updated: number;
	removed: number;
	/** How the market's codes were placed, and how many in no place. */
	placed: { own: number; sites: number; area: number; nearest: number; none: number };
	/** Codes whose place changed. */
	replaced: number;
};

/** Thrown inside the transaction to roll a dry run back. */
const DRY_RUN = Symbol("dry run");

/**
 * Replaces the postcodes of a market by `rows`, then places every code of the market. Throws,
 * and writes nothing, when the sources give no code while the market has some: an empty download
 * must not wipe them. `dryRun` computes everything, then rolls back.
 */
export async function writePostcodes(
	sql: Sql,
	country: string,
	rows: readonly PostcodePoint[],
	options: { dryRun?: boolean } = {},
): Promise<PostcodesStats> {
	let stats: PostcodesStats | null = null;
	try {
		await sql.begin(async (tx) => {
			stats = await write(tx, country, rows);
			if (options.dryRun) throw DRY_RUN;
		});
	} catch (error) {
		if (error !== DRY_RUN) throw error;
	}
	if (!stats) throw new Error(`postcodes of ${country}: nothing written`);
	return stats;
}

async function write(
	tx: TransactionSql,
	country: string,
	rows: readonly PostcodePoint[],
): Promise<PostcodesStats> {
	const [existing] = await tx<{ n: number }[]>`
		SELECT count(*)::integer AS n FROM directory.postcodes WHERE country = ${country}
	`;
	const before = existing?.n ?? 0;
	if (rows.length === 0 && before > 0) {
		throw new Error(`postcodes: no postcode for ${country}, ${before} stored: kept`);
	}
	await tx`
		CREATE TEMP TABLE import_postcodes ON COMMIT DROP AS
		SELECT DISTINCT ON (r.code) r.code, nullif(btrim(r.name), '') AS name, r.source,
			CASE WHEN r.srid = 4326
				THEN ST_SetSRID(ST_MakePoint(r.x, r.y), 4326)::geography
				ELSE ST_Transform(ST_SetSRID(ST_MakePoint(r.x, r.y), r.srid), 4326)::geography
			END AS location
		FROM jsonb_to_recordset(${JSON.stringify(rows)}::text::jsonb)
			AS r (code text, name text, x float8, y float8, srid integer, source text)
		WHERE r.code IS NOT NULL AND btrim(r.code) <> ''
		ORDER BY r.code
	`;
	const removed = await tx`
		DELETE FROM directory.postcodes pc
		WHERE pc.country = ${country}
			AND NOT EXISTS (SELECT 1 FROM import_postcodes r WHERE r.code = pc.code)
	`;
	const written = await tx<{ inserted: boolean }[]>`
		INSERT INTO directory.postcodes AS pc (country, code, name, location, source)
		SELECT ${country}, r.code, r.name, r.location, r.source FROM import_postcodes r
		ON CONFLICT (country, code) DO UPDATE
			SET name = excluded.name, location = excluded.location, source = excluded.source,
				updated_at = now()
		WHERE pc.name IS DISTINCT FROM excluded.name OR pc.source <> excluded.source
			OR ST_Distance(pc.location, excluded.location) >= 1
		RETURNING (xmax = 0) AS inserted
	`;
	const placement = await place(tx, country);
	const [after] = await tx<{ n: number }[]>`
		SELECT count(*)::integer AS n FROM directory.postcodes WHERE country = ${country}
	`;
	return {
		codes: rows.length,
		before,
		after: after?.n ?? 0,
		inserted: written.filter((row) => row.inserted).length,
		updated: written.filter((row) => !row.inserted).length,
		removed: removed.count,
		...placement,
	};
}

/** Places every postcode of a market (see the module's comment). */
async function place(
	tx: TransactionSql,
	country: string,
): Promise<Pick<PostcodesStats, "placed" | "replaced">> {
	const areas = (AREA_MARKETS as readonly string[]).includes(country);
	const rows = await tx<{ how: string; n: number; replaced: number }[]>`
		WITH pc AS (
			SELECT code, location, place_id FROM directory.postcodes WHERE country = ${country}
		), candidates AS (
			SELECT p.id, p.kind, p.centroid, p.postcodes
			FROM directory.places p
			WHERE p.country = ${country} AND p.kind IN ('commune', 'arrondissement')
				AND p.removed_at IS NULL
		), own AS (
			SELECT DISTINCT ON (pc.code) pc.code, c.id AS place_id
			FROM pc JOIN candidates c ON c.postcodes @> ARRAY[pc.code]
			ORDER BY pc.code, (c.kind = 'arrondissement') DESC,
				ST_Distance(c.centroid, pc.location) NULLS LAST, c.id
		), site_codes AS (
			-- Each place of care's postcode, and for the markets whose codes are areas, the areas
			-- holding it: its first word (an outward code, a routing key, Maltese letters, Dutch
			-- figures) and, in the UK, its sector.
			SELECT s.place_id, k.code
			FROM directory.sites s
			JOIN candidates c ON c.id = s.place_id
			CROSS JOIN LATERAL (VALUES
				(s.postcode),
				(CASE WHEN ${areas} THEN split_part(s.postcode, ' ', 1) END),
				(CASE WHEN ${country} = 'GB' AND length(s.postcode) > 5
					THEN left(s.postcode, length(s.postcode) - 2) END)
			) AS k (code)
			WHERE s.removed_at IS NULL AND s.postcode IS NOT NULL AND k.code IS NOT NULL
		), by_sites AS (
			SELECT DISTINCT ON (counted.code) counted.code, counted.place_id
			FROM (
				SELECT code, place_id, count(*) AS n FROM site_codes GROUP BY code, place_id
			) counted
			JOIN pc ON pc.code = counted.code
			JOIN candidates c ON c.id = counted.place_id
			ORDER BY counted.code, counted.n DESC, ST_Distance(c.centroid, pc.location) NULLS LAST,
				counted.place_id
		), by_area AS (
			SELECT DISTINCT ON (pc.code) pc.code, l.place_id
			FROM pc
			JOIN directory.place_lookup l ON l.country = ${country} AND l.area IS NOT NULL
				AND ST_Covers(l.area, pc.location::geometry)
			JOIN candidates c ON c.id = l.place_id
			ORDER BY pc.code, (c.kind = 'arrondissement') DESC, l.place_id
		), chosen AS (
			SELECT pc.code, pc.place_id AS was,
				CASE
					WHEN own.place_id IS NOT NULL THEN 'own'
					WHEN by_sites.place_id IS NOT NULL THEN 'sites'
					WHEN by_area.place_id IS NOT NULL THEN 'area'
				END AS how,
				coalesce(own.place_id, by_sites.place_id, by_area.place_id) AS place_id,
				pc.location
			FROM pc
			LEFT JOIN own ON own.code = pc.code
			LEFT JOIN by_sites ON by_sites.code = pc.code
			LEFT JOIN by_area ON by_area.code = pc.code
		), placed AS (
			SELECT chosen.code, chosen.was,
				CASE WHEN chosen.how IS NOT NULL THEN chosen.how
					WHEN nearest.id IS NOT NULL THEN 'nearest' ELSE 'none' END AS how,
				coalesce(chosen.place_id, nearest.id) AS place_id
			FROM chosen
			LEFT JOIN LATERAL (
				SELECT p.id FROM directory.places p
				WHERE chosen.how IS NULL AND p.country = ${country}
					AND p.kind IN ('commune', 'arrondissement') AND p.removed_at IS NULL
					AND p.centroid IS NOT NULL
					AND ST_DWithin(p.centroid, chosen.location, ${NEAREST_PLACE_KM * 1000})
				ORDER BY p.centroid <-> chosen.location, p.id
				LIMIT 1
			) nearest ON true
		), updated AS (
			UPDATE directory.postcodes t SET place_id = placed.place_id
			FROM placed
			WHERE t.country = ${country} AND t.code = placed.code
				AND t.place_id IS DISTINCT FROM placed.place_id
			RETURNING t.code
		)
		SELECT placed.how, count(*)::integer AS n,
			count(*) FILTER (WHERE placed.code IN (SELECT code FROM updated))::integer AS replaced
		FROM placed
		GROUP BY placed.how
	`;
	const placed = { own: 0, sites: 0, area: 0, nearest: 0, none: 0 };
	let replaced = 0;
	for (const row of rows) {
		if (row.how in placed) placed[row.how as keyof typeof placed] = row.n;
		replaced += row.replaced;
	}
	return { placed, replaced };
}
