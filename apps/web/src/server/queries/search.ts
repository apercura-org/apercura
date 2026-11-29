import "server-only";

import { countryAdapter } from "@apercura/core/country";
import type { Sql } from "@apercura/db";
import type { PendingQuery, Row } from "postgres";
import { isDepartmentCity } from "~/lib/places";
import { label } from "~/lib/practitioner-view";
import { bookingEnabled } from "../booking/config";
import { getSql } from "../db";

/**
 * Search queries. Search is dynamic and never cached as a page: these run on
 * each request (`/recherche`, tRPC suggestions). Rankings are deterministic
 * (similarity, then name, then id; or distance, then id) and never paid.
 * Every query is scoped to one market (`country`): a search never mixes them.
 */

/*
 * Names match with the trigram operator `<%` (served by the GIN index on
 * `search_docs.name_norm`): word similarity at or above
 * `pg_trgm.word_similarity_threshold` (0.6 by default). Of those, a name is kept when every
 * word typed starts one of its words ("dubo" for "Dubois", "mar dub" for "Dubois Marie"),
 * and these come first; otherwise only when its word similarity reaches
 * `NAME_SIMILARITY_FLOOR`: a near spelling ("dupond" for "Dupont"), not a name that merely
 * shares a few letters with the text ("kine" is not "Kintz").
 */

/** Word similarity a name needs when the words typed do not all start its words. */
export const NAME_SIMILARITY_FLOOR = 0.7;

/**
 * The name filter and order of a query against a normalised name column: the trigram match
 * the index serves, the token-prefix matches first, then the stricter similarity.
 */
function nameMatch(sql: Sql, query: string, column: PendingQuery<Row[]>) {
	const typed = sql`directory.text_norm(${query})`;
	const prefix = sql`NOT EXISTS (
		SELECT 1 FROM unnest(string_to_array(${typed}, ' ')) AS word
		WHERE position(' ' || word IN ' ' || ${column}) = 0)`;
	return {
		where: sql`${typed} <% ${column}
			AND (${prefix} OR word_similarity(${typed}, ${column}) >= ${NAME_SIMILARITY_FLOOR}::real)`,
		order: sql`(${prefix}) DESC, word_similarity(${typed}, ${column}) DESC, ${column}`,
	};
}

export type PractitionerSuggestion = {
	id: number;
	slug: string;
	titleCode: string | null;
	civilityCode: string | null;
	firstName: string;
	lastName: string;
	listingSlug: string | null;
	placeName: string | null;
};

/** Indexable practitioners whose normalized name contains the query's words. */
export async function suggestPractitioners(
	query: string,
	limit = 6,
	country = "FR",
): Promise<PractitionerSuggestion[]> {
	const sql = getSql();
	const name = nameMatch(sql, query, sql`sd.name_norm`);
	return sql<PractitionerSuggestion[]>`
		SELECT sd.practitioner_id AS id, sd.payload->>'slug' AS slug,
			sd.payload->>'titleCode' AS "titleCode", sd.payload->>'civilityCode' AS "civilityCode",
			sd.payload->>'firstName' AS "firstName", sd.payload->>'lastName' AS "lastName",
			sd.listing_slug AS "listingSlug", sd.payload->'site'->>'placeName' AS "placeName"
		FROM directory.search_docs sd
		WHERE sd.indexable AND sd.country = ${country} AND ${name.where}
		ORDER BY ${name.order}, sd.practitioner_id
		LIMIT ${limit}
	`;
}

export type PlaceSuggestion = {
	id: number;
	kind: "department" | "commune" | "arrondissement";
	code: string;
	name: string;
	slug: string;
	departmentCode: string | null;
	departmentName: string | null;
	departmentSlug: string | null;
	population: number | null;
};

const placeColumns = (alias: string) => `
	${alias}.id, ${alias}.kind, ${alias}.code, ${alias}.name, ${alias}.slug,
	${alias}.department_code AS "departmentCode", d.name AS "departmentName",
	d.slug AS "departmentSlug", ${alias}.population
`;

/**
 * Places for "Où ?": names starting with the query first, then by word
 * similarity, then by population, so the largest homonym comes first. A
 * number of 2 to 5 digits is also matched against the start of the postcodes, through the
 * trigram index on `postcode_words` (0035): the two matches are one BitmapOr of two indexes,
 * never a read of every place of the market.
 */
