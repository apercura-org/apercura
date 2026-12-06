/**
 * Merge of the parsed Icelandic lists into the shared directory schema (`country = 'IS'`), in the
 * import's one transaction.
 *
 * A pharmacy, a pharmacy branch or a medical centre of the Medicines Agency's lists is a row of
 * `directory.practitioners` (the page's subject) under its kind's scheme (`IS-APOTEK`,
 * `IS-UTIBU`, `IS-LAEKNASTOD`), keyed by ten hexadecimal digits derived from its kind and name,
 * its name in `last_name` and no first name; its address is its one site, with its phone, linked
 * by an activity. A place is placed in the municipality of its postcode (`placeIsPlace`) and
 * located at its postcode's point (city precision: no map pin, the lists give no coordinates).
 * The post town the list writes after the postcode (`640 Húsavík`, `225 Álftanes`), in the
 * nominative, is the address's town (`commune_label`). A place placed in no municipality is left
 * out. The rows are built here, in memory (about 120), then upserted set-based, guarded by row
 * hashes, so a second run over the same lists changes nothing.
 */
import { IS_ID_SCHEMES, type IsIdScheme, icelandFacilitySlug, icelandUrlKey } from "@apercura/core";
import { icelandListingSlugFor } from "@apercura/core/taxonomy";
import type { TransactionSql } from "./lib/db";
import { analyzeTables, REMOVAL_TABLES } from "./merge";
import { type IsPlacementIndex, placeIsPlace } from "./sources/is/places";
import { IS_SITE_SOURCES, type IsPlace } from "./sources/is/types";

export type IsPerson = {
	id_scheme: IsIdScheme;
	national_id: string;
	name: string;
	profession_code: string;
	listing_slug: string | null;
	slug: string;
};

export type IsSite = {
	source: string;
	source_key: string;
	address_line: string;
	postcode: string;
	/** The post town the list writes after the postcode, in the nominative. */
	city: string;
	longitude: number;
	latitude: number;
	/** The phone in E.164, or null. */
	phone: string | null;
	/** The municipality's code. */
	place_code: string;
	placed_by: string;
};

export type IsActivity = {
	source: string;
	source_key: string;
	id_scheme: IsIdScheme;
	national_id: string;
	site_key: string;
};

export type IsPlacement = {
	/** In the municipality GeoNames gives their postcode. */
	byPostcode: number;
	/** In the one municipality with a locality of their town's name (their postcode unknown). */
	byTown: number;
	/** In no municipality: left out. */
	unplaced: number;
};

export type IsBatch = {
	people: IsPerson[];
	sites: IsSite[];
	activities: IsActivity[];
	placement: IsPlacement;
};

/**
 * Groups the parsed rows of both lists into places, sites and activities, each placed in its
 * municipality. A site's key is the page's URL key (`a3fa9c01b2e`), unique across the kinds.
 */
export function buildIsBatch(rows: readonly IsPlace[], index: IsPlacementIndex): IsBatch {
	const batch: IsBatch = {
		people: [],
		sites: [],
		activities: [],
		placement: { byPostcode: 0, byTown: 0, unplaced: 0 },
	};
	for (const row of rows) {
		const placed = placeIsPlace(row, index);
		if (!placed) {
			batch.placement.unplaced++;
			continue;
		}
		if (placed.placedBy === "postcode") batch.placement.byPostcode++;
		else batch.placement.byTown++;
		const key = icelandUrlKey(row.idScheme, row.nationalId);
		const source = IS_SITE_SOURCES[row.source];
		batch.people.push({
			id_scheme: row.idScheme,
			national_id: row.nationalId,
			name: row.name,
			profession_code: row.professionCode,
			listing_slug: icelandListingSlugFor(row.professionCode, null),
			slug: icelandFacilitySlug(row.name, row.idScheme, row.nationalId),
		});
		batch.sites.push({
			source,
			source_key: key,
			address_line: row.street,
			postcode: row.postcode,
			city: row.town,
			longitude: row.mappedPoint?.longitude ?? placed.longitude,
			latitude: row.mappedPoint?.latitude ?? placed.latitude,
			phone: row.phone,
			place_code: placed.code,
			placed_by: placed.placedBy,
		});
		batch.activities.push({
			source,
			source_key: `${key}@${key}`,
			id_scheme: row.idScheme,
			national_id: row.nationalId,
			site_key: key,
		});
	}
	return batch;
}

