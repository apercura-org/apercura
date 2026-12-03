/**
 * Merge of the parsed Danish list into the shared directory schema (`country = 'DK'`), in the
 * import's one transaction.
 *
 * A pharmacy, or a branch, of the Medicines Agency's list is a row of `directory.practitioners`
 * (the page's subject) under the scheme `DK-LMST`, keyed by its numbers (`3`, `3f1`), its name in
 * `last_name` and no first name; its address is its one site, linked by an activity. A unit is
 * placed in the municipality of its postcode (`placeDkPharmacy`) and located at its postcode's
 * point (city precision: no map pin, the list gives no coordinates). The postal district the list
 * writes after the postcode (`8000 Aarhus C`, `2900 Hellerup`) is the address's town
 * (`commune_label`). A unit placed in no municipality is left out. The rows are built here, in
 * memory (about 540), then upserted set-based, guarded by row hashes, so a second run over the
 * same list changes nothing.
 */
import { DK_ID_SCHEMES, type DkIdScheme, dkFacilitySlug } from "@apercura/core";
import { dkListingSlugFor } from "@apercura/core/taxonomy";
import type { TransactionSql } from "./lib/db";
import { analyzeTables, REMOVAL_TABLES } from "./merge";
import { type DkPlacementIndex, placeDkPharmacy } from "./sources/dk/places";
import { DK_SCHEME, DK_SITE_SOURCE, type ParseResult } from "./sources/dk/types";

export type DkPerson = {
	id_scheme: DkIdScheme;
	national_id: string;
	name: string;
	profession_code: string;
	listing_slug: string | null;
	slug: string;
};

export type DkSite = {
	source: string;
	source_key: string;
	address_line: string;
	postcode: string;
	/** The postal district the list writes after the postcode. */
	city: string;
	longitude: number;
	latitude: number;
	/** The municipality's code. */
	place_code: string;
	placed_by: string;
};

export type DkActivity = {
	source: string;
	source_key: string;
	id_scheme: DkIdScheme;
	national_id: string;
	site_key: string;
};

export type DkPlacement = {
	/** In the municipality GeoNames gives their postcode. */
	byPostcode: number;
	/** In the one municipality with a locality of their town's name (their postcode unknown). */
	byTown: number;
	/** In no municipality: left out. */
	unplaced: number;
};

export type DkBatch = {
	people: DkPerson[];
	sites: DkSite[];
	activities: DkActivity[];
	placement: DkPlacement;
};