export async function suggestPlaces(
	query: string,
	limit = 8,
	country = "FR",
): Promise<PlaceSuggestion[]> {
	const sql = getSql();
	return sql<PlaceSuggestion[]>`
		WITH q AS (SELECT directory.text_norm(${query}) AS v)
		SELECT ${sql.unsafe(placeColumns("p"))}
		FROM directory.places p
		CROSS JOIN q
		LEFT JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
			AND d.code = p.department_code
		WHERE p.country = ${country} AND p.kind IN ('commune', 'arrondissement', 'department')
			AND p.removed_at IS NULL
			AND (
				q.v <% directory.text_norm(p.name)
				OR (q.v ~ '^[0-9]{2,5}$'
					AND directory.postcode_words(p.postcodes) LIKE '% ' || q.v || '%'
					-- The index finds a word starting with the number; a postcode must start with it.
					AND EXISTS (SELECT 1 FROM unnest(p.postcodes) AS pc WHERE pc LIKE q.v || '%'))
			)
		ORDER BY (directory.text_norm(p.name) LIKE q.v || '%') DESC,
			word_similarity(q.v, directory.text_norm(p.name)) DESC,
			p.population DESC NULLS LAST, p.id
		LIMIT ${limit}
	`;
}

export type EstablishmentSuggestion = {
	slug: string;
	name: string;
	/** `hospital`, `health_center`… (`sites.kind`). */
	kind: string;
	placeName: string | null;
};

/**
 * Establishments for "Qui ?": the places of care of a market with a public page (a slug, and
 * a practitioner with a page practising there, as the page itself asks), by name, matched as
 * practitioners' names are (`nameMatch`) on `sites_name_trgm_idx` (0035).
 */
export async function suggestEstablishments(
	query: string,
	limit = 4,
	country = "FR",
): Promise<EstablishmentSuggestion[]> {
	const sql = getSql();
	const name = nameMatch(sql, query, sql`directory.text_norm(s.name)`);
	const rows = await sql<EstablishmentSuggestion[]>`
		SELECT s.slug, coalesce(s.finess_name, s.name) AS name, s.kind, pl.name AS "placeName"
		FROM directory.sites s
		JOIN directory.places pl ON pl.id = s.place_id
		WHERE s.slug IS NOT NULL AND s.removed_at IS NULL AND pl.country = ${country}
			AND ${name.where}
			AND EXISTS (
				SELECT 1 FROM directory.activities a
				JOIN directory.practitioner_pages pg ON pg.practitioner_id = a.practitioner_id
				WHERE a.site_id = s.id AND a.removed_at IS NULL AND NOT a.hidden
					AND a.practice_kind IN ('office', 'health_center', 'hospital'))
		ORDER BY ${name.order}, s.id
		LIMIT ${limit}
	`;
	return rows.map((row) => ({ ...row, name: label(row.name) ?? row.name }));
}

/** The listing slugs of `slugs` whose market-wide hub exists in a market (`listingHubExists`). */
export async function listingHubsOf(
	slugs: readonly string[],
	country = "FR",
): Promise<Set<string>> {
	if (slugs.length === 0) return new Set();
	const keys = slugs.map((slug) => `${slug}:${country.toLowerCase()}`);
	const rows = await getSql()<{ slug: string }[]>`
		SELECT listing_slug AS slug FROM directory.landing_pages WHERE key = ANY (${keys}::text[])
	`;
	return new Set(rows.map((row) => row.slug));
}

/**
 * The words an Estonian place's name ends with, after its own name: its kind in the
 * administrative and settlement division (EHAK), or none.
 */
const EE_PLACE_KINDS = ["", " linn", " vald", " alev", " alevik", " küla", " linnaosa"] as const;

/**
 * Places a "Où ?" text names exactly: a postcode, or a name (optionally
 * narrowed by a department code). Several rows mean homonyms.
 */
