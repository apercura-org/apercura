import "server-only";

import {
	postcodeNamedByTown,
	postcodePointCodes,
	postcodePrefixes,
	searchPostcodeOf,
	searchPostcodePrefix,
} from "@apercura/core";
import { getSql } from "../db";
import { type PlaceSuggestion, placeColumns } from "./search";

/**
 * Postcodes as points (#366): what a postcode typed in "Où ?" is searched around. Each market's
 * postcodes and their points are in `directory.postcodes` (migration 0055, `etl:postcodes`),
 * each placed in a place of the market, which names it ("20144 Hamburg"), unless the place is a
 * district of the city its town names and the code is not the district's own: the town names it
 * then ("10000 Zagreb", not one of Zagreb's districts, `postcodeNamedByTown`, #378). Every lookup
 * is one probe of the table's index; an empty table (before its first load) finds nothing, and
 * the search reads the postcode as it did before.
 */

/** A postcode's point, as the search lists the places of care nearest it. */
export type PostcodePoint = {
	/** The postcode as typed, in its written form (`20144`, `SW1A 1AA`, `00-001`, `20`). */
	code: string;
	/** The place it is in, when the import placed it in one (the search names it by it). */
	place: PlaceSuggestion | null;
	/** The town its source names it after, which names a postcode in no place (and `byTown`). */
	town: string | null;
	/**
	 * Whether the page names it after its town rather than its place (`postcodeNamedByTown`): the
	 * place, a district of the town's city, stays for what it is in (its department, its region).
	 */
	byTown: boolean;
	lat: number;
	lon: number;
};

/**
 * How far the codes starting with a prefix may lie from their centre for the prefix to stand for
 * a point: `20` (Hamburg's codes) does, `01` (Dresden's and half of Saxony's) does not.
 */
export const PREFIX_SPREAD_KM = 25;

/** The most codes a prefix's centre is computed from. */
const PREFIX_CODES = 500;

type PointRow = PlaceSuggestion & {
	pcName: string | null;
	lat: number;
	lon: number;
	placeFound: boolean;
	ownCode: boolean;
};

/**
 * A postcode's point and place, from `pc` and `p` (its department as `d`). The code is the
 * place's own when its list holds it and no other place's of its kind does (Lyon 3e's 69003, not
 * Zagreb's 10000, which all of Zagreb's districts list): one probe of the places' postcodes index.
 */
const pointColumns = `
	pc.name AS "pcName", ST_Y(pc.location::geometry) AS lat, ST_X(pc.location::geometry) AS lon,
	(p.id IS NOT NULL) AS "placeFound",
	coalesce(p.postcodes @> ARRAY[pc.code] AND NOT EXISTS (
		SELECT 1 FROM directory.places o
		WHERE o.postcodes @> ARRAY[pc.code] AND o.country = p.country AND o.kind = p.kind
			AND o.id <> p.id AND o.removed_at IS NULL
	), false) AS "ownCode",
	${placeColumns("p")}
`;

/**
 * The first text after every text starting with `prefix` (`00-00` → `00-01`): the codes starting
 * with a prefix are those from the prefix to it, a range of the text pattern index
 * (`postcodes_code_prefix_idx`, operators `~>=~` and `~<~`). A `LIKE` on a parameter or a column
 * is no index condition in a generic plan; the range is, whatever the plan.
 */
function afterPrefix(prefix: string): string {
	return `${prefix.slice(0, -1)}${String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1)}`;
}

function pointOf(code: string, row: PointRow): PostcodePoint {
	const { pcName, lat, lon, placeFound, ownCode, ...place } = row;
	const placed = placeFound ? { ...place, id: Number(place.id) } : null;
	return {
		code,
		place: placed,
		town: pcName,
		byTown: postcodeNamedByTown({ town: pcName, place: placed, ownCode }),
		lat: Number(lat),
		lon: Number(lon),
	};
}

/**
 * The point a postcode typed in "Où ?" stands for, in a market:
 *
 * 1. a whole postcode (or one followed by its town, `searchPostcodeOf`): its own point, else the
 *    point of the area holding it (`postcodePointCodes`: a UK postcode's sector, then its outward
 *    code; an Eircode's routing key; a Maltese postcode's letters; a Dutch postcode's figures);
 * 2. else, for a code no list carries (`00-001`, a post office box's) or the start of one typed
 *    (`20`), the centre of the codes starting with its longest start that has some
 *    (`postcodePrefixes`), when they lie within `PREFIX_SPREAD_KM` of it, placed where most of
 *    them are. `prefixes: false` leaves this step out.
 *
 * Null otherwise, and for a text that is no postcode of the market.
 */