/** Groups the parsed rows into units, sites and activities, each placed in its municipality. */
export function buildDkBatch(result: ParseResult, index: DkPlacementIndex): DkBatch {
	const batch: DkBatch = {
		people: [],
		sites: [],
		activities: [],
		placement: { byPostcode: 0, byTown: 0, unplaced: 0 },
	};
	for (const row of result.rows) {
		const placed = placeDkPharmacy(row, index);
		if (!placed) {
			batch.placement.unplaced++;
			continue;
		}
		if (placed.placedBy === "postcode") batch.placement.byPostcode++;
		else batch.placement.byTown++;
		batch.people.push({
			id_scheme: DK_SCHEME,
			national_id: row.nationalId,
			name: row.name,
			profession_code: row.professionCode,
			listing_slug: dkListingSlugFor(row.professionCode, null),
			slug: dkFacilitySlug(row.name, row.nationalId),
		});
		batch.sites.push({
			source: DK_SITE_SOURCE,
			source_key: row.nationalId,
			address_line: row.street,
			postcode: row.postcode,
			city: row.town,
			longitude: placed.longitude,
			latitude: placed.latitude,
			place_code: placed.code,
			placed_by: placed.placedBy,
		});
		batch.activities.push({
			source: DK_SITE_SOURCE,
			source_key: `${row.nationalId}@${row.nationalId}`,
			id_scheme: DK_SCHEME,
			national_id: row.nationalId,
			site_key: row.nationalId,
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
	longitude double precision, latitude double precision, place_code text, placed_by text`;
const ACTIVITY_COLUMNS =
	"source text, source_key text, id_scheme text, national_id text, site_key text";

const SCHEMES = Object.keys(DK_ID_SCHEMES);

/**
 * Stages the batch in temporary tables, finds each site's municipality, and drops suppressed
 * units (GDPR objections always win), with their sites.
 */
export async function stageDk(tx: TransactionSql, batch: DkBatch) {
	await tx.unsafe(`CREATE TEMP TABLE dk_people (${PEOPLE_COLUMNS}) ON COMMIT DROP`);
	await tx.unsafe(
		`CREATE TEMP TABLE dk_sites (${SITE_COLUMNS}, place_id integer,
			location geography(Point, 4326)) ON COMMIT DROP`,
	);
	await tx.unsafe(`CREATE TEMP TABLE dk_activities (${ACTIVITY_COLUMNS}) ON COMMIT DROP`);
	await insertJson(tx, "dk_people", PEOPLE_COLUMNS, batch.people);
	await insertJson(
		tx,
		"dk_sites (source, source_key, address_line, postcode, city, longitude, latitude, place_code, placed_by)",
		SITE_COLUMNS,
		batch.sites,
	);
	await insertJson(tx, "dk_activities", ACTIVITY_COLUMNS, batch.activities);
	await tx`ALTER TABLE dk_people ADD PRIMARY KEY (id_scheme, national_id)`;
	await tx`ALTER TABLE dk_sites ADD PRIMARY KEY (source, source_key)`;
	await tx`ALTER TABLE dk_activities ADD PRIMARY KEY (source, source_key)`;
	await tx`
		UPDATE dk_sites s SET place_id = p.id,
			location = ST_SetSRID(ST_MakePoint(s.longitude, s.latitude), 4326)::geography
		FROM directory.places p
		WHERE p.country = 'DK' AND p.kind = 'commune' AND p.code = s.place_code AND p.removed_at IS NULL
	`;
	// A municipality of the locator the places no longer hold: left out, its page with it, rather
	// than kept without a place.
	const homeless = await tx<{ source_key: string }[]>`
		DELETE FROM dk_sites WHERE place_id IS NULL RETURNING source_key
	`;
	if (homeless.length > 0) {
		const keys = homeless.map((row) => row.source_key);
		await tx`DELETE FROM dk_activities WHERE site_key = ANY (${keys}::text[])`;
		await tx`
			DELETE FROM dk_people r
			WHERE NOT EXISTS (
				SELECT 1 FROM dk_activities a WHERE a.id_scheme = r.id_scheme AND a.national_id = r.national_id
			)
		`;
	}
	await tx`ANALYZE dk_people, dk_sites, dk_activities`;

	const suppressed = await tx`
		DELETE FROM dk_people r
		USING directory.suppressions s
		WHERE s.country = 'DK' AND s.id_scheme = r.id_scheme AND s.national_id = r.national_id
	`;
	await tx`
		DELETE FROM dk_activities a
		WHERE NOT EXISTS (
			SELECT 1 FROM dk_people p WHERE p.id_scheme = a.id_scheme AND p.national_id = a.national_id
		)
	`;
	await tx`
		DELETE FROM dk_sites s
		WHERE NOT EXISTS (
			SELECT 1 FROM dk_activities a WHERE a.source = s.source AND a.site_key = s.source_key
		)
	`;
	const [staged] = await tx<{ people: number; sites: number; placed: number; located: number }[]>`
		SELECT (SELECT count(*) FROM dk_people)::integer AS people,
			count(*)::integer AS sites,
			count(s.place_id)::integer AS placed,
			count(s.location)::integer AS located
		FROM dk_sites s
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
 * Upserts the staged sites, at their postcode's point at city precision (no map pin: the list
 * gives an address, never a point), with the postal district as the address's town.
 */
export async function mergeDkSites(tx: TransactionSql) {
	const rows = await tx<Returned>`
		WITH src AS (
			SELECT s.*,
				md5(concat_ws('|', s.address_line, s.postcode, s.city, s.place_id,
					ST_AsText(s.location::geometry))) AS address_hash
			FROM dk_sites s
		)
		INSERT INTO directory.sites AS s (
			source, source_key, kind, name, address_line, postcode, commune_label, country_code,
			place_id, location, geo_precision, geo_source, address_hash, phone, source_hash,
			source_seen_at
		)
		SELECT source, source_key, 'office', NULL, address_line, postcode, city, 'DK',
			place_id, location, 'city', 'postcode', address_hash, NULL,
			md5(concat_ws('|', address_line, postcode, city, place_id, placed_by, address_hash)),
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
 * Upserts the staged units (`country = 'DK'`): the name in `last_name` (and as the source name),
 * no first name. A page's slug is set once, at creation.
 */
export async function mergeDkPractitioners(tx: TransactionSql) {
	const rows = await tx<Returned>`
		INSERT INTO directory.practitioners AS p (
			country, id_scheme, national_id, first_name, last_name, first_name_source,
			last_name_source, profession_code, primary_specialty_code, listing_slug, slug,
			source_hash, source_seen_at, missing_runs, status
		)
		SELECT 'DK', r.id_scheme, r.national_id, '', r.name, '', r.name, r.profession_code, NULL,
			r.listing_slug, r.slug,
			md5(concat_ws('|', r.name, r.profession_code, r.listing_slug)),
			now(), 0, 'active'
		FROM dk_people r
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

/** Upserts the activities (one per unit) and removes those the list no longer gives. */
export async function mergeDkActivities(tx: TransactionSql) {
	await tx`
		CREATE TEMP TABLE run_dk_activities ON COMMIT DROP AS
		SELECT a.source, a.source_key, p.id AS practitioner_id, s.id AS site_id
		FROM dk_activities a
		JOIN directory.practitioners p ON p.country = 'DK' AND p.id_scheme = a.id_scheme
			AND p.national_id = a.national_id
		LEFT JOIN directory.sites s ON s.source = a.source AND s.source_key = a.site_key
	`;
	await tx`ALTER TABLE run_dk_activities ADD PRIMARY KEY (source, source_key)`;
	await tx`ANALYZE run_dk_activities`;
	const rows = await tx<Returned>`
		INSERT INTO directory.activities AS act (
			practitioner_id, site_id, source, source_key, skill_type_code, skill_code, practice_kind,
			source_hash, source_seen_at
		)
		SELECT r.practitioner_id, r.site_id, r.source, r.source_key, NULL, NULL, 'office',
			md5(concat_ws('|', r.practitioner_id, r.site_id)), now()
		FROM run_dk_activities r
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
		WHERE p.id = act.practitioner_id AND p.country = 'DK' AND p.id_scheme = ANY (${SCHEMES}::text[])
			AND act.source = ${DK_SITE_SOURCE} AND act.removed_at IS NULL
			AND EXISTS (
				SELECT 1 FROM dk_people r WHERE r.id_scheme = p.id_scheme AND r.national_id = p.national_id
			)
			AND NOT EXISTS (
				SELECT 1 FROM run_dk_activities r WHERE r.source = act.source AND r.source_key = act.source_key
			)
		RETURNING act.id
	`;
	return { ...split(rows), removed: removed.length };
}

/**
 * How many runs in a row a unit must be missing from the list before its page is removed: two,
 * as in the other markets (a licence passed to a new pharmacist between two editions keeps its
 * page).
 */
export const DK_MISSING_RUNS = 2;

/**
 * Absences: a unit missing from the list is counted missing, and removed after `DK_MISSING_RUNS`
 * runs in a row (an owner-claimed page is kept and counted for review).
 */
export async function markDkMissing(tx: TransactionSql) {
	await tx`
		UPDATE directory.practitioners p SET missing_runs = 0, updated_at = now()
		WHERE p.country = 'DK' AND p.missing_runs > 0
			AND EXISTS (
				SELECT 1 FROM dk_people r WHERE r.id_scheme = p.id_scheme AND r.national_id = p.national_id
			)
	`;
	const missing = await tx`
		UPDATE directory.practitioners p SET missing_runs = p.missing_runs + 1, updated_at = now()
		WHERE p.country = 'DK' AND p.id_scheme = ${DK_SCHEME} AND p.status = 'active'
			AND NOT EXISTS (
				SELECT 1 FROM dk_people r WHERE r.id_scheme = p.id_scheme AND r.national_id = p.national_id
			)
	`;
	const removed = await tx`
		UPDATE directory.practitioners SET status = 'removed', removed_at = now(), indexable = false,
			updated_at = now()
		WHERE country = 'DK' AND id_scheme = ${DK_SCHEME} AND status = 'active'
			AND missing_runs >= ${DK_MISSING_RUNS} AND claim_status = 'unclaimed'
	`;
	const [review] = await tx<{ count: number }[]>`
		SELECT count(*)::integer AS count FROM directory.practitioners
		WHERE country = 'DK' AND status = 'active' AND missing_runs >= 1 AND claim_status <> 'unclaimed'
	`;
	return {
		missing: missing.count,
		removed: removed.count,
		claimedNeedingReview: review?.count ?? 0,
	};
}