export async function matchPlaces(input: {
	country?: string;
	where: string;
	postcode?: string;
	departmentHint?: string;
}): Promise<PlaceSuggestion[]> {
	const sql = getSql();
	const hint = input.departmentHint ?? null;
	const country = input.country ?? "FR";
	if (input.postcode) {
		// The arrondissement of a Paris/Lyon/Marseille postcode, else its communes.
		return sql<PlaceSuggestion[]>`
			SELECT ${sql.unsafe(placeColumns("p"))}
			FROM directory.places p
			LEFT JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
			AND d.code = p.department_code
			WHERE p.country = ${country} AND p.kind IN ('commune', 'arrondissement')
				AND p.removed_at IS NULL AND p.postcodes @> ARRAY[${input.postcode}]::text[]
				AND NOT (p.kind = 'commune' AND EXISTS (
					SELECT 1 FROM directory.places a
					WHERE a.parent_id = p.id AND a.kind = 'arrondissement'
						AND a.postcodes @> ARRAY[${input.postcode}]::text[]))
			ORDER BY p.population DESC NULLS LAST, p.id
			LIMIT 10
		`;
	}
	// Estonia's places carry their kind in their name ("Tartu linn", "Haabneeme alevik", "Rae
	// vald", "Pirita linnaosa"), which nobody types: the name alone names them too.
	const kinds: string[] = country === "EE" ? [...EE_PLACE_KINDS] : [""];
	const rows = await sql<PlaceSuggestion[]>`
		SELECT ${sql.unsafe(placeColumns("p"))}
		FROM directory.places p
		LEFT JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
			AND d.code = p.department_code
		WHERE p.country = ${country} AND p.kind IN ('commune', 'arrondissement', 'department')
			AND p.removed_at IS NULL
			AND directory.text_norm(p.name) = ANY (
				SELECT directory.text_norm(${input.where} || kind) FROM unnest(${kinds}::text[]) AS kind)
			AND (${hint}::text IS NULL OR p.department_code = ${hint}::text OR p.code = ${hint}::text)
		ORDER BY p.population DESC NULLS LAST, p.id
		LIMIT 10
	`;
	// "Paris" and "Wien" name both a commune and its department: keep the commune,
	// whose pages are the department's anyway.
	const communes = rows.filter((row) => row.kind !== "department");
	return communes.length > 0 ? communes : rows;
}

/**
 * The places of care (current sites) in each of some places of a market, their arrondissements
 * included, by place id: what tells the homonyms of a main city apart when its places carry no
 * population (Vilnius the capital, the village Vilnius).
 */
export async function placeSiteCounts(
	country: string,
	placeIds: readonly number[],
): Promise<Map<number, number>> {
	if (placeIds.length === 0) return new Map();
	const ids = [...placeIds];
	const rows = await getSql()<{ id: number; sites: number }[]>`
		WITH targets AS (
			SELECT p.id, p.id AS target FROM directory.places p
			WHERE p.country = ${country} AND p.id = ANY (${ids}::integer[])
			UNION ALL
			SELECT p.id, p.parent_id AS target FROM directory.places p
			WHERE p.country = ${country} AND p.parent_id = ANY (${ids}::integer[])
		)
		SELECT t.target AS id, count(s.id)::integer AS sites
		FROM targets t
		JOIN directory.sites s ON s.place_id = t.id AND s.removed_at IS NULL
		GROUP BY t.target
	`;
	return new Map(rows.map((row) => [Number(row.id), Number(row.sites)]));
}

export type LandingTarget = { listingSlug: string; deptSlug: string; communeSlug?: string };

/**
 * The listing page of a listing slug in a place of a market, when it exists. The
 * Paris and Wien communes' listings are their department pages.
 */
export async function landingTarget(
	listingSlug: string,
	place: PlaceSuggestion,
	country = "FR",
): Promise<LandingTarget | null> {
	if (!place.departmentSlug) return null;
	const sql = getSql();
	const isParis = place.kind === "commune" && isDepartmentCity(country, place.code);
	let placeId = place.id;
	if (isParis || place.kind === "department") {
		const [department] = await sql<{ id: number }[]>`
			SELECT id FROM directory.places
			WHERE country = ${country} AND kind = 'department' AND code = ${place.departmentCode}
		`;
		if (!department) return null;
		placeId = department.id;
	}
	const [row] = await sql<{ key: string }[]>`
		SELECT key FROM directory.landing_pages
		WHERE key = ${`${listingSlug}:${placeId}`} AND practitioner_count > 0
	`;
	if (!row) return null;
	return isParis || place.kind === "department"
		? { listingSlug, deptSlug: place.departmentSlug }
		: { listingSlug, deptSlug: place.departmentSlug, communeSlug: place.slug };
}

