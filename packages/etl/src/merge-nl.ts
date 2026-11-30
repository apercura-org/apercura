/**
 * Merge of the parsed Dutch lists into the shared directory schema (`country = 'NL'`), in the
 * import's one transaction.
 *
 * A place of care is a row of `directory.practitioners` (the page's subject) under its scheme
 * (`NL-KVK` or `NL-IGJ` for a pharmacy, `NL-RIVM` for a hospital location), its name in
 * `last_name` and no first name; its address is its one site, linked by an activity. A place is
 * placed in the municipality the BAG names for its address (`placeFacility`), else in the one its
 * town names, and located at its BAG address (address precision: a map pin), else at its
 * postcode's centre (street precision), else at its municipality's centre (city precision: no
 * pin). A place placed in no municipality is left out. The rows are built here, in memory (about
 * 2,200 places), then upserted set-based, guarded by row hashes, so a second run over the same
 * files changes nothing.
 */
import { NL_ID_SCHEMES, type NlIdScheme, nlFacilitySlug } from "@apercura/core";
import { nlListingSlugFor } from "@apercura/core/taxonomy";
import type { TransactionSql } from "./lib/db";
import { addressCacheKey, type NlLocation } from "./sources/nl/locate";
import { type NlPlaceIndex, placeFacility } from "./sources/nl/places";
import { NL_SOURCES, type NlSourceId, type ParseResult } from "./sources/nl/types";

export type NlPerson = {
	id_scheme: NlIdScheme;
	national_id: string;
	name: string;
	profession_code: string;
	listing_slug: string | null;
	slug: string;
};

export type NlSite = {
	source: string;
	source_key: string;
	address_line: string;
	postcode: string;
	city: string;
	longitude: number | null;
	latitude: number | null;
	precision: "address" | "street" | null;
	place_id: number;
	placed_by: string;
};

export type NlActivity = {
	source: string;
	source_key: string;
	id_scheme: NlIdScheme;
	national_id: string;
	site_key: string;
};

export type NlBatch = {
	people: NlPerson[];
	sites: NlSite[];
	activities: NlActivity[];
	/** How the places of care were placed and located, and what was left out. */
	placement: {
		/** At their BAG address's point. */
		atAddress: number;
		/** At their postcode's centre (the BAG does not know the address). */
		atPostcode: number;
		/** At their municipality's centre (neither address nor postcode found). */
		centre: number;
		/** Placed by the municipality the BAG names, or by the town the list names. */
		byAddress: number;
		byTown: number;
		/** Places of care the BAG does not know and whose town names no municipality: left out. */
		unplaced: number;
	};
};

