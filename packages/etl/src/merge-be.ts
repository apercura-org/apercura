/**
 * Merge of the parsed Belgian lists into the shared directory schema (`country = 'BE'`), in the
 * import's one transaction.
 *
 * A place of care is a row of `directory.practitioners` (the page's subject) under its scheme
 * (`BE-VAZG` for a Flemish site, `BE-AVIQ` for a Walloon care home, `BE-RIZIV` for a community
 * health centre of INAMI's list), its name in `last_name` and no first name; its address is its
 * one site, linked by an activity. A site is placed in its municipality (`placeBeFacility`) and
 * located at the point its list gives (address precision: a map pin), else at its municipality's
 * centre (city precision: no pin), as every centre of INAMI's list, which gives no point. A site
 * placed in no municipality is left out. A centre of INAMI's list that a regional list already
 * gives (`matchCentres`) is no page of its own: the place's page takes an activity of INAMI's list
 * at its site, which credits the list. The rows are built here, in memory (about 2,100 places),
 * then upserted set-based, guarded by row hashes, so a second run over the same files changes
 * nothing.
 */
import { BE_ID_SCHEMES, type BeIdScheme, beFacilitySlug } from "@apercura/core";
import { beListingSlugFor } from "@apercura/core/taxonomy";
import type { TransactionSql } from "./lib/db";
import { analyzeTables, REMOVAL_TABLES } from "./merge";
import { type BeKnownPlace, matchCentres } from "./sources/be/match";
import { type BePlacementIndex, placeBeFacility } from "./sources/be/places";
import {
	BE_SOURCES,
	BE_SOURCES_WITHOUT_POINTS,
	type BeFacility,
	type BeSourceId,
	type ParseResult,
} from "./sources/be/types";

export type BePerson = {
	id_scheme: BeIdScheme;
	national_id: string;
	name: string;
	profession_code: string;
	listing_slug: string | null;
	slug: string;
};

export type BeSite = {
	source: string;
	source_key: string;
	address_line: string;
	postcode: string;
	longitude: number | null;
	latitude: number | null;
	phone: string | null;
	/** The municipality's NIS code. */
	place_code: string;
	placed_by: string;
};

export type BeActivity = {
	source: string;
	source_key: string;
	id_scheme: BeIdScheme;
	national_id: string;
	/** The site's source: the activity's own, or a regional list's for a matched centre. */
	site_source: string;
	site_key: string;
};

/** A place an earlier edition listed on its own and its list now merges into another. */
export type BeMerge = {
	id_scheme: BeIdScheme;
	national_id: string;
	/** The place it is now part of: in the same scheme, or a regional list's for a matched centre. */
	into_id_scheme: BeIdScheme;
	into_national_id: string;
};

export type BeBatch = {
	people: BePerson[];
	sites: BeSite[];
	activities: BeActivity[];
	merged: BeMerge[];
	/** How the sites were placed and located, and what was left out. */
	placement: {
		/** By the NIS code the list gives. */
		byCode: number;
		/** By their postcode (its only municipality, or the nearest of its municipalities). */
		byPostcode: number;
		/** By the town their list writes, among their postcode's municipalities. */
		byTown: number;
		/** By the locality nearest to their point (their postcode unknown). */
		byPoint: number;
		/** At the point their list gives. */
		atPoint: number;
		/** At their municipality's centre (their list gives points, but none for them). */
		centre: number;
		/** At their municipality's centre: their list gives no point at all (INAMI's). */
		withoutPoint: number;
		/** Sites no municipality could be told for: left out. */
		unplaced: number;
	};
	/** Per source: sites read, with a point, placed. */
	bySource: Record<string, { rows: number; withPoint: number; placed: number }>;
	/** INAMI's centres matched against the regional lists' places (`matchCentres`). */
	matching: {
		/** Centres read and placed. */
		centres: number;
		/** With a page of their own. */
		own: number;
		/** A regional list's place, whose page credits INAMI's list. */
		matched: number;
		/** Matching several places, or a place other centres match: left out. */
		ambiguous: number;
	};
};

/**
 * Groups the parsed rows into places of care, sites and activities, placed and located. INAMI's
 * centres come last, matched against the places the run's other lists give and `known`, those of
 * the lists the run leaves out (kept from earlier runs).
 */
