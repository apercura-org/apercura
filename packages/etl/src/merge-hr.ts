/**
 * Merge of the insurer's parsed lists into the shared directory schema (`country = 'HR'`), in
 * the import's one transaction.
 *
 * The rows of the lists are first grouped here, in memory (about 4,700 doctors): one person per
 * insurer's doctor code, one site per practice (the institution at its address), one activity per
 * doctor, practice and list, carrying the list's activity (`skill_code`, and `sector_code`, which
 * the page's read model carries). The SQL then upserts them set-based, guarded by row hashes, so
 * a second run over the same files changes nothing.
 */
import { createHash } from "node:crypto";
import { HR_ID_SCHEME, hrPractitionerSlug } from "@apercura/core";
import { HR_ACTIVITIES, hrListingSlugFor } from "@apercura/core/taxonomy";
import type { TransactionSql } from "./lib/db";
import type { HrLocatorIndex, HrPlacedBy } from "./sources/hr/locate";
import { foldLabel, personName } from "./sources/hr/names";
import { HR_LIST_SOURCE, HR_SITE_SOURCE, type HrParseResult, type HrRow } from "./sources/hr/types";

export type HrPerson = {
	national_id: string;
	first_name: string;
	last_name: string;
	first_name_source: string;
	last_name_source: string;
	profession_code: string;
	primary_specialty_code: string | null;
	listing_slug: string | null;
	slug: string;
};

export type HrSite = {
	source_key: string;
	name: string;
	kind: "office" | "health_center";
	address_line: string | null;
	postcode: string | null;
	/** The settlement (`Veliki Zdenci`): the address's town line, never the municipality. */
	settlement: string | null;
	commune: string | null;
	longitude: number | null;
	latitude: number | null;
	placed_by: HrPlacedBy | null;
};

export type HrActivityRow = {
	source: string;
	source_key: string;
	national_id: string;
	site_key: string;
	activity_code: string;
	practice_kind: HrSite["kind"];
};

export type HrBatch = {
	people: HrPerson[];
	sites: HrSite[];
	activities: HrActivityRow[];
	/** Practices the locator could not place, by regional office. */
	unplaced: Record<string, number>;
	/** How the practices were placed. */
	placedBy: Record<string, number>;
};

/**
 * The kind of a practice, from its institution's name: a health centre (dom zdravlja, written
 * `DZ`, `O.DZ`, `Dom zdravlja …`), else a practice of its own (a private practice, `P.O.`, a
 * company or an institution).
 */
export function hrPracticeKind(institutionName: string): HrSite["kind"] {
	const name = foldLabel(institutionName);
	return /^o dz\b|^dz\b|\bdom zdravlja\b|\bdz\b/.test(name) ? "health_center" : "office";
}

/** The key of a practice: its institution and a short hash of its address, as the list gives it. */
export function hrSiteKey(
	row: Pick<HrRow, "institutionCode" | "street" | "number" | "settlement" | "municipality">,
): string {
	const hash = createHash("sha256")
		.update(
			[row.street, row.number, row.settlement, row.municipality]
				.map((part) => foldLabel(part ?? ""))
				.join("|"),
		)
		.digest("hex")
		.slice(0, 8);
	return `${row.institutionCode}-${hash}`;
}

/** The order rows are read in: the lists' order, then their lines. */
const LIST_ORDER = Object.keys(HR_LIST_SOURCE);

/**
 * Groups the parsed rows of the lists into people, sites and activities. A doctor's names come
 * from their first row; their kind from the list of that row (a code is in one list only). Each
 * practice is located once (`HrLocatorIndex`), its street written with the places' proper names.
 */