/** Groups the parsed rows into places of care, sites and activities, placed and located. */
export function buildNlBatch(
	results: readonly ParseResult[],
	locations: ReadonlyMap<string, NlLocation | null>,
	places: NlPlaceIndex,
): NlBatch {
	const batch: NlBatch = {
		people: [],
		sites: [],
		activities: [],
		placement: { atAddress: 0, atPostcode: 0, centre: 0, byAddress: 0, byTown: 0, unplaced: 0 },
	};
	for (const result of results) {
		const { siteSource } = NL_SOURCES[result.source];
		for (const row of result.rows) {
			const location = locations.get(addressCacheKey(row)) ?? null;
			const placement = placeFacility(location, row.town, places);
			if (!placement) {
				batch.placement.unplaced++;
				continue;
			}
			if (placement.placedBy === "address") batch.placement.byAddress++;
			else batch.placement.byTown++;
			// A point the BAG gives is kept only in the municipality it names, or when the place was
			// told by it: a point is never printed in another municipality than the page's.
			const point =
				location && (!location.municipality || location.municipality === placement.place.code)
					? location
					: null;
			if (point?.precision === "address") batch.placement.atAddress++;
			else if (point) batch.placement.atPostcode++;
			else batch.placement.centre++;
			const site: NlSite = {
				source: siteSource,
				source_key: row.nationalId,
				address_line: row.street,
				postcode: row.postcode,
				// The town as the BAG names it (`Aalsmeer`), else as the list writes it.
				city: point?.town ?? row.town,
				longitude: point?.longitude ?? null,
				latitude: point?.latitude ?? null,
				precision: point?.precision ?? null,
				place_id: placement.place.id,
				placed_by: placement.placedBy,
			};
			batch.people.push({
				id_scheme: row.idScheme,
				national_id: row.nationalId,
				name: row.name,
				profession_code: row.professionCode,
				listing_slug: nlListingSlugFor(row.professionCode, null),
				slug: nlFacilitySlug(row.name, row.idScheme, row.nationalId),
			});
			batch.sites.push(site);
			batch.activities.push({
				source: siteSource,
				source_key: `${row.nationalId}@${site.source_key}`,
				id_scheme: row.idScheme,
				national_id: row.nationalId,
				site_key: site.source_key,
			});
		}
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
	longitude double precision, latitude double precision, precision text, place_id integer,
	placed_by text`;
const ACTIVITY_COLUMNS =
	"source text, source_key text, id_scheme text, national_id text, site_key text";

const SCHEMES = Object.keys(NL_ID_SCHEMES);

/** Stages the batch in temporary tables and drops suppressed places (GDPR objections always win). */
export async function stageNl(tx: TransactionSql, batch: NlBatch) {
	await tx.unsafe(`CREATE TEMP TABLE nl_people (${PEOPLE_COLUMNS}) ON COMMIT DROP`);
	await tx.unsafe(
		`CREATE TEMP TABLE nl_sites (${SITE_COLUMNS}, location geography(Point, 4326)) ON COMMIT DROP`,
	);
	await tx.unsafe(`CREATE TEMP TABLE nl_activities (${ACTIVITY_COLUMNS}) ON COMMIT DROP`);
	await insertJson(tx, "nl_people", PEOPLE_COLUMNS, batch.people);
	await insertJson(
		tx,
		"nl_sites (source, source_key, address_line, postcode, city, longitude, latitude, precision, place_id, placed_by)",
		SITE_COLUMNS,
		batch.sites,
	);
	await insertJson(tx, "nl_activities", ACTIVITY_COLUMNS, batch.activities);
	await tx`ALTER TABLE nl_people ADD PRIMARY KEY (id_scheme, national_id)`;
	await tx`ALTER TABLE nl_sites ADD PRIMARY KEY (source, source_key)`;
	await tx`ALTER TABLE nl_activities ADD PRIMARY KEY (source, source_key)`;
	await tx`
		UPDATE nl_sites SET location = ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography
		WHERE longitude IS NOT NULL AND latitude IS NOT NULL
	`;
	await tx`ANALYZE nl_people, nl_sites, nl_activities`;

	const suppressed = await tx`
		DELETE FROM nl_people r
		USING directory.suppressions s
		WHERE s.country = 'NL' AND s.id_scheme = r.id_scheme AND s.national_id = r.national_id
	`;
	await tx`
		DELETE FROM nl_activities a
		WHERE NOT EXISTS (
			SELECT 1 FROM nl_people p WHERE p.id_scheme = a.id_scheme AND p.national_id = a.national_id
		)
	`;
	await tx`
		DELETE FROM nl_sites s
		WHERE NOT EXISTS (
			SELECT 1 FROM nl_activities a WHERE a.source = s.source AND a.site_key = s.source_key
		)
	`;
	const [staged] = await tx<
		{ people: number; sites: number; placed: number; located: number; atPoint: number }[]
	>`
		SELECT (SELECT count(*) FROM nl_people)::integer AS people,
			count(*)::integer AS sites,
			count(s.place_id)::integer AS placed,
			count(*) FILTER (WHERE s.location IS NOT NULL OR p.centroid IS NOT NULL)::integer AS located,
			count(*) FILTER (WHERE s.location IS NOT NULL)::integer AS "atPoint"
		FROM nl_sites s
		LEFT JOIN directory.places p ON p.id = s.place_id
	`;
	return {
		people: staged?.people ?? 0,
		sites: staged?.sites ?? 0,
		placed: staged?.placed ?? 0,
		located: staged?.located ?? 0,
		atPoint: staged?.atPoint ?? 0,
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
 * Upserts the staged sites: at the BAG address (address precision) or postcode centre (street
 * precision), else at the municipality's centre (city precision, no map pin).
 */
export async function mergeNlSites(tx: TransactionSql) {
	const rows = await tx<Returned>`
		WITH src AS (
			SELECT s.*, CASE WHEN p.kind = 'commune' THEN p.centroid END AS centroid,
				md5(concat_ws('|', s.address_line, s.postcode, s.city, s.place_id, s.precision,
					ST_AsText(s.location::geometry))) AS address_hash
			FROM nl_sites s
			LEFT JOIN directory.places p ON p.id = s.place_id
		)
		INSERT INTO directory.sites AS s (
			source, source_key, kind, name, address_line, postcode, commune_label, country_code,
			place_id, location, geo_precision, geo_source, address_hash, phone, source_hash,
			source_seen_at
		)
		SELECT source, source_key, 'office', NULL, address_line, postcode, city, 'NL',
			place_id, coalesce(location, centroid),
			CASE WHEN location IS NOT NULL THEN precision WHEN centroid IS NOT NULL THEN 'city' END,
			CASE WHEN location IS NOT NULL THEN 'bag' WHEN centroid IS NOT NULL THEN 'centroid' END,
			address_hash, NULL,
			md5(concat_ws('|', address_line, postcode, city, place_id, address_hash,
				ST_AsText(centroid::geometry))),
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
 * Upserts the staged places of care (`country = 'NL'`): the name in `last_name` (and as the
 * source name), no first name. A page's slug is set once, at creation.
 */
export async function mergeNlPractitioners(tx: TransactionSql) {
	const rows = await tx<Returned>`
		INSERT INTO directory.practitioners AS p (
			country, id_scheme, national_id, first_name, last_name, first_name_source,
			last_name_source, profession_code, primary_specialty_code, listing_slug, slug,
			source_hash, source_seen_at, missing_runs, status
		)
		SELECT 'NL', r.id_scheme, r.national_id, '', r.name, '', r.name, r.profession_code, NULL,
			r.listing_slug, r.slug,
			md5(concat_ws('|', r.name, r.profession_code, r.listing_slug)),
			now(), 0, 'active'
		FROM nl_people r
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

/**
 * Upserts the activities (one per place of care) and removes those the lists read no longer
 * give; a list left out of the run keeps its activities.
 */
export async function mergeNlActivities(tx: TransactionSql, sources: readonly NlSourceId[]) {
	const siteSources = sources.map((source) => NL_SOURCES[source].siteSource);
	await tx`
		CREATE TEMP TABLE run_nl_activities ON COMMIT DROP AS
		SELECT a.source, a.source_key, p.id AS practitioner_id, s.id AS site_id
		FROM nl_activities a
		JOIN directory.practitioners p ON p.country = 'NL' AND p.id_scheme = a.id_scheme
			AND p.national_id = a.national_id
		LEFT JOIN directory.sites s ON s.source = a.source AND s.source_key = a.site_key
	`;
	await tx`ALTER TABLE run_nl_activities ADD PRIMARY KEY (source, source_key)`;
	await tx`ANALYZE run_nl_activities`;
	const rows = await tx<Returned>`
		INSERT INTO directory.activities AS act (
			practitioner_id, site_id, source, source_key, skill_type_code, skill_code, practice_kind,
			source_hash, source_seen_at
		)
		SELECT r.practitioner_id, r.site_id, r.source, r.source_key, NULL, NULL, 'office',
			md5(concat_ws('|', r.practitioner_id, r.site_id)), now()
		FROM run_nl_activities r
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
	await tx`ANALYZE directory.practitioners, directory.activities`;
	const removed = await tx<{ id: number }[]>`
		UPDATE directory.activities act SET removed_at = now(), updated_at = now()
		FROM directory.practitioners p
		WHERE p.id = act.practitioner_id AND p.country = 'NL' AND p.id_scheme = ANY (${SCHEMES}::text[])
			AND act.source = ANY (${siteSources}::text[]) AND act.removed_at IS NULL
			AND EXISTS (
				SELECT 1 FROM nl_people r WHERE r.id_scheme = p.id_scheme AND r.national_id = p.national_id
			)
			AND NOT EXISTS (
				SELECT 1 FROM run_nl_activities r WHERE r.source = act.source AND r.source_key = act.source_key
			)
		RETURNING act.id
	`;
	return { ...split(rows), removed: removed.length };
}

/**
 * How many runs in a row a place of a list read in the run must be missing from it before its
 * page is removed: two weekly registers for the pharmacies, as in the other markets; the yearly
 * hospital list, one edition.
 */
export const NL_MISSING_RUNS: Readonly<Record<NlSourceId, number>> = {
	apotheken: 2,
	ziekenhuizen: 1,
};

/**
 * Absences: a place of a list read in this run and missing from it is counted missing, and
 * removed after `NL_MISSING_RUNS` runs in a row (an owner-claimed page is kept and counted for
 * review). A list's places are told by their schemes, so a list left out of the run never counts
 * another's missing.
 */
export async function markNlMissing(tx: TransactionSql, sources: readonly NlSourceId[]) {
	await tx`
		UPDATE directory.practitioners p SET missing_runs = 0, updated_at = now()
		WHERE p.country = 'NL' AND p.missing_runs > 0
			AND EXISTS (
				SELECT 1 FROM nl_people r WHERE r.id_scheme = p.id_scheme AND r.national_id = p.national_id
			)
	`;
	let missing = 0;
	let removed = 0;
	for (const source of sources) {
		const schemes = [...NL_SOURCES[source].schemes];
		const counted = await tx`
			UPDATE directory.practitioners p SET missing_runs = p.missing_runs + 1, updated_at = now()
			WHERE p.country = 'NL' AND p.id_scheme = ANY (${schemes}::text[]) AND p.status = 'active'
				AND NOT EXISTS (
					SELECT 1 FROM nl_people r WHERE r.id_scheme = p.id_scheme AND r.national_id = p.national_id
				)
		`;
		missing += counted.count;
		const result = await tx`
			UPDATE directory.practitioners SET status = 'removed', removed_at = now(), indexable = false,
				updated_at = now()
			WHERE country = 'NL' AND id_scheme = ANY (${schemes}::text[])
				AND status = 'active' AND missing_runs >= ${NL_MISSING_RUNS[source]}
				AND claim_status = 'unclaimed'
		`;
		removed += result.count;
	}
	const [review] = await tx<{ count: number }[]>`
		SELECT count(*)::integer AS count FROM directory.practitioners
		WHERE country = 'NL' AND status = 'active' AND missing_runs >= 1 AND claim_status <> 'unclaimed'
	`;
	return { missing, removed, claimedNeedingReview: review?.count ?? 0 };
}
