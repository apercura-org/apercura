/**
 * Merge of the parsed Slovak layers into the shared directory schema (`country = 'SK'`), in the
 * import's one transaction.
 *
 * A health facility or a pharmacy of a region's eVÚC register is a row of
 * `directory.practitioners` (the page's subject, never a person) under its layer's scheme
 * (`SK-BBSK`, `SK-BBSK-LEK`, `SK-TTSK`, `SK-TTSK-LEK`), its name as the register gives it in
 * `last_name` and no first name; its address is its one site, linked by an activity of its
 * layer. A facility is placed in its municipality (`placeSkRow`) and located at the layer's point
 * (a map pin), else at its municipality's (city precision). The post town of its address
 * (`974 01 Banská Bystrica`) is the address's town (`commune_label`). A facility placed in no
 * municipality is left out. The rows are built here, in memory (about 5,000), then upserted
 * set-based, guarded by row hashes, so a second run over the same layers changes nothing.
 */
import { SK_ID_SCHEMES, type SkIdScheme, skFacilitySlug, skUrlKey } from "@apercura/core";
import { SK_HOSPITAL, SK_POLYCLINIC, skListingSlugFor } from "@apercura/core/taxonomy";
import type { TransactionSql } from "./lib/db";
import { analyzeTables, REMOVAL_TABLES } from "./merge";
import { placeSkRow, type SkPlacementIndex } from "./sources/sk/places";
import { type ParseResult, SK_SITE_SOURCE, SK_SOURCES } from "./sources/sk/types";

export type SkPerson = {
	id_scheme: SkIdScheme;
	national_id: string;
	name: string;
	profession_code: string;
	listing_slug: string | null;
	slug: string;
};

export type SkSite = {
	source_key: string;
	kind: "office" | "health_center" | "hospital";
	address_line: string | null;
	postcode: string | null;
	/** The post town of the address, else the municipality's name. */
	city: string;
	/** The layer's point, or null. */
	longitude: number | null;
	latitude: number | null;
	/** The municipality's code. */
	place_code: string;
	placed_by: string;
	phone: string | null;
};

export type SkActivity = {
	source: string;
	source_key: string;
	id_scheme: SkIdScheme;
	national_id: string;
	site_key: string;
	practice_kind: SkSite["kind"];
};

export type SkPlacement = {
	/** By the municipality code the layer gives. */
	byCode: number;
	/** By their municipality's name in their district. */
	byName: number;
	/** By their postcode. */
	byPostcode: number;
	/** In no municipality: left out. */
	unplaced: number;
	/** Placed outside the region whose register lists them (kept, counted). */
	outsideRegion: number;
};

export type SkBatch = {
	people: SkPerson[];
	sites: SkSite[];
	activities: SkActivity[];
	placement: SkPlacement;
};

/** A site's kind, from its facility's: a hospital, a polyclinic (a health centre), else an office. */
function siteKind(professionCode: string): SkSite["kind"] {
	if (professionCode === SK_HOSPITAL) return "hospital";
	if (professionCode === SK_POLYCLINIC) return "health_center";
	return "office";
}