/**
 * The listing page of a listing slug in the department of a place of a market, when it lists
 * someone: where a search for a place with no listing of its own goes (Limassol's hospital is
 * in Kato Polemidia, on the Limassol district's page). Null for a department, a department city
 * (Paris, Wien: their page is the department's, `landingTarget` already looked) and a place
 * without a department. One lookup of the read model's key, as `landingTarget`'s.
 */
export async function departmentLandingTarget(
	listingSlug: string,
	place: PlaceSuggestion,
	country = "FR",
): Promise<LandingTarget | null> {
	if (!place.departmentSlug || !place.departmentCode || place.kind === "department") return null;
	if (place.kind === "commune" && isDepartmentCity(country, place.code)) return null;
	const [row] = await getSql()<{ key: string }[]>`
		SELECT lp.key FROM directory.places d
		JOIN directory.landing_pages lp ON lp.key = ${`${listingSlug}:`} || d.id::text
		WHERE d.country = ${country} AND d.kind = 'department' AND d.code = ${place.departmentCode}
			AND lp.practitioner_count > 0
		LIMIT 1
	`;
	return row ? { listingSlug, deptSlug: place.departmentSlug } : null;
}

/** True when the market-wide hub of a listing slug exists. */
export async function listingHubExists(listingSlug: string, country = "FR"): Promise<boolean> {
	const [row] = await getSql()<{ key: string }[]>`
		SELECT key FROM directory.landing_pages
		WHERE key = ${`${listingSlug}:${country.toLowerCase()}`}
	`;
	return Boolean(row);
}

/** Canonical page slug of an RPPS number, when the practitioner has a public page. */
export async function practitionerSlugByRpps(rpps: string): Promise<string | null> {
	const [row] = await getSql()<{ slug: string }[]>`
		SELECT pg.slug
		FROM directory.practitioners p
		JOIN directory.practitioner_pages pg ON pg.practitioner_id = p.id
		WHERE p.country = 'FR' AND p.id_scheme = 'RPPS' AND p.national_id = ${rpps}
	`;
	return row?.slug ?? null;
}

export type SearchResult = PractitionerSuggestion & {
	practiceKind: string | null;
	/** The place shown is inside the searched place (always, when one was given). */
	inPlace: boolean;
	siteName: string | null;
	/** E.164 phone of the place shown, when the registry publishes one. */
	phone: string | null;
	/** `switchboard` when the number is shared by many practitioners. */
	phoneKind: string | null;
	/** Establishment page of the place shown (FINESS establishments only). */
	establishmentSlug: string | null;
	addressLine: string | null;
	postcode: string | null;
	lat: number | null;
	lon: number | null;
	/** Metres from the "near me" point, when searching near the visitor. */
	distance: number | null;
	/** Next free online slot (bookable practitioners only) and the time zone it is read in. */
	nextFreeAt: Date | null;
	bookingTimeZone: string | null;
};

export const SEARCH_PAGE_SIZE = 20;

/**
 * One page of results. Filters combine: a name (`nameMatch`), a listing slug, a
 * place (any of the practitioner's places, its arrondissement's city or its
 * department). Ordered by distance near a point, else by name similarity,
 * else alphabetically. Returns one extra row to tell whether a next page exists.
 */