export function buildBeBatch(
	results: readonly ParseResult[],
	index: BePlacementIndex,
	known: readonly BeKnownPlace[] = [],
): BeBatch {
	const batch: BeBatch = {
		people: [],
		sites: [],
		activities: [],
		merged: [],
		placement: {
			byCode: 0,
			byPostcode: 0,
			byTown: 0,
			byPoint: 0,
			atPoint: 0,
			centre: 0,
			withoutPoint: 0,
			unplaced: 0,
		},
		bySource: {},
		matching: { centres: 0, own: 0, matched: 0, ambiguous: 0 },
	};
	const places: BeKnownPlace[] = [...known];
	const ordered = [...results].sort(
		(a, b) => Number(a.source === "inami") - Number(b.source === "inami"),
	);
	for (const result of ordered) {
		const { siteSource, scheme } = BE_SOURCES[result.source];
		for (const merge of result.mergedInto) {
			batch.merged.push({
				id_scheme: scheme,
				national_id: merge.nationalId,
				into_id_scheme: scheme,
				into_national_id: merge.into,
			});
		}
		const counts = { rows: result.rows.length, withPoint: 0, placed: 0 };
		batch.bySource[result.source] = counts;
		const placed: { row: BeFacility; code: string; placedBy: string }[] = [];
		for (const row of result.rows) {
			if (row.longitude !== null) counts.withPoint++;
			const placement = placeBeFacility(row, index);
			if (!placement) {
				batch.placement.unplaced++;
				continue;
			}
			counts.placed++;
			if (placement.placedBy === "code") batch.placement.byCode++;
			else if (placement.placedBy === "postcode") batch.placement.byPostcode++;
			else if (placement.placedBy === "town") batch.placement.byTown++;
			else batch.placement.byPoint++;
			if (row.longitude !== null) batch.placement.atPoint++;
			else if (BE_SOURCES_WITHOUT_POINTS.has(result.source)) batch.placement.withoutPoint++;
			else batch.placement.centre++;
			placed.push({ row, code: placement.code, placedBy: placement.placedBy });
		}
		let own = placed;
		if (result.source === "inami") {
			const matching = matchCentres(
				placed.map((entry) => entry.row),
				places,
			);
			batch.matching = {
				centres: placed.length,
				own: matching.own.length,
				matched: matching.matched.length,
				ambiguous: matching.ambiguous.length,
			};
			const kept = new Set(matching.own);
			own = placed.filter((entry) => kept.has(entry.row));
			for (const { centre, place } of matching.matched) {
				batch.activities.push({
					source: siteSource,
					source_key: `${centre.nationalId}@${place.idScheme}:${place.nationalId}`,
					id_scheme: place.idScheme,
					national_id: place.nationalId,
					site_source: place.siteSource,
					site_key: place.siteKey,
				});
				// A page an earlier run gave the centre now redirects to the place's.
				batch.merged.push({
					id_scheme: scheme,
					national_id: centre.nationalId,
					into_id_scheme: place.idScheme,
					into_national_id: place.nationalId,
				});
			}
		}
		for (const { row, code, placedBy } of own) {
			places.push({
				idScheme: row.idScheme,
				nationalId: row.nationalId,
				name: row.name,
				street: row.street,
				postcode: row.postcode,
				siteSource,
				siteKey: row.nationalId,
			});
			batch.people.push({
				id_scheme: row.idScheme,
				national_id: row.nationalId,
				name: row.name,
				profession_code: row.professionCode,
				listing_slug: beListingSlugFor(row.professionCode, null),
				slug: beFacilitySlug(row.name, row.idScheme, row.nationalId),
			});
			batch.sites.push({
				source: siteSource,
				source_key: row.nationalId,
				address_line: row.street,
				postcode: row.postcode,
				longitude: row.longitude,
				latitude: row.latitude,
				phone: row.phone,
				place_code: code,
				placed_by: placedBy,
			});
			batch.activities.push({
				source: siteSource,
				source_key: `${row.nationalId}@${row.nationalId}`,
				id_scheme: row.idScheme,
				national_id: row.nationalId,
				site_source: siteSource,
				site_key: row.nationalId,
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
const SITE_COLUMNS = `source text, source_key text, address_line text, postcode text,
	longitude double precision, latitude double precision, phone text, place_code text,
	placed_by text`;
const ACTIVITY_COLUMNS =
	"source text, source_key text, id_scheme text, national_id text, site_source text, site_key text";
const MERGE_COLUMNS =
	"id_scheme text, national_id text, into_id_scheme text, into_national_id text";

const SCHEMES = Object.keys(BE_ID_SCHEMES);

/** Stages the batch in temporary tables and drops suppressed places (GDPR objections always win). */
export async function stageBe(tx: TransactionSql, batch: BeBatch) {
	await tx.unsafe(`CREATE TEMP TABLE be_people (${PEOPLE_COLUMNS}) ON COMMIT DROP`);
	await tx.unsafe(
		`CREATE TEMP TABLE be_sites (${SITE_COLUMNS}, place_id integer, city text,
			location geography(Point, 4326)) ON COMMIT DROP`,
	);
	await tx.unsafe(`CREATE TEMP TABLE be_activities (${ACTIVITY_COLUMNS}) ON COMMIT DROP`);
	await tx.unsafe(`CREATE TEMP TABLE be_merged (${MERGE_COLUMNS}) ON COMMIT DROP`);
	await insertJson(tx, "be_people", PEOPLE_COLUMNS, batch.people);
	await insertJson(
		tx,
		"be_sites (source, source_key, address_line, postcode, longitude, latitude, phone, place_code, placed_by)",
		SITE_COLUMNS,
		batch.sites,
	);
	await insertJson(tx, "be_activities", ACTIVITY_COLUMNS, batch.activities);
	await insertJson(tx, "be_merged", MERGE_COLUMNS, batch.merged);
	await tx`ALTER TABLE be_people ADD PRIMARY KEY (id_scheme, national_id)`;
	await tx`ALTER TABLE be_sites ADD PRIMARY KEY (source, source_key)`;
	await tx`ALTER TABLE be_activities ADD PRIMARY KEY (source, source_key)`;
	await tx`ALTER TABLE be_merged ADD PRIMARY KEY (id_scheme, national_id)`;
	// The municipality the site is placed in, and its name as the address's town.
	await tx`
		UPDATE be_sites s SET place_id = p.id, city = p.name
		FROM directory.places p
		WHERE p.country = 'BE' AND p.kind = 'commune' AND p.code = s.place_code AND p.removed_at IS NULL
	`;
	// A municipality of the locator the places no longer hold (places imported since): left out,
	// its page with it, rather than kept without a place.
	const homeless = await tx<{ source: string; source_key: string }[]>`
		DELETE FROM be_sites WHERE place_id IS NULL RETURNING source, source_key
	`;
	if (homeless.length > 0) {
		const keys = homeless.map((row) => `${row.source}|${row.source_key}`);
		await tx`DELETE FROM be_activities WHERE site_source || '|' || site_key = ANY (${keys}::text[])`;
		await tx`
			DELETE FROM be_people r
			WHERE NOT EXISTS (
				SELECT 1 FROM be_activities a WHERE a.id_scheme = r.id_scheme AND a.national_id = r.national_id
			)
		`;
	}
	await tx`
		UPDATE be_sites SET location = ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography
		WHERE longitude IS NOT NULL AND latitude IS NOT NULL
	`;
	await tx`ANALYZE be_people, be_sites, be_activities`;

	const suppressed = await tx`
		DELETE FROM be_people r
		USING directory.suppressions s
		WHERE s.country = 'BE' AND s.id_scheme = r.id_scheme AND s.national_id = r.national_id
	`;
	await tx`
		DELETE FROM be_activities a
		WHERE NOT EXISTS (
			SELECT 1 FROM be_people p WHERE p.id_scheme = a.id_scheme AND p.national_id = a.national_id
		)
	`;
	await tx`
		DELETE FROM be_sites s
		WHERE NOT EXISTS (
			SELECT 1 FROM be_activities a WHERE a.site_source = s.source AND a.site_key = s.source_key
		)
	`;
	// A merge into a place this run does not list (left out, or suppressed) is no merge: the page
	// is then counted missing, as any other.
	await tx`
		DELETE FROM be_merged m
		WHERE NOT EXISTS (
			SELECT 1 FROM be_people p
			WHERE p.id_scheme = m.into_id_scheme AND p.national_id = m.into_national_id
		)
	`;
	const [staged] = await tx<
		{ people: number; sites: number; placed: number; located: number; atPoint: number }[]
	>`
		SELECT (SELECT count(*) FROM be_people)::integer AS people,
			count(*)::integer AS sites,
			count(s.place_id)::integer AS placed,
			count(*) FILTER (WHERE s.location IS NOT NULL OR p.centroid IS NOT NULL)::integer AS located,
			count(*) FILTER (WHERE s.location IS NOT NULL)::integer AS "atPoint"
		FROM be_sites s
		LEFT JOIN directory.places p ON p.id = s.place_id
	`;
	return {
		people: staged?.people ?? 0,
		sites: staged?.sites ?? 0,
		placed: staged?.placed ?? 0,
		located: staged?.located ?? 0,
		atPoint: staged?.atPoint ?? 0,
		placement: batch.placement,
		/** Sites whose municipality the places no longer hold: left out. */
		homeless: homeless.length,
		/** Places merged into another this run lists. */
		merged: batch.merged.length,
		suppressed: suppressed.count,
	};
}

type Returned = { id: number; inserted: boolean }[];

const split = (rows: Returned) => ({
	inserted: rows.filter((row) => row.inserted).length,
	updated: rows.filter((row) => !row.inserted).length,
});

/**
 * Upserts the staged sites: at the point their list gives (address precision), else at their
 * municipality's centre (city precision, no map pin). The town of the address is the
 * municipality's name.
 */
export async function mergeBeSites(tx: TransactionSql) {
	const rows = await tx<Returned>`
		WITH src AS (
			SELECT s.*, CASE WHEN p.kind = 'commune' THEN p.centroid END AS centroid,
				md5(concat_ws('|', s.address_line, s.postcode, s.city, s.place_id,
					ST_AsText(s.location::geometry))) AS address_hash
			FROM be_sites s
			LEFT JOIN directory.places p ON p.id = s.place_id
		)
		INSERT INTO directory.sites AS s (
			source, source_key, kind, name, address_line, postcode, commune_label, country_code,
			place_id, location, geo_precision, geo_source, address_hash, phone, source_hash,
			source_seen_at
		)
		SELECT source, source_key, 'office', NULL, address_line, postcode, city, 'BE',
			place_id, coalesce(location, centroid),
			CASE WHEN location IS NOT NULL THEN 'address' WHEN centroid IS NOT NULL THEN 'city' END,
			CASE WHEN location IS NOT NULL THEN 'source' WHEN centroid IS NOT NULL THEN 'centroid' END,
			address_hash, phone,
			md5(concat_ws('|', address_line, postcode, city, place_id, phone, address_hash,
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
 * Upserts the staged places of care (`country = 'BE'`): the name in `last_name` (and as the source
 * name), no first name. A page's slug is set once, at creation.
 */
export async function mergeBePractitioners(tx: TransactionSql) {
	const rows = await tx<Returned>`
		INSERT INTO directory.practitioners AS p (
			country, id_scheme, national_id, first_name, last_name, first_name_source,
			last_name_source, profession_code, primary_specialty_code, listing_slug, slug,
			source_hash, source_seen_at, missing_runs, status
		)
		SELECT 'BE', r.id_scheme, r.national_id, '', r.name, '', r.name, r.profession_code, NULL,
			r.listing_slug, r.slug,
			md5(concat_ws('|', r.name, r.profession_code, r.listing_slug)),
			now(), 0, 'active'
		FROM be_people r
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
			merged_into_id = NULL,
			status = CASE WHEN p.status = 'removed' THEN 'active' ELSE p.status END,
			updated_at = now()
		WHERE p.source_hash IS DISTINCT FROM excluded.source_hash
			OR p.missing_runs > 0
			OR p.status = 'removed'
			OR p.merged_into_id IS NOT NULL
		RETURNING p.id, (xmax = 0) AS inserted
	`;
	return split(rows);
}

/**
 * Merged places (a Walloon home's site at the home's own address): an earlier edition's page of
 * one is removed at once, without waiting for `BE_MISSING_RUNS` (the list says where it went, it
 * is not missing), and points at the page it was merged into, which its URL now redirects to
 * (migration 0048). A removed page keeps its pointer up to date; an owner-claimed one is kept, and
 * counted for review as a missing one would be.
 */
export async function markBeMerged(tx: TransactionSql) {
	const rows = await tx<{ id: number; removed: boolean }[]>`
		UPDATE directory.practitioners p SET
			status = 'removed',
			removed_at = coalesce(p.removed_at, now()),
			indexable = false,
			merged_into_id = t.id,
			updated_at = now()
		FROM be_merged m
		JOIN directory.practitioners t ON t.country = 'BE' AND t.id_scheme = m.into_id_scheme
			AND t.national_id = m.into_national_id AND t.status = 'active'
		WHERE p.country = 'BE' AND p.id_scheme = m.id_scheme AND p.national_id = m.national_id
			AND p.status IN ('active', 'removed') AND p.claim_status = 'unclaimed'
			AND (p.status = 'active' OR p.merged_into_id IS DISTINCT FROM t.id)
		RETURNING p.id, (p.removed_at = now()) AS removed
	`;
	return { removed: rows.filter((row) => row.removed).length, pointed: rows.length };
}

/**
 * Upserts the activities (one per place of care) and removes those the lists read no longer give;
 * a list left out of the run keeps its activities.
 */
export async function mergeBeActivities(tx: TransactionSql, sources: readonly BeSourceId[]) {
	const siteSources = sources.map((source) => BE_SOURCES[source].siteSource);
	await tx`
		CREATE TEMP TABLE run_be_activities ON COMMIT DROP AS
		SELECT a.source, a.source_key, p.id AS practitioner_id, s.id AS site_id
		FROM be_activities a
		JOIN directory.practitioners p ON p.country = 'BE' AND p.id_scheme = a.id_scheme
			AND p.national_id = a.national_id
		LEFT JOIN directory.sites s ON s.source = a.site_source AND s.source_key = a.site_key
	`;
	await tx`ALTER TABLE run_be_activities ADD PRIMARY KEY (source, source_key)`;
	await tx`ANALYZE run_be_activities`;
	const rows = await tx<Returned>`
		INSERT INTO directory.activities AS act (
			practitioner_id, site_id, source, source_key, skill_type_code, skill_code, practice_kind,
			source_hash, source_seen_at
		)
		SELECT r.practitioner_id, r.site_id, r.source, r.source_key, NULL, NULL, 'office',
			md5(concat_ws('|', r.practitioner_id, r.site_id)), now()
		FROM run_be_activities r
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
		WHERE p.id = act.practitioner_id AND p.country = 'BE' AND p.id_scheme = ANY (${SCHEMES}::text[])
			AND act.source = ANY (${siteSources}::text[]) AND act.removed_at IS NULL
			AND (
				EXISTS (
					SELECT 1 FROM be_people r WHERE r.id_scheme = p.id_scheme AND r.national_id = p.national_id
				)
				-- INAMI's credit on a regional list's place, whose centre no longer matches it.
				OR (act.source = 'be-inami-mm' AND p.id_scheme <> 'BE-RIZIV')
			)
			AND NOT EXISTS (
				SELECT 1 FROM run_be_activities r WHERE r.source = act.source AND r.source_key = act.source_key
			)
		RETURNING act.id
	`;
	return { ...split(rows), removed: removed.length };
}

/**
 * How many runs in a row a place of a list read in the run must be missing from it before its page
 * is removed: two monthly editions, as in the other markets.
 */
export const BE_MISSING_RUNS: Readonly<Record<BeSourceId, number>> = {
	vlaanderen: 2,
	wallonie: 2,
	inami: 2,
};

/**
 * Absences: a place of a list read in this run and missing from it is counted missing, and removed
 * after `BE_MISSING_RUNS` runs in a row (an owner-claimed page is kept and counted for review). A
 * list's places are told by their scheme, so a list left out of the run never counts another's
 * missing.
 */
export async function markBeMissing(tx: TransactionSql, sources: readonly BeSourceId[]) {
	await tx`
		UPDATE directory.practitioners p SET missing_runs = 0, updated_at = now()
		WHERE p.country = 'BE' AND p.missing_runs > 0
			AND EXISTS (
				SELECT 1 FROM be_people r WHERE r.id_scheme = p.id_scheme AND r.national_id = p.national_id
			)
	`;
	let missing = 0;
	let removed = 0;
	for (const source of sources) {
		const scheme = BE_SOURCES[source].scheme;
		const counted = await tx`
			UPDATE directory.practitioners p SET missing_runs = p.missing_runs + 1, updated_at = now()
			WHERE p.country = 'BE' AND p.id_scheme = ${scheme} AND p.status = 'active'
				AND NOT EXISTS (
					SELECT 1 FROM be_people r WHERE r.id_scheme = p.id_scheme AND r.national_id = p.national_id
				)
		`;
		missing += counted.count;
		const result = await tx`
			UPDATE directory.practitioners SET status = 'removed', removed_at = now(), indexable = false,
				updated_at = now()
			WHERE country = 'BE' AND id_scheme = ${scheme}
				AND status = 'active' AND missing_runs >= ${BE_MISSING_RUNS[source]}
				AND claim_status = 'unclaimed'
		`;
		removed += result.count;
	}
	const [review] = await tx<{ count: number }[]>`
		SELECT count(*)::integer AS count FROM directory.practitioners
		WHERE country = 'BE' AND status = 'active' AND missing_runs >= 1 AND claim_status <> 'unclaimed'
	`;
	return { missing, removed, claimedNeedingReview: review?.count ?? 0 };
}
