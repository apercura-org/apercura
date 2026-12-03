/**
 * Merge of the insurer's parsed lists into the shared directory schema (`country = 'HR'`), in
 * the import's one transaction.
 *
 * The rows of the lists are first grouped here, in memory (about 4,700 doctors and 700
 * institutions): one page per insurer's doctor code, and one per institution's code in each list
 * of institutions (its scheme); one site per practice (the institution at its address, or the
 * town an institution works in when its list gives no address); one activity per page, practice
 * and list, carrying the list's activity (`skill_code`, and `sector_code`, which the page's read
 * model carries). An institution's contracted activities and the municipalities a home nursing
 * provider serves are its qualifications, in the list's words. The SQL then upserts them
 * set-based, guarded by row hashes, so a second run over the same files changes nothing.
 */
import { createHash } from "node:crypto";
import {
	HR_ID_SCHEME,
	type HrFacilityIdScheme,
	type HrIdScheme,
	hrFacilitySlug,
	hrPractitionerSlug,
	hrUrlKey,
} from "@apercura/core";
import {
	HR_ACTIVITIES,
	HR_HEALTH_CENTRE,
	HR_HOSPITAL,
	hrListingSlugFor,
} from "@apercura/core/taxonomy";
import type { TransactionSql } from "./lib/db";
import type {
	HrFacilityLocation,
	HrFacilityParseResult,
	HrFacilityRow,
} from "./sources/hr/facilities";
import {
	type HrPharmacyUnit,
	hospitalName,
	pharmacyBrand,
	pharmacyUnitNames,
	practiceName,
} from "./sources/hr/labels";
import type { HrLocatorIndex, HrPlacedBy } from "./sources/hr/locate";
import { foldLabel, personName } from "./sources/hr/names";
import {
	HR_FACILITY_SOURCE_IDS,
	HR_LIST_SOURCE,
	HR_SITE_SOURCE,
	type HrParseResult,
	type HrRow,
} from "./sources/hr/types";

export type HrPerson = {
	id_scheme: HrIdScheme;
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
	/** The institution's name for a doctor's practice; none for an institution's own site (its page's). */
	name: string | null;
	kind: "office" | "health_center" | "hospital";
	address_line: string | null;
	postcode: string | null;
	/** The settlement (`Veliki Zdenci`): the address's town line, never the municipality. */
	settlement: string | null;
	/** The town, municipality or city district (GeoNames' code): the site's place. */
	commune: string | null;
	/**
	 * The county (official code), the site's place when it has no commune: a Zagreb institution
	 * whose district cannot be told is in the City of Zagreb as a whole.
	 */
	county: string | null;
	longitude: number | null;
	latitude: number | null;
	placed_by: HrPlacedBy | null;
};

export type HrActivityRow = {
	source: string;
	source_key: string;
	id_scheme: HrIdScheme;
	national_id: string;
	site_key: string;
	activity_code: string;
	practice_kind: HrSite["kind"];
};

/** A contracted activity of an institution, or a municipality a home nursing provider serves. */
export type HrQualification = {
	id_scheme: HrFacilityIdScheme;
	national_id: string;
	source: string;
	type_code: string;
	code: string;
	label: string;
};

export type HrBatch = {
	people: HrPerson[];
	sites: HrSite[];
	activities: HrActivityRow[];
	qualifications: HrQualification[];
	/** Practices the locator could not place, by regional office. */
	unplaced: Record<string, number>;
	/** How the practices were placed. */
	placedBy: Record<string, number>;
};

/** `directory.practitioner_qualifications.source` of an institution's contracted activities. */
export const HR_ACTIVITY_QUALIFICATION = "hr-hzzo-djelatnost";
/** `directory.practitioner_qualifications.source` of a home nursing provider's municipalities. */
export const HR_AREA_QUALIFICATION = "hr-hzzo-podrucje";