export async function searchPractitioners(input: {
	/** Market searched (`FR` by default). */
	country?: string;
	name?: string;
	listingSlug?: string;
	placeId?: number;
	near?: { lat: number; lon: number };
	page: number;
}): Promise<{ results: SearchResult[]; hasNext: boolean }> {
	const sql = getSql();
	const name = input.name?.trim() || null;
	const listingSlug = input.listingSlug ?? null;
	const placeId = input.placeId ?? null;
	const point = input.near
		? sql`ST_SetSRID(ST_MakePoint(${input.near.lon}, ${input.near.lat}), 4326)::geography`
		: null;
	const byName = name ? nameMatch(sql, name, sql`sd.name_norm`) : null;
	const order = point
		? sql`sd.location <-> ${point}, sd.practitioner_id`
		: byName
			? sql`${byName.order}, sd.practitioner_id`
			: sql`sd.name_norm, sd.practitioner_id`;
	const offset = (input.page - 1) * SEARCH_PAGE_SIZE;
	const country = input.country ?? "FR";
	const online = bookingEnabled() && countryAdapter(country).features.booking;
	const rows = await sql<SearchResult[]>`
		SELECT sd.practitioner_id AS id, sd.payload->>'slug' AS slug,
			sd.payload->>'titleCode' AS "titleCode", sd.payload->>'civilityCode' AS "civilityCode",
			sd.payload->>'firstName' AS "firstName", sd.payload->>'lastName' AS "lastName",
			sd.listing_slug AS "listingSlug",
			shown.place_name AS "placeName", shown.practice_kind AS "practiceKind",
			coalesce(local.found, false) AS "inPlace",
			shown.name AS "siteName", shown.address_line AS "addressLine", shown.postcode,
			shown.phone, shown.phone_kind AS "phoneKind", shown.slug AS "establishmentSlug",
			ST_Y(coalesce(shown.location, sd.location)::geometry) AS lat,
			ST_X(coalesce(shown.location, sd.location)::geometry) AS lon,
			${point ? sql`ST_Distance(sd.location, ${point})` : sql`NULL::float8`} AS distance,
			booking.next_free_at AS "nextFreeAt", booking.time_zone AS "bookingTimeZone"
		FROM directory.search_docs sd
		-- With a place, the practitioner's place of practice there.
		LEFT JOIN LATERAL (
			SELECT true AS found, s.id AS site_id, a.practice_kind
			FROM directory.activities a
			JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
			JOIN directory.places pl ON pl.id = s.place_id
			JOIN directory.places target ON target.id = ${placeId}
			WHERE a.practitioner_id = sd.practitioner_id AND a.removed_at IS NULL AND NOT a.hidden
				AND a.practice_kind IN ('office', 'health_center', 'hospital', 'locum')
				AND (pl.id = target.id OR pl.parent_id = target.id
					OR (target.kind = 'department' AND pl.department_code = target.code))
			ORDER BY a.is_primary DESC, a.id
			LIMIT 1
		) local ON true
		-- The place printed: that one, else the primary place of the read model.
		LEFT JOIN LATERAL (
			SELECT s.name, coalesce(s.geo_address_line, s.address_line) AS address_line, s.postcode,
				-- A Slovenian address's town line is its post office, not its municipality.
				CASE WHEN s.country_code = 'SI' THEN coalesce(s.commune_label, pl.name)
					ELSE pl.name END AS place_name, s.phone,
				s.phone_kind, s.slug, s.location,
				coalesce(local.practice_kind, sd.payload->'site'->>'practiceKind') AS practice_kind
			FROM directory.sites s
			LEFT JOIN directory.places pl ON pl.id = s.place_id
			WHERE s.id = coalesce(local.site_id, (sd.payload->'site'->>'id')::integer)
		) shown ON true
		-- Online booking: the denormalized next free time, when an agenda is open.
		${
			online
				? sql`LEFT JOIN LATERAL (
					SELECT p.next_free_at, c.time_zone
					FROM directory.practitioners p
					JOIN care.calendars c ON c.practitioner_id = p.id AND c.status = 'open'
					WHERE p.id = sd.practitioner_id AND p.next_free_at IS NOT NULL
					ORDER BY c.created_at
					LIMIT 1
				) booking ON true`
				: sql`LEFT JOIN LATERAL (
					SELECT NULL::timestamptz AS next_free_at, NULL::text AS time_zone
				) booking ON true`
		}
		WHERE sd.indexable AND sd.country = ${country}
			${byName ? sql`AND ${byName.where}` : sql``}
			${listingSlug ? sql`AND sd.listing_slug = ${listingSlug}` : sql``}
			${placeId ? sql`AND sd.place_ids @> ARRAY[${placeId}]::integer[] AND local.found` : sql``}
			${point ? sql`AND sd.location IS NOT NULL` : sql``}
		ORDER BY ${order}
		LIMIT ${SEARCH_PAGE_SIZE + 1} OFFSET ${offset}
	`;
	return {
		results: rows.slice(0, SEARCH_PAGE_SIZE).map((row) => ({
			...row,
			siteName: label(row.siteName),
			addressLine: label(row.addressLine),
			lat: row.lat === null ? null : Number(row.lat),
			lon: row.lon === null ? null : Number(row.lon),
			distance: row.distance === null ? null : Number(row.distance),
			nextFreeAt: row.nextFreeAt ? new Date(row.nextFreeAt) : null,
		})),
		hasNext: rows.length > SEARCH_PAGE_SIZE,
	};
}