/** Inserts rows into a temporary table, a JSON array per statement. */
async function insertJson(
	tx: TransactionSql,
	table: string,
	columns: string,
	rows: readonly object[],
) {
	for (let index = 0; index < rows.length; index += 2_000) {
		const chunk = JSON.stringify(rows.slice(index, index + 2_000));
		await tx.unsafe(
			`INSERT INTO ${table} SELECT * FROM jsonb_to_recordset($1::text::jsonb) AS r (${columns})`,
			[chunk],
		);
	}
}

const PEOPLE_COLUMNS = `id_scheme text, national_id text, name text, profession_code text,
	listing_slug text, slug text`;
const SITE_COLUMNS = `source text, source_key text, address_line text, postcode text, city text,
	longitude double precision, latitude double precision, phone text, place_code text,
	placed_by text`;
const ACTIVITY_COLUMNS =
	"source text, source_key text, id_scheme text, national_id text, site_key text";

const SCHEMES = Object.keys(IS_ID_SCHEMES);
const SOURCES = Object.values(IS_SITE_SOURCES);

/**
 * Stages the batch in temporary tables, finds each site's municipality, and drops suppressed
 * places (GDPR objections always win), with their sites.
 */
export async function stageIs(tx: TransactionSql, batch: IsBatch) {
	await tx.unsafe(`CREATE TEMP TABLE is_people (${PEOPLE_COLUMNS}) ON COMMIT DROP`);
	await tx.unsafe(
		`CREATE TEMP TABLE is_sites (${SITE_COLUMNS}, place_id integer,
			location geography(Point, 4326)) ON COMMIT DROP`,
	);
	await tx.unsafe(`CREATE TEMP TABLE is_activities (${ACTIVITY_COLUMNS}) ON COMMIT DROP`);
	await insertJson(tx, "is_people", PEOPLE_COLUMNS, batch.people);
	await insertJson(
		tx,
		"is_sites (source, source_key, address_line, postcode, city, longitude, latitude, phone, place_code, placed_by)",
		SITE_COLUMNS,
		batch.sites,
	);
	await insertJson(tx, "is_activities", ACTIVITY_COLUMNS, batch.activities);
	await tx`ALTER TABLE is_people ADD PRIMARY KEY (id_scheme, national_id)`;
	await tx`ALTER TABLE is_sites ADD PRIMARY KEY (source, source_key)`;
	await tx`ALTER TABLE is_activities ADD PRIMARY KEY (source, source_key)`;
	await tx`
		UPDATE is_sites s SET place_id = p.id,
			location = ST_SetSRID(ST_MakePoint(s.longitude, s.latitude), 4326)::geography
		FROM directory.places p
		WHERE p.country = 'IS' AND p.kind = 'commune' AND p.code = s.place_code AND p.removed_at IS NULL
	`;
	// A municipality of the locator the places no longer hold: left out, its page with it, rather
	// than kept without a place.
	const homeless = await tx<{ source_key: string }[]>`
		DELETE FROM is_sites WHERE place_id IS NULL RETURNING source_key
	`;
	if (homeless.length > 0) {
		const keys = homeless.map((row) => row.source_key);
		await tx`DELETE FROM is_activities WHERE site_key = ANY (${keys}::text[])`;
		await tx`
			DELETE FROM is_people r
			WHERE NOT EXISTS (
				SELECT 1 FROM is_activities a WHERE a.id_scheme = r.id_scheme AND a.national_id = r.national_id
			)
		`;
	}
	await tx`ANALYZE is_people, is_sites, is_activities`;

	const suppressed = await tx`
		DELETE FROM is_people r
		USING directory.suppressions s
		WHERE s.country = 'IS' AND s.id_scheme = r.id_scheme AND s.national_id = r.national_id
	`;
	await tx`
		DELETE FROM is_activities a
		WHERE NOT EXISTS (
			SELECT 1 FROM is_people p WHERE p.id_scheme = a.id_scheme AND p.national_id = a.national_id
		)
	`;
	await tx`
		DELETE FROM is_sites s
		WHERE NOT EXISTS (
			SELECT 1 FROM is_activities a WHERE a.source = s.source AND a.site_key = s.source_key
		)
	`;
	const [staged] = await tx<{ people: number; sites: number; placed: number; located: number }[]>`
		SELECT (SELECT count(*) FROM is_people)::integer AS people,
			count(*)::integer AS sites,
			count(s.place_id)::integer AS placed,
			count(s.location)::integer AS located
		FROM is_sites s
	`;
	return {
		people: staged?.people ?? 0,
		sites: staged?.sites ?? 0,
		placed: staged?.placed ?? 0,
		located: staged?.located ?? 0,
		homeless: homeless.length,
		placement: batch.placement,
		suppressed: suppressed.count,
	};
}