/** Groups the parsed rows into pages, sites and activities, each placed in its municipality. */
export function buildSkBatch(results: readonly ParseResult[], index: SkPlacementIndex): SkBatch {
	const batch: SkBatch = {
		people: [],
		sites: [],
		activities: [],
		placement: { byCode: 0, byName: 0, byPostcode: 0, unplaced: 0, outsideRegion: 0 },
	};
	for (const result of results) {
		const config = SK_SOURCES[result.source];
		for (const row of result.rows) {
			const placed = placeSkRow(row, index);
			if (!placed) {
				batch.placement.unplaced++;
				continue;
			}
			if (placed.placedBy === "code") batch.placement.byCode++;
			else if (placed.placedBy === "name") batch.placement.byName++;
			else batch.placement.byPostcode++;
			if (placed.region !== config.region) batch.placement.outsideRegion++;
			const key = skUrlKey(row.idScheme, row.nationalId);
			const kind = siteKind(row.professionCode);
			batch.people.push({
				id_scheme: row.idScheme,
				national_id: row.nationalId,
				name: row.name,
				profession_code: row.professionCode,
				listing_slug: skListingSlugFor(row.professionCode, null),
				slug: skFacilitySlug(row.name, row.idScheme, row.nationalId),
			});
			batch.sites.push({
				source_key: key,
				kind,
				address_line: row.street,
				postcode: row.postcode,
				city: row.postTown ?? index.municipalities.get(placed.code)?.name ?? row.municipality,
				longitude: row.longitude,
				latitude: row.latitude,
				place_code: placed.code,
				placed_by: placed.placedBy,
				phone: row.phone,
			});
			batch.activities.push({
				source: config.registry,
				source_key: `${key}@${key}`,
				id_scheme: row.idScheme,
				national_id: row.nationalId,
				site_key: key,
				practice_kind: kind,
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
const SITE_COLUMNS = `source_key text, kind text, address_line text, postcode text, city text,
	longitude double precision, latitude double precision, place_code text, placed_by text,
	phone text`;
const ACTIVITY_COLUMNS = `source text, source_key text, id_scheme text, national_id text,
	site_key text, practice_kind text`;

const SCHEMES = Object.keys(SK_ID_SCHEMES);

/**
 * Stages the batch in temporary tables, finds each site's municipality, and drops suppressed
 * pages (GDPR objections always win, under each page's scheme), with their sites.
 */
export async function stageSk(tx: TransactionSql, batch: SkBatch) {
	await tx.unsafe(`CREATE TEMP TABLE sk_people (${PEOPLE_COLUMNS}) ON COMMIT DROP`);
	await tx.unsafe(`CREATE TEMP TABLE sk_sites (${SITE_COLUMNS}, place_id integer) ON COMMIT DROP`);
	await tx.unsafe(`CREATE TEMP TABLE sk_activities (${ACTIVITY_COLUMNS}) ON COMMIT DROP`);
	await insertJson(tx, "sk_people", PEOPLE_COLUMNS, batch.people);
	await insertJson(
		tx,
		"sk_sites (source_key, kind, address_line, postcode, city, longitude, latitude, place_code, placed_by, phone)",
		SITE_COLUMNS,
		batch.sites,
	);
	await insertJson(tx, "sk_activities", ACTIVITY_COLUMNS, batch.activities);
	await tx`ALTER TABLE sk_people ADD PRIMARY KEY (id_scheme, national_id)`;
	await tx`ALTER TABLE sk_sites ADD PRIMARY KEY (source_key)`;
	await tx`ALTER TABLE sk_activities ADD PRIMARY KEY (source, source_key)`;
	await tx`
		UPDATE sk_sites s SET place_id = p.id
		FROM directory.places p
		WHERE p.country = 'SK' AND p.kind = 'commune' AND p.code = s.place_code AND p.removed_at IS NULL
	`;
	// A municipality of the locator the places no longer hold: left out, its page with it, rather
	// than kept without a place.
	const homeless = await tx<{ source_key: string }[]>`
		DELETE FROM sk_sites WHERE place_id IS NULL RETURNING source_key
	`;
	if (homeless.length > 0) {
		const keys = homeless.map((row) => row.source_key);
		await tx`DELETE FROM sk_activities WHERE site_key = ANY (${keys}::text[])`;
		await tx`
			DELETE FROM sk_people r
			WHERE NOT EXISTS (
				SELECT 1 FROM sk_activities a WHERE a.id_scheme = r.id_scheme AND a.national_id = r.national_id
			)
		`;
	}
	await tx`ANALYZE sk_people, sk_sites, sk_activities`;

	const suppressed = await tx`
		DELETE FROM sk_people r
		USING directory.suppressions s
		WHERE s.country = 'SK' AND s.id_scheme = r.id_scheme AND s.national_id = r.national_id
	`;
	await tx`
		DELETE FROM sk_activities a
		WHERE NOT EXISTS (
			SELECT 1 FROM sk_people p WHERE p.id_scheme = a.id_scheme AND p.national_id = a.national_id
		)
	`;
	await tx`
		DELETE FROM sk_sites s
		WHERE NOT EXISTS (SELECT 1 FROM sk_activities a WHERE a.site_key = s.source_key)
	`;
	const [staged] = await tx<
		{ people: number; sites: number; placed: number; withPoint: number; withPhone: number }[]
	>`
		SELECT (SELECT count(*) FROM sk_people)::integer AS people,
			count(*)::integer AS sites,
			count(s.place_id)::integer AS placed,
			count(*) FILTER (WHERE s.latitude IS NOT NULL)::integer AS "withPoint",
			count(s.phone)::integer AS "withPhone"
		FROM sk_sites s
	`;
	return {
		people: staged?.people ?? 0,
		sites: staged?.sites ?? 0,
		placed: staged?.placed ?? 0,
		withPoint: staged?.withPoint ?? 0,
		withPhone: staged?.withPhone ?? 0,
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
 * Upserts the staged sites: at the layer's point (address precision, a map pin), else at the
 * municipality's point (city precision, no map pin), with the post town as the address's town.
 */
export async function mergeSkSites(tx: TransactionSql) {
	const rows = await tx<Returned>`
		WITH src AS (
			SELECT s.*,
				CASE WHEN s.latitude IS NOT NULL
					THEN ST_SetSRID(ST_MakePoint(s.longitude, s.latitude), 4326)::geography END AS point,
				p.centroid,
				md5(concat_ws('|', s.address_line, s.postcode, s.city, s.place_id, s.latitude,
					s.longitude)) AS address_hash
			FROM sk_sites s
			LEFT JOIN directory.places p ON p.id = s.place_id
		)
		INSERT INTO directory.sites AS s (
			source, source_key, kind, name, address_line, postcode, commune_label, country_code,
			place_id, location, geo_precision, geo_source, address_hash, phone, source_hash,
			source_seen_at
		)
		SELECT ${SK_SITE_SOURCE}, source_key, kind, NULL, address_line, postcode, city, 'SK',
			place_id, coalesce(point, centroid),
			CASE WHEN point IS NOT NULL THEN 'address' WHEN centroid IS NOT NULL THEN 'city' END,
			CASE WHEN point IS NOT NULL THEN 'source' WHEN centroid IS NOT NULL THEN 'centroid' END,
			address_hash, phone,
			md5(concat_ws('|', kind, address_line, postcode, city, place_id, placed_by, address_hash,
				phone, ST_AsText(coalesce(point, centroid)::geometry))),
			now()
		FROM src
		ON CONFLICT (source, source_key) DO UPDATE SET
			kind = excluded.kind,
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
 * Upserts the staged pages (`country = 'SK'`): the name as the register gives it in `last_name`
 * (and as the source name), no first name. A page's slug is set once, at creation.
 */
export async function mergeSkPractitioners(tx: TransactionSql) {
	const rows = await tx<Returned>`
		INSERT INTO directory.practitioners AS p (
			country, id_scheme, national_id, first_name, last_name, first_name_source,
			last_name_source, profession_code, primary_specialty_code, listing_slug, slug,
			source_hash, source_seen_at, missing_runs, status
		)
		SELECT 'SK', r.id_scheme, r.national_id, '', r.name, '', r.name, r.profession_code, NULL,
			r.listing_slug, r.slug,
			md5(concat_ws('|', r.name, r.profession_code, r.listing_slug)),
			now(), 0, 'active'
		FROM sk_people r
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
 * Upserts the activities (one per page) and removes those of the layers loaded by the run
 * (`sources`, their registry ids) that the layers no longer give: a layer that failed keeps them.
 */
export async function mergeSkActivities(tx: TransactionSql, sources: readonly string[]) {
	await tx`
		CREATE TEMP TABLE run_sk_activities ON COMMIT DROP AS
		SELECT a.source, a.source_key, p.id AS practitioner_id, s.id AS site_id, a.practice_kind
		FROM sk_activities a
		JOIN directory.practitioners p ON p.country = 'SK' AND p.id_scheme = a.id_scheme
			AND p.national_id = a.national_id
		LEFT JOIN directory.sites s ON s.source = ${SK_SITE_SOURCE} AND s.source_key = a.site_key
	`;
	await tx`ALTER TABLE run_sk_activities ADD PRIMARY KEY (source, source_key)`;
	await tx`ANALYZE run_sk_activities`;
	const rows = await tx<Returned>`
		INSERT INTO directory.activities AS act (
			practitioner_id, site_id, source, source_key, skill_type_code, skill_code, practice_kind,
			source_hash, source_seen_at
		)
		SELECT r.practitioner_id, r.site_id, r.source, r.source_key, NULL, NULL, r.practice_kind,
			md5(concat_ws('|', r.practitioner_id, r.site_id, r.practice_kind)), now()
		FROM run_sk_activities r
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
		WHERE p.id = act.practitioner_id AND p.country = 'SK' AND p.id_scheme = ANY (${SCHEMES}::text[])
			AND act.source = ANY (${sources as string[]}::text[]) AND act.removed_at IS NULL
			AND NOT EXISTS (
				SELECT 1 FROM run_sk_activities r WHERE r.source = act.source AND r.source_key = act.source_key
			)
		RETURNING act.id
	`;
	return { ...split(rows), removed: removed.length };
}

/**
 * How many runs in a row a page must be missing from its layer before it is removed: two, as in
 * the other markets (a facility that changes hands between two nightly extracts keeps its page).
 */
export const SK_MISSING_RUNS = 2;

/**
 * Absences, within the schemes of the layers loaded by the run (`schemes`): a page its layer no
 * longer gives is counted missing, and removed after `SK_MISSING_RUNS` runs in a row (an
 * owner-claimed page is kept and counted for review). A layer that failed keeps its pages.
 */
export async function markSkMissing(tx: TransactionSql, schemes: readonly string[]) {
	const list = schemes as string[];
	await tx`
		UPDATE directory.practitioners p SET missing_runs = 0, updated_at = now()
		WHERE p.country = 'SK' AND p.missing_runs > 0
			AND EXISTS (
				SELECT 1 FROM sk_people r WHERE r.id_scheme = p.id_scheme AND r.national_id = p.national_id
			)
	`;
	const missing = await tx`
		UPDATE directory.practitioners p SET missing_runs = p.missing_runs + 1, updated_at = now()
		WHERE p.country = 'SK' AND p.id_scheme = ANY (${list}::text[]) AND p.status = 'active'
			AND NOT EXISTS (
				SELECT 1 FROM sk_people r WHERE r.id_scheme = p.id_scheme AND r.national_id = p.national_id
			)
	`;
	const removed = await tx`
		UPDATE directory.practitioners SET status = 'removed', removed_at = now(), indexable = false,
			updated_at = now()
		WHERE country = 'SK' AND id_scheme = ANY (${list}::text[]) AND status = 'active'
			AND missing_runs >= ${SK_MISSING_RUNS} AND claim_status = 'unclaimed'
	`;
	const [review] = await tx<{ count: number }[]>`
		SELECT count(*)::integer AS count FROM directory.practitioners
		WHERE country = 'SK' AND status = 'active' AND missing_runs >= 1 AND claim_status <> 'unclaimed'
	`;
	return {
		missing: missing.count,
		removed: removed.count,
		claimedNeedingReview: review?.count ?? 0,
	};
}