/** The activity of an institution's page on its practices (`skill_code`), by scheme. */
export const HR_FACILITY_ACTIVITY: Readonly<Record<HrFacilityIdScheme, string>> = {
	"HR-HZZO-SKZZ": "skzz",
	"HR-HZZO-FIZIO": "fizio",
	"HR-HZZO-NJEGA": "njega",
	"HR-HZZO-LAB": "lab",
	"HR-HZZO-LJEK": "ljekarne",
	"HR-HZZO-BOL": "bolnice",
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

/**
 * The key of an institution's site: its page's key (`hrs340534052`, never a doctor's practice's)
 * and a short hash of the location as its list writes it.
 */
export function hrFacilitySiteKey(
	scheme: HrFacilityIdScheme,
	nationalId: string,
	location: HrFacilityLocation,
): string {
	const hash = createHash("sha256")
		.update(
			[location.line, location.street, location.number, location.settlement, location.municipality]
				.map((part) => foldLabel(part ?? ""))
				.join("|"),
		)
		.digest("hex")
		.slice(0, 8);
	return `${hrUrlKey(scheme, nationalId)}-${hash}`;
}

/** The order rows are read in: the lists' order, then their lines. */
const LIST_ORDER = Object.keys(HR_LIST_SOURCE);

/** Counts a practice as placed (by how) or not (by its office). */
function countPlacement(
	batch: Pick<HrBatch, "placedBy" | "unplaced">,
	by: HrPlacedBy | undefined,
	office: string,
) {
	if (by) batch.placedBy[by] = (batch.placedBy[by] ?? 0) + 1;
	else batch.unplaced[office || "unknown"] = (batch.unplaced[office || "unknown"] ?? 0) + 1;
}

/**
 * Groups the parsed rows of the lists into pages, sites, activities and qualifications. A doctor's
 * names come from their first row; their kind from the list of that row (a code is in one list
 * only). An institution's name and kind come from its first row in its list. Each practice is
 * located once (`HrLocatorIndex`), its street written with the places' proper names.
 */
export function buildHrBatch(
	results: readonly HrParseResult[],
	locator: HrLocatorIndex,
	facilities: readonly HrFacilityParseResult[] = [],
): HrBatch {
	const batch: HrBatch = {
		people: [],
		sites: [],
		activities: [],
		qualifications: [],
		unplaced: {},
		placedBy: {},
	};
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

	const sites = new Map<string, HrSite>();
	const activities = new Map<string, HrActivityRow>();
	for (const [id, own] of byPerson) {
		const first = own[0];
		if (!first) continue;
		const profession = HR_ACTIVITIES[first.source];
		const firstName = personName(first.firstNameSource);
		const lastName = personName(first.lastNameSource);
		batch.people.push({
			id_scheme: HR_ID_SCHEME,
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
				countPlacement(batch, location?.by, row.office);
				site = {
					source_key: siteKey,
					name: practiceName(
						row.institutionName,
						locator.labels,
						(text) => locator.caseText(text) ?? text,
					),
					kind: hrPracticeKind(row.institutionName),
					address_line: locator.streetLine(row.street, row.number),
					postcode: location?.postcode ?? null,
					settlement:
						location?.settlement ??
						locator.caseText(row.settlement) ??
						locator.caseText(row.municipality),
					commune: location?.commune ?? null,
					county: location?.county ?? null,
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
					id_scheme: HR_ID_SCHEME,
					national_id: id,
					site_key: siteKey,
					activity_code: row.source,
					practice_kind: site.kind,
				});
			}
		}
	}
	buildFacilities(batch, facilities, locator, sites, activities);
	batch.sites = [...sites.values()];
	batch.activities = [...activities.values()];
	return batch;
}

/**
 * The name of each institution's page, by its key, from its first row (#350): a hospital's in
 * sentence case (`hospitalName`); a pharmacy's or depot's as its brand, with its street when the
 * brand has several (`pharmacyBrand`, `pharmacyUnitNames`); any other's in capitals cased
 * (`caseText`). A page's key is never derived from these names, only from the list's words.
 */
function facilityNames(
	byPage: ReadonlyMap<string, readonly HrFacilityRow[]>,
	locator: HrLocatorIndex,
): Map<string, string> {
	const names = new Map<string, string>();
	const pharmacies: HrPharmacyUnit[] = [];
	for (const [key, own] of byPage) {
		const first = own[0];
		if (!first) continue;
		if (first.idScheme === "HR-HZZO-LJEK") {
			const where = first.locations[0];
			pharmacies.push({
				key,
				brand: pharmacyBrand(first.name, locator.labels),
				line: where ? locator.streetLine(where.street, where.number) : null,
				town: locator.placeName(where?.settlement ?? null),
			});
		} else if (first.professionCode === HR_HOSPITAL) {
			names.set(key, hospitalName(first.name, locator.labels));
		} else {
			names.set(key, locator.caseText(first.name) ?? first.name);
		}
	}
	for (const [key, name] of pharmacyUnitNames(pharmacies)) names.set(key, name);
	return names;
}