export async function postcodePoint(
	country: string,
	typed: string,
	options: { prefixes?: boolean } = {},
): Promise<PostcodePoint | null> {
	const postcode = searchPostcodeOf(country, typed);
	const start = postcode ? null : searchPostcodePrefix(country, typed);
	if (!postcode && !start) return null;
	const sql = getSql();
	if (postcode) {
		const codes = postcodePointCodes(country, postcode);
		const [row] = await sql<PointRow[]>`
			SELECT ${sql.unsafe(pointColumns)}
			FROM directory.postcodes pc
			LEFT JOIN directory.places p ON p.id = pc.place_id AND p.removed_at IS NULL
			LEFT JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
				AND d.code = p.department_code
			WHERE pc.country = ${country} AND pc.code = ANY (${codes}::text[])
			ORDER BY length(pc.code) DESC
			LIMIT 1
		`;
		if (row) return pointOf(postcode.code, row);
	}
	if (options.prefixes === false) return null;
	const code = postcode?.code ?? start ?? "";
	const prefixes = postcode
		? postcodePrefixes(country, code)
		: [code, ...postcodePrefixes(country, code)];
	if (prefixes.length === 0) return null;
	// The longest start that has codes: their centre, how far the farthest lies from it (in
	// degrees of latitude, which a degree of longitude never exceeds), and their commonest place.
	const [area] = await sql<
		{ lat: number; lon: number; spreadKm: number; placeId: number | null; town: string | null }[]
	>`
		SELECT ST_Y(agg.centre) AS lat, ST_X(agg.centre) AS lon,
			ST_MaxDistance(agg.centre, agg.points) * 111.32 AS "spreadKm", agg.place_id AS "placeId",
			agg.town
		FROM unnest(${prefixes}::text[], ${prefixes.map(afterPrefix)}::text[])
			WITH ORDINALITY AS pre (prefix, after, ord)
		CROSS JOIN LATERAL (
			SELECT count(*) AS n, ST_Centroid(ST_Collect(m.location::geometry)) AS centre,
				ST_Collect(m.location::geometry) AS points,
				mode() WITHIN GROUP (ORDER BY m.place_id) AS place_id,
				mode() WITHIN GROUP (ORDER BY m.name) AS town
			FROM (
				SELECT location, place_id, name FROM directory.postcodes
				WHERE country = ${country} AND code ~>=~ pre.prefix AND code ~<~ pre.after
				ORDER BY code
				LIMIT ${PREFIX_CODES}
			) m
		) agg
		WHERE agg.n > 0
		ORDER BY pre.ord
		LIMIT 1
	`;
	if (!area || Number(area.spreadKm) > PREFIX_SPREAD_KM) return null;
	const [place] = area.placeId
		? await sql<PlaceSuggestion[]>`
				SELECT ${sql.unsafe(placeColumns("p"))}
				FROM directory.places p
				LEFT JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
					AND d.code = p.department_code
				WHERE p.id = ${area.placeId} AND p.removed_at IS NULL
			`
		: [];
	const placed = place ? { ...place, id: Number(place.id) } : null;
	return {
		code,
		place: placed,
		town: area.town,
		// The start of several codes is no place's own ("750": Paris, not its 1st arrondissement).
		byTown: postcodeNamedByTown({ town: area.town, place: placed, ownCode: false }),
		lat: Number(area.lat),
		lon: Number(area.lon),
	};
}

/** A postcode "Où ?" suggests: its code and the place it is in (or its source's town). */
export type PostcodeSuggestion = Pick<PostcodePoint, "code" | "place" | "town" | "byTown">;

/**
 * The postcodes "Où ?" suggests for a text: a whole postcode (or its area) that has a point, as
 * the search page reads it (`postcodePoint`, without the prefixes' centre); else, while one is
 * being typed (`searchPostcodePrefix`: `201`, `00-0`), the first codes starting with it, in
 * order. Through the table's text pattern index.
 */
export async function suggestPostcodes(
	country: string,
	typed: string,
	limit = 5,
): Promise<PostcodeSuggestion[]> {
	const whole = await postcodePoint(country, typed, { prefixes: false });
	if (whole) {
		return [{ code: whole.code, place: whole.place, town: whole.town, byTown: whole.byTown }];
	}
	const start = searchPostcodePrefix(country, typed);
	if (!start) return [];
	const sql = getSql();
	const rows = await sql<(PointRow & { postcode: string })[]>`
		SELECT pc.code AS postcode, ${sql.unsafe(pointColumns)}
		FROM directory.postcodes pc
		LEFT JOIN directory.places p ON p.id = pc.place_id AND p.removed_at IS NULL
		LEFT JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
			AND d.code = p.department_code
		WHERE pc.country = ${country} AND pc.code ~>=~ ${start} AND pc.code ~<~ ${afterPrefix(start)}
		ORDER BY pc.code
		LIMIT ${limit}
	`;
	return rows.map(({ postcode, ...row }) => {
		const point = pointOf(postcode, row);
		return { code: postcode, place: point.place, town: point.town, byTown: point.byTown };
	});
}