export function buildHrBatch(results: readonly HrParseResult[], locator: HrLocatorIndex): HrBatch {
	const rows = results
		.flatMap((result) => result.rows)
		.sort(
			(a, b) => LIST_ORDER.indexOf(a.source) - LIST_ORDER.indexOf(b.source) || a.lineNo - b.lineNo,
		);
	const byPerson = new Map<string, HrRow[]>();
	for (const row of rows) {
		const list = byPerson.get(row.nationalId) ?? [];
		list.push(row);
		byPerson.set(row.nationalId, list);
	}

	const people: HrPerson[] = [];
	const sites = new Map<string, HrSite>();
	const activities = new Map<string, HrActivityRow>();
	const unplaced: Record<string, number> = {};
	const placedBy: Record<string, number> = {};
	for (const [id, own] of byPerson) {
		const first = own[0];
		if (!first) continue;
		const profession = HR_ACTIVITIES[first.source];
		const firstName = personName(first.firstNameSource);
		const lastName = personName(first.lastNameSource);
		people.push({
			national_id: id,
			first_name: firstName,
			last_name: lastName,
			// The source's own fields, in its capitals.
			first_name_source: first.firstNameSource.toLocaleUpperCase("hr"),
			last_name_source: first.lastNameSource.toLocaleUpperCase("hr"),
			profession_code: profession,
			primary_specialty_code: first.source,
			listing_slug: hrListingSlugFor(profession),
			slug: hrPractitionerSlug(firstName, lastName, id),
		});
		for (const row of own) {
			const siteKey = hrSiteKey(row);
			let site = sites.get(siteKey);
			if (!site) {
				const location = locator.locate(row);
				if (location) placedBy[location.by] = (placedBy[location.by] ?? 0) + 1;
				else unplaced[row.office || "unknown"] = (unplaced[row.office || "unknown"] ?? 0) + 1;
				site = {
					source_key: siteKey,
					name: locator.caseText(row.institutionName) ?? row.institutionName,
					kind: hrPracticeKind(row.institutionName),
					address_line: locator.streetLine(row.street, row.number),
					postcode: location?.postcode ?? null,
					settlement:
						location?.settlement ??
						locator.caseText(row.settlement) ??
						locator.caseText(row.municipality),
					commune: location?.commune ?? null,
					longitude: location?.longitude ?? null,
					latitude: location?.latitude ?? null,
					placed_by: location?.by ?? null,
				};
				sites.set(siteKey, site);
			}
			const activityKey = `${id}@${siteKey}:${row.source}`;
			if (!activities.has(activityKey)) {
				activities.set(activityKey, {
					source: HR_LIST_SOURCE[row.source],
					source_key: activityKey,
					national_id: id,
					site_key: siteKey,
					activity_code: row.source,
					practice_kind: site.kind,
				});
			}
		}
	}
	return {
		people,
		sites: [...sites.values()],
		activities: [...activities.values()],
		unplaced,
		placedBy,
	};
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

const PEOPLE_COLUMNS = `national_id text, first_name text, last_name text, first_name_source text,
	last_name_source text, profession_code text, primary_specialty_code text, listing_slug text,
	slug text`;
const SITE_COLUMNS = `source_key text, name text, kind text, address_line text, postcode text,
	settlement text, commune text, longitude double precision, latitude double precision,
	placed_by text`;
const ACTIVITY_COLUMNS = `source text, source_key text, national_id text, site_key text,
	activity_code text, practice_kind text`;

/**
 * Stages the batch in temporary tables, drops suppressed doctors (GDPR objections always win)
 * and resolves each practice's town or municipality by its GeoNames code.
 */
export async function stageHr(tx: TransactionSql, batch: HrBatch) {
	await tx.unsafe(`CREATE TEMP TABLE hr_people (${PEOPLE_COLUMNS}) ON COMMIT DROP`);
	await tx.unsafe(
		`CREATE TEMP TABLE hr_sites (${SITE_COLUMNS}, location geography(Point, 4326), place_id integer) ON COMMIT DROP`,
	);
	await tx.unsafe(`CREATE TEMP TABLE hr_activities (${ACTIVITY_COLUMNS}) ON COMMIT DROP`);
	await insertJson(tx, "hr_people", PEOPLE_COLUMNS, batch.people);
	await insertJson(
		tx,
		"hr_sites (source_key, name, kind, address_line, postcode, settlement, commune, longitude, latitude, placed_by)",
		SITE_COLUMNS,
		batch.sites,
	);
	await insertJson(tx, "hr_activities", ACTIVITY_COLUMNS, batch.activities);
	await tx`ALTER TABLE hr_people ADD PRIMARY KEY (national_id)`;
	await tx`ALTER TABLE hr_sites ADD PRIMARY KEY (source_key)`;
	await tx`ALTER TABLE hr_activities ADD PRIMARY KEY (source, source_key)`;
	await tx`ANALYZE hr_people, hr_sites, hr_activities`;

	const suppressed = await tx`
		DELETE FROM hr_people r
		USING directory.suppressions s
		WHERE s.country = 'HR' AND s.id_scheme = ${HR_ID_SCHEME} AND s.national_id = r.national_id
	`;
	await tx`
		DELETE FROM hr_activities a
		WHERE NOT EXISTS (SELECT 1 FROM hr_people p WHERE p.national_id = a.national_id)
	`;
	await tx`
		DELETE FROM hr_sites s
		WHERE NOT EXISTS (SELECT 1 FROM hr_activities a WHERE a.site_key = s.source_key)
	`;
	await tx`
		UPDATE hr_sites SET location = ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography
		WHERE longitude IS NOT NULL AND latitude IS NOT NULL
	`;
	await tx`
		UPDATE hr_sites s SET place_id = p.id
		FROM directory.places p
		WHERE p.country = 'HR' AND p.kind = 'commune' AND p.code = s.commune
			AND p.removed_at IS NULL
	`;
	await tx`ANALYZE hr_sites`;
	const [counts] = await tx<{ people: number; sites: number; located: number; placed: number }[]>`
		SELECT (SELECT count(*) FROM hr_people)::integer AS people,
			count(*)::integer AS sites,
			count(location)::integer AS located,
			count(place_id)::integer AS placed
		FROM hr_sites
	`;
	return {
		people: counts?.people ?? 0,
		sites: counts?.sites ?? 0,
		located: counts?.located ?? 0,
		placed: counts?.placed ?? 0,
		suppressed: suppressed.count,
	};
}

type Returned = { id: number; inserted: boolean }[];

const split = (rows: Returned) => ({
	inserted: rows.filter((row) => row.inserted).length,
	updated: rows.filter((row) => !row.inserted).length,
});

/**
 * Upserts the staged practices. Every one is at its settlement's point (`city` precision: never
 * the building), with the settlement as its town line (`commune_label`) and its town,
 * municipality or city district as its place.
 */
export async function mergeHrSites(tx: TransactionSql) {
	const rows = await tx<Returned>`
		WITH src AS (
			SELECT s.*, p.centroid,
				md5(concat_ws('|', s.address_line, s.postcode, s.settlement, s.place_id,
					ST_AsText(s.location::geometry))) AS address_hash
			FROM hr_sites s
			LEFT JOIN directory.places p ON p.id = s.place_id
		)
		INSERT INTO directory.sites AS s (
			source, source_key, kind, name, address_line, postcode, commune_label, country_code,
			place_id, location, geo_precision, geo_source, address_hash, source_hash, source_seen_at
		)
		SELECT ${HR_SITE_SOURCE}, source_key, kind, name, address_line, postcode, settlement, 'HR',
			place_id, coalesce(location, centroid),
			CASE WHEN coalesce(location, centroid) IS NOT NULL THEN 'city' END,
			-- The settlement's point, else the municipality's seat: never the building.
			CASE WHEN coalesce(location, centroid) IS NOT NULL THEN 'centroid' END,
			address_hash,
			md5(concat_ws('|', kind, name, address_line, postcode, settlement, place_id, address_hash)),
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
			source_hash = excluded.source_hash,
			source_seen_at = excluded.source_seen_at,
			removed_at = NULL,
			updated_at = now()
		WHERE s.source_hash IS DISTINCT FROM excluded.source_hash OR s.removed_at IS NOT NULL
		RETURNING s.id, (xmax = 0) AS inserted
	`;
	return { ids: rows.map((row) => row.id), ...split(rows) };
}

/** Upserts the staged doctors (`country = 'HR'`); a page's slug is set once, at creation. */
export async function mergeHrPractitioners(tx: TransactionSql) {
	const rows = await tx<Returned>`
		INSERT INTO directory.practitioners AS p (
			country, id_scheme, national_id, first_name, last_name, first_name_source,
			last_name_source, profession_code, primary_specialty_code, listing_slug, slug, source_hash,
			source_seen_at, missing_runs, status
		)
		SELECT 'HR', ${HR_ID_SCHEME}, r.national_id, r.first_name, r.last_name, r.first_name_source,
			r.last_name_source, r.profession_code, r.primary_specialty_code, r.listing_slug, r.slug,
			md5(concat_ws('|', r.first_name, r.last_name, r.first_name_source, r.last_name_source,
				r.profession_code, r.primary_specialty_code, r.listing_slug)),
			now(), 0, 'active'
		FROM hr_people r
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
 * Upserts the activities (one per doctor, practice and list) and removes those of the lists
 * loaded by the run (`sources`, the activities' sources) that the lists no longer give: a list
 * that failed keeps its rows.
 */
export async function mergeHrActivities(tx: TransactionSql, sources: readonly string[]) {
	await tx`
		CREATE TEMP TABLE run_hr_activities ON COMMIT DROP AS
		SELECT a.source, a.source_key, p.id AS practitioner_id, s.id AS site_id, a.activity_code,
			a.practice_kind
		FROM hr_activities a
		JOIN directory.practitioners p ON p.country = 'HR' AND p.id_scheme = ${HR_ID_SCHEME}
			AND p.national_id = a.national_id
		LEFT JOIN directory.sites s ON s.source = ${HR_SITE_SOURCE} AND s.source_key = a.site_key
	`;
	await tx`ALTER TABLE run_hr_activities ADD PRIMARY KEY (source, source_key)`;
	await tx`ANALYZE run_hr_activities`;
	const rows = await tx<Returned>`
		INSERT INTO directory.activities AS act (
			practitioner_id, site_id, source, source_key, mode_code, sector_code, skill_type_code,
			skill_code, practice_kind, source_hash, source_seen_at
		)
		SELECT r.practitioner_id, r.site_id, r.source, r.source_key, NULL, r.activity_code,
			'HZZO', r.activity_code, r.practice_kind,
			md5(concat_ws('|', r.practitioner_id, r.site_id, r.activity_code, r.practice_kind)),
			now()
		FROM run_hr_activities r
		ON CONFLICT (source, source_key) DO UPDATE SET
			site_id = excluded.site_id,
			mode_code = excluded.mode_code,
			sector_code = excluded.sector_code,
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
	const removed = await tx<{ id: number }[]>`
		UPDATE directory.activities act SET removed_at = now(), updated_at = now()
		FROM directory.practitioners p
		WHERE p.id = act.practitioner_id AND p.country = 'HR'
			AND act.source = ANY (${sources as string[]}::text[]) AND act.removed_at IS NULL
			AND NOT EXISTS (
				SELECT 1 FROM run_hr_activities r WHERE r.source = act.source AND r.source_key = act.source_key
			)
		RETURNING act.id
	`;
	return { ...split(rows), removed: removed.length };
}

/**
 * Absences of the lists loaded by the run (`sources`): a doctor no loaded list gives, and with no
 * practice left from a list the run did not load, is counted missing; missing twice in a row, the
 * page is removed (an owner-claimed page is kept and counted for review), as in France.
 */
export async function markHrMissing(tx: TransactionSql, sources: readonly string[]) {
	const list = sources as string[];
	await tx`
		UPDATE directory.practitioners p SET missing_runs = 0, updated_at = now()
		WHERE p.country = 'HR' AND p.missing_runs > 0
			AND EXISTS (SELECT 1 FROM hr_people r WHERE r.national_id = p.national_id)
	`;
	const missing = await tx`
		UPDATE directory.practitioners p SET missing_runs = p.missing_runs + 1, updated_at = now()
		WHERE p.country = 'HR' AND p.status = 'active' AND p.id_scheme = ${HR_ID_SCHEME}
			AND NOT EXISTS (SELECT 1 FROM hr_people r WHERE r.national_id = p.national_id)
			AND NOT EXISTS (
				SELECT 1 FROM directory.activities a
				WHERE a.practitioner_id = p.id AND a.removed_at IS NULL AND a.source LIKE 'hr-hzzo-%'
					AND NOT (a.source = ANY (${list}::text[]))
			)
	`;
	const removed = await tx`
		UPDATE directory.practitioners SET status = 'removed', removed_at = now(), indexable = false,
			updated_at = now()
		WHERE country = 'HR' AND status = 'active' AND missing_runs >= 2 AND claim_status = 'unclaimed'
	`;
	const [review] = await tx<{ count: number }[]>`
		SELECT count(*)::integer AS count FROM directory.practitioners
		WHERE country = 'HR' AND status = 'active' AND missing_runs >= 2 AND claim_status <> 'unclaimed'
	`;
	return {
		missing: missing.count,
		removed: removed.count,
		claimedNeedingReview: review?.count ?? 0,
	};
}