/** An institution's pages, sites, activities and qualifications (`buildHrBatch`). */
function buildFacilities(
	batch: HrBatch,
	results: readonly HrFacilityParseResult[],
	locator: HrLocatorIndex,
	sites: Map<string, HrSite>,
	activities: Map<string, HrActivityRow>,
) {
	const order: readonly string[] = HR_FACILITY_SOURCE_IDS;
	const rows = results
		.flatMap((result) => result.rows)
		.sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source) || a.lineNo - b.lineNo);
	const byPage = new Map<string, HrFacilityRow[]>();
	for (const row of rows) {
		const key = hrUrlKey(row.idScheme, row.nationalId);
		byPage.set(key, [...(byPage.get(key) ?? []), row]);
	}
	const names = facilityNames(byPage, locator);
	const qualifications = new Map<string, HrQualification>();
	for (const [key, own] of byPage) {
		const first = own[0];
		if (!first) continue;
		const { idScheme, nationalId } = first;
		const name = names.get(key) ?? first.name;
		batch.people.push({
			id_scheme: idScheme,
			national_id: nationalId,
			first_name: "",
			last_name: name,
			first_name_source: "",
			last_name_source: first.name,
			profession_code: first.professionCode,
			primary_specialty_code: null,
			listing_slug: hrListingSlugFor(first.professionCode),
			slug: hrFacilitySlug(name, idScheme, nationalId),
		});
		const kind =
			first.professionCode === HR_HEALTH_CENTRE
				? "health_center"
				: first.professionCode === HR_HOSPITAL
					? "hospital"
					: "office";
		for (const row of own) {
			for (const where of row.locations) {
				const siteKey = hrFacilitySiteKey(idScheme, nationalId, where);
				let site = sites.get(siteKey);
				if (!site) {
					// In the counties of the institution's office, else anywhere: a provider of one office
					// also works across a county line (`Pag i Novalja`, Zadar's and Lika-Senj's).
					const place = {
						settlement: where.settlement,
						municipality: where.municipality,
						postcode: where.postcode,
						street: where.street,
						number: where.number,
						line: where.line,
					};
					// A town the list abbreviates (`G. Stupnik`, `V.Gorica`), written in full (#350).
					const expanded = {
						...place,
						settlement: locator.expandPlace(where.settlement ?? "") ?? where.settlement,
						municipality: locator.expandPlace(where.municipality ?? "") ?? where.municipality,
					};
					const abbreviated =
						expanded.settlement !== where.settlement ||
						expanded.municipality !== where.municipality;
					const location =
						locator.locate({ office: row.office, ...place }) ??
						locator.locate({ office: "", ...place }) ??
						(abbreviated ? locator.locate({ office: row.office, ...expanded }) : null) ??
						// Else its post office's settlement.
						locator.locateByPostcode(where.postcode);
					countPlacement(batch, location?.by, row.office);
					site = {
						source_key: siteKey,
						name: null,
						kind,
						address_line: where.line
							? locator.caseText(where.line)
							: locator.streetLine(where.street, where.number),
						// The list's post office, else the settlement's when it has one; never the post
						// office of a town the practice was moved out of.
						postcode: location?.moved
							? location.postcode
							: (where.postcode ?? location?.postcode ?? null),
						settlement:
							location?.settlement ??
							locator.caseText(where.settlement) ??
							locator.caseText(where.municipality),
						commune: location?.commune ?? null,
						county: location?.county ?? null,
						longitude: location?.longitude ?? null,
						latitude: location?.latitude ?? null,
						placed_by: location?.by ?? null,
					};
					sites.set(siteKey, site);
				}
				const sourceKey = `${hrUrlKey(idScheme, nationalId)}@${siteKey}`;
				if (!activities.has(sourceKey)) {
					activities.set(sourceKey, {
						source: HR_LIST_SOURCE[row.source],
						source_key: sourceKey,
						id_scheme: idScheme,
						national_id: nationalId,
						site_key: siteKey,
						activity_code: HR_FACILITY_ACTIVITY[idScheme],
						practice_kind: site.kind,
					});
				}
			}
			const add = (source: string, typeCode: string, code: string, label: string) => {
				const key = `${idScheme}:${nationalId}:${source}:${code}`;
				if (!qualifications.has(key)) {
					qualifications.set(key, {
						id_scheme: idScheme,
						national_id: nationalId,
						source,
						type_code: typeCode,
						code,
						label,
					});
				}
			};
			if (row.activity && idScheme === "HR-HZZO-SKZZ") {
				const code = row.activity.code ?? foldLabel(row.activity.label).replace(/ /g, "-");
				add(HR_ACTIVITY_QUALIFICATION, "A", code, row.activity.label);
			}
			if (row.area) {
				const label = locator.placeName(row.area) ?? row.area;
				add(HR_AREA_QUALIFICATION, "P", foldLabel(row.area).replace(/ /g, "-"), label);
			}
		}
	}
	batch.qualifications = [...qualifications.values()];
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