type Returned = { id: number; inserted: boolean }[];

const split = (rows: Returned) => ({
	inserted: rows.filter((row) => row.inserted).length,
	updated: rows.filter((row) => !row.inserted).length,
});

/**
 * Upserts the staged sites, at their postcode's point at city precision (no map pin: the lists
 * give an address, never a point), with the post town as the address's town and the list's
 * phone.
 */
export async function mergeIsSites(tx: TransactionSql) {
	const rows = await tx<Returned>`
		WITH src AS (
			SELECT s.*,
				md5(concat_ws('|', s.address_line, s.postcode, s.city, s.place_id,
					ST_AsText(s.location::geometry))) AS address_hash
			FROM is_sites s
		)
		INSERT INTO directory.sites AS s (
			source, source_key, kind, name, address_line, postcode, commune_label, country_code,
			place_id, location, geo_precision, geo_source, address_hash, phone, source_hash,
			source_seen_at
		)
		SELECT source, source_key, CASE WHEN source = 'is-osm' THEN 'health_center' ELSE 'office' END, NULL, address_line, postcode, city, 'IS',
			place_id, location, CASE WHEN source = 'is-osm' THEN 'address' ELSE 'city' END, CASE WHEN source = 'is-osm' THEN 'source' ELSE 'postcode' END, address_hash, phone,
			md5(concat_ws('|', address_line, postcode, city, place_id, phone, placed_by, address_hash)),
			now()
		FROM src
		ON CONFLICT (source, source_key) DO UPDATE SET
			name = excluded.name,
			address_line = excluded.address_line,
			postcode = excluded.postcode,
			commune_label = excluded.commune_label,
			country_code = excluded.country_code,
			place_id = excluded.place_id,
			location = excluded.location,
			geo_precision = excluded.geo_precision,
			geo_source = excluded.geo_source,
			address_hash = excluded.address_hash,
			phone = excluded.phone,
			source_hash = excluded.source_hash,
			source_seen_at = excluded.source_seen_at,
			removed_at = NULL,
			updated_at = now()
		WHERE s.source_hash IS DISTINCT FROM excluded.source_hash OR s.removed_at IS NOT NULL
		RETURNING s.id, (xmax = 0) AS inserted
	`;
	return { ids: rows.map((row) => row.id), ...split(rows) };
}

/**
 * Upserts the staged places (`country = 'IS'`): the name in `last_name` (and as the source name),
 * no first name. A page's slug is set once, at creation.
 */
export async function mergeIsPractitioners(tx: TransactionSql) {
	const rows = await tx<Returned>`
		INSERT INTO directory.practitioners AS p (
			country, id_scheme, national_id, first_name, last_name, first_name_source,
			last_name_source, profession_code, primary_specialty_code, listing_slug, slug,
			source_hash, source_seen_at, missing_runs, status
		)
		SELECT 'IS', r.id_scheme, r.national_id, '', r.name, '', r.name, r.profession_code, NULL,
			r.listing_slug, r.slug,
			md5(concat_ws('|', r.name, r.profession_code, r.listing_slug)),
			now(), 0, 'active'
		FROM is_people r
		ON CONFLICT (country, id_scheme, national_id) DO UPDATE SET
			first_name = excluded.first_name,
			last_name = excluded.last_name,
			first_name_source = excluded.first_name_source,
			last_name_source = excluded.last_name_source,
			profession_code = excluded.profession_code,
			primary_specialty_code = excluded.primary_specialty_code,
			listing_slug = excluded.listing_slug,
			source_hash = excluded.source_hash,
			source_seen_at = excluded.source_seen_at,
			missing_runs = 0,
			removed_at = NULL,
			status = CASE WHEN p.status = 'removed' THEN 'active' ELSE p.status END,
			updated_at = now()
		WHERE p.source_hash IS DISTINCT FROM excluded.source_hash
			OR p.missing_runs > 0
			OR p.status = 'removed'
		RETURNING p.id, (xmax = 0) AS inserted
	`;
	return split(rows);
}