const PEOPLE_COLUMNS = `id_scheme text, national_id text, first_name text, last_name text,
	first_name_source text, last_name_source text, profession_code text,
	primary_specialty_code text, listing_slug text, slug text`;
const SITE_COLUMNS = `source_key text, name text, kind text, address_line text, postcode text,
	settlement text, commune text, county text, longitude double precision,
	latitude double precision, placed_by text`;
const ACTIVITY_COLUMNS = `source text, source_key text, id_scheme text, national_id text,
	site_key text, activity_code text, practice_kind text`;
const QUALIFICATION_COLUMNS = `id_scheme text, national_id text, source text, type_code text,
	code text, label text`;

/**
 * Stages the batch in temporary tables, drops suppressed pages (GDPR objections always win, under
 * each page's scheme) and resolves each practice's town or municipality by its GeoNames code.
 */
export async function stageHr(tx: TransactionSql, batch: HrBatch) {
	await tx.unsafe(`CREATE TEMP TABLE hr_people (${PEOPLE_COLUMNS}) ON COMMIT DROP`);
	await tx.unsafe(
		`CREATE TEMP TABLE hr_sites (${SITE_COLUMNS}, location geography(Point, 4326), place_id integer) ON COMMIT DROP`,
	);
	await tx.unsafe(`CREATE TEMP TABLE hr_activities (${ACTIVITY_COLUMNS}) ON COMMIT DROP`);
	await tx.unsafe(`CREATE TEMP TABLE hr_quals (${QUALIFICATION_COLUMNS}) ON COMMIT DROP`);
	await insertJson(tx, "hr_people", PEOPLE_COLUMNS, batch.people);
	await insertJson(
		tx,
		"hr_sites (source_key, name, kind, address_line, postcode, settlement, commune, county, longitude, latitude, placed_by)",
		SITE_COLUMNS,
		batch.sites,
	);
	await insertJson(tx, "hr_activities", ACTIVITY_COLUMNS, batch.activities);
	await insertJson(tx, "hr_quals", QUALIFICATION_COLUMNS, batch.qualifications);
	await tx`ALTER TABLE hr_people ADD PRIMARY KEY (id_scheme, national_id)`;
	await tx`ALTER TABLE hr_sites ADD PRIMARY KEY (source_key)`;
	await tx`ALTER TABLE hr_activities ADD PRIMARY KEY (source, source_key)`;
	await tx`ANALYZE hr_people, hr_sites, hr_activities, hr_quals`;

	const suppressed = await tx`
		DELETE FROM hr_people r
		USING directory.suppressions s
		WHERE s.country = 'HR' AND s.id_scheme = r.id_scheme AND s.national_id = r.national_id
	`;
	await tx`
		DELETE FROM hr_activities a
		WHERE NOT EXISTS (
			SELECT 1 FROM hr_people p WHERE p.id_scheme = a.id_scheme AND p.national_id = a.national_id
		)
	`;
	await tx`
		DELETE FROM hr_quals q
		WHERE NOT EXISTS (
			SELECT 1 FROM hr_people p WHERE p.id_scheme = q.id_scheme AND p.national_id = q.national_id
		)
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
	// A site of a county as a whole (a Zagreb institution whose district cannot be told): the
	// county is its place, listed on the county's pages and on none of its towns'.
	await tx`
		UPDATE hr_sites s SET place_id = p.id
		FROM directory.places p
		WHERE s.commune IS NULL AND s.county IS NOT NULL
			AND p.country = 'HR' AND p.kind = 'department' AND p.code = s.county
			AND p.removed_at IS NULL
	`;
	await tx`ANALYZE hr_sites`;
	const [counts] = await tx<
		{ people: number; facilities: number; sites: number; located: number; placed: number }[]
	>`
		SELECT (SELECT count(*) FROM hr_people WHERE id_scheme = ${HR_ID_SCHEME})::integer AS people,
			(SELECT count(*) FROM hr_people WHERE id_scheme <> ${HR_ID_SCHEME})::integer AS facilities,
			count(*)::integer AS sites,
			count(location)::integer AS located,
			count(place_id)::integer AS placed
		FROM hr_sites
	`;
	return {
		people: counts?.people ?? 0,
		facilities: counts?.facilities ?? 0,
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

/**
 * Upserts the staged pages (`country = 'HR'`), doctors and institutions, each under its scheme;
 * a page's slug is set once, at creation.
 */
export async function mergeHrPractitioners(tx: TransactionSql) {
	const rows = await tx<Returned>`
		INSERT INTO directory.practitioners AS p (
			country, id_scheme, national_id, first_name, last_name, first_name_source,
			last_name_source, profession_code, primary_specialty_code, listing_slug, slug, source_hash,
			source_seen_at, missing_runs, status
		)
		SELECT 'HR', r.id_scheme, r.national_id, r.first_name, r.last_name, r.first_name_source,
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
 * Upserts the activities (one per page, practice and list) and removes those of the lists
 * loaded by the run (`sources`, the activities' sources) that the lists no longer give: a list
 * that failed keeps its rows.
 */
export async function mergeHrActivities(tx: TransactionSql, sources: readonly string[]) {
	await tx`
		CREATE TEMP TABLE run_hr_activities ON COMMIT DROP AS
		SELECT a.source, a.source_key, p.id AS practitioner_id, s.id AS site_id, a.activity_code,
			a.practice_kind
		FROM hr_activities a
		JOIN directory.practitioners p ON p.country = 'HR' AND p.id_scheme = a.id_scheme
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
 * Replaces the qualifications of the institutions' pages whose set changed (hash compare, as in
 * Lithuania): their contracted activities and, for home nursing, the municipalities they serve.
 * Only the pages of the lists loaded by the run are compared, so a list that failed keeps them.
 */
export async function mergeHrQualifications(tx: TransactionSql) {
	await tx`
		CREATE TEMP TABLE run_hr_quals ON COMMIT DROP AS
		SELECT DISTINCT ON (p.id, q.source, q.code) p.id AS practitioner_id, q.source, q.type_code,
			q.code, q.label
		FROM hr_quals q
		JOIN directory.practitioners p ON p.country = 'HR' AND p.id_scheme = q.id_scheme
			AND p.national_id = q.national_id
		ORDER BY p.id, q.source, q.code, q.label
	`;
	await tx`ANALYZE run_hr_quals`;
	await tx`
		CREATE TEMP TABLE run_hr_qual_changes ON COMMIT DROP AS
		SELECT p.id AS practitioner_id, h.hash
		FROM directory.practitioners p
		JOIN hr_people r ON p.country = 'HR' AND p.id_scheme = r.id_scheme
			AND p.national_id = r.national_id
		LEFT JOIN (
			SELECT practitioner_id,
				md5(string_agg(concat_ws('|', source, type_code, code, label), ',' ORDER BY source, code)) AS hash
			FROM run_hr_quals
			GROUP BY practitioner_id
		) h ON h.practitioner_id = p.id
		WHERE r.id_scheme <> ${HR_ID_SCHEME} AND p.qualifications_hash IS DISTINCT FROM h.hash
	`;
	await tx`ANALYZE run_hr_qual_changes`;
	await tx`
		DELETE FROM directory.practitioner_qualifications q
		USING run_hr_qual_changes c
		WHERE q.practitioner_id = c.practitioner_id
	`;
	const inserted = await tx`
		INSERT INTO directory.practitioner_qualifications (practitioner_id, source, type_code, code, label)
		SELECT q.practitioner_id, q.source, q.type_code, q.code, q.label
		FROM run_hr_quals q
		JOIN run_hr_qual_changes c ON c.practitioner_id = q.practitioner_id
	`;
	const changed = await tx`
		UPDATE directory.practitioners p SET qualifications_hash = c.hash, updated_at = now()
		FROM run_hr_qual_changes c
		WHERE p.id = c.practitioner_id
	`;
	return { practitionersChanged: changed.count, rows: inserted.count };
}

/**
 * Absences of the lists loaded by the run (`sources`): a page no loaded list gives, and with no
 * practice left from a list the run did not load, is counted missing; missing twice in a row, the
 * page is removed (an owner-claimed page is kept and counted for review), as in France. Doctors
 * and institutions alike, each under its scheme.
 */
export async function markHrMissing(tx: TransactionSql, sources: readonly string[]) {
	const list = sources as string[];
	await tx`
		UPDATE directory.practitioners p SET missing_runs = 0, updated_at = now()
		WHERE p.country = 'HR' AND p.missing_runs > 0
			AND EXISTS (
				SELECT 1 FROM hr_people r WHERE r.id_scheme = p.id_scheme AND r.national_id = p.national_id
			)
	`;
	const missing = await tx`
		UPDATE directory.practitioners p SET missing_runs = p.missing_runs + 1, updated_at = now()
		WHERE p.country = 'HR' AND p.status = 'active'
			AND NOT EXISTS (
				SELECT 1 FROM hr_people r WHERE r.id_scheme = p.id_scheme AND r.national_id = p.national_id
			)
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