/** Upserts the activities (one per place) and removes those the lists no longer give. */
export async function mergeIsActivities(tx: TransactionSql) {
	await tx`
		CREATE TEMP TABLE run_is_activities ON COMMIT DROP AS
		SELECT a.source, a.source_key, p.id AS practitioner_id, s.id AS site_id
		FROM is_activities a
		JOIN directory.practitioners p ON p.country = 'IS' AND p.id_scheme = a.id_scheme
			AND p.national_id = a.national_id
		LEFT JOIN directory.sites s ON s.source = a.source AND s.source_key = a.site_key
	`;
	await tx`ALTER TABLE run_is_activities ADD PRIMARY KEY (source, source_key)`;
	await tx`ANALYZE run_is_activities`;
	const rows = await tx<Returned>`
		INSERT INTO directory.activities AS act (
			practitioner_id, site_id, source, source_key, skill_type_code, skill_code, practice_kind,
			source_hash, source_seen_at
		)
		SELECT r.practitioner_id, r.site_id, r.source, r.source_key, NULL, NULL, CASE WHEN r.source = 'is-osm' THEN 'health_center' ELSE 'office' END,
			md5(concat_ws('|', r.practitioner_id, r.site_id)), now()
		FROM run_is_activities r
		ON CONFLICT (source, source_key) DO UPDATE SET
			site_id = excluded.site_id,
			skill_type_code = excluded.skill_type_code,
			skill_code = excluded.skill_code,
			practice_kind = excluded.practice_kind,
			source_hash = excluded.source_hash,
			source_seen_at = excluded.source_seen_at,
			removed_at = NULL,
			updated_at = now()
		WHERE act.source_hash IS DISTINCT FROM excluded.source_hash OR act.removed_at IS NOT NULL
		RETURNING act.id, (xmax = 0) AS inserted
	`;
	// The rows just written are invisible to autovacuum (#90).
	await analyzeTables(tx, REMOVAL_TABLES);
	const removed = await tx<{ id: number }[]>`
		UPDATE directory.activities act SET removed_at = now(), updated_at = now()
		FROM directory.practitioners p
		WHERE p.id = act.practitioner_id AND p.country = 'IS' AND p.id_scheme = ANY (${SCHEMES}::text[])
			AND act.source = ANY (${SOURCES}::text[]) AND act.removed_at IS NULL
			AND EXISTS (
				SELECT 1 FROM is_people r WHERE r.id_scheme = p.id_scheme AND r.national_id = p.national_id
			)
			AND NOT EXISTS (
				SELECT 1 FROM run_is_activities r WHERE r.source = act.source AND r.source_key = act.source_key
			)
		RETURNING act.id
	`;
	return { ...split(rows), removed: removed.length };
}

/**
 * How many runs in a row a place must be missing from the lists before its page is removed: two,
 * as in the other markets.
 */
export const IS_MISSING_RUNS = 2;

/**
 * Absences: a place missing from the lists is counted missing, and removed after `IS_MISSING_RUNS`
 * runs in a row (an owner-claimed page is kept and counted for review).
 */
export async function markIsMissing(tx: TransactionSql, includeMapped = false) {
	const schemes = includeMapped ? SCHEMES : SCHEMES.filter((scheme) => scheme !== "IS-OSM");
	await tx`
		UPDATE directory.practitioners p SET missing_runs = 0, updated_at = now()
		WHERE p.country = 'IS' AND p.missing_runs > 0
			AND EXISTS (
				SELECT 1 FROM is_people r WHERE r.id_scheme = p.id_scheme AND r.national_id = p.national_id
			)
	`;
	const missing = await tx`
		UPDATE directory.practitioners p SET missing_runs = p.missing_runs + 1, updated_at = now()
		WHERE p.country = 'IS' AND p.id_scheme = ANY (${schemes}::text[]) AND p.status = 'active'
			AND NOT EXISTS (
				SELECT 1 FROM is_people r WHERE r.id_scheme = p.id_scheme AND r.national_id = p.national_id
			)
	`;
	const removed = await tx`
		UPDATE directory.practitioners SET status = 'removed', removed_at = now(), indexable = false,
			updated_at = now()
		WHERE country = 'IS' AND id_scheme = ANY (${schemes}::text[]) AND status = 'active'
			AND missing_runs >= ${IS_MISSING_RUNS} AND claim_status = 'unclaimed'
	`;
	const [review] = await tx<{ count: number }[]>`
		SELECT count(*)::integer AS count FROM directory.practitioners
		WHERE country = 'IS' AND status = 'active' AND missing_runs >= 1 AND claim_status <> 'unclaimed'
	`;
	return {
		missing: missing.count,
		removed: removed.count,
		claimedNeedingReview: review?.count ?? 0,
	};
}
