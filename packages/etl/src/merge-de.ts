/**
 * Merge of the parsed German sources into the shared directory schema (`country = 'DE'`), in the
 * import's one transaction.
 *
 * A facility is a row of `directory.practitioners` (the page's subject) under its source's
 * scheme (`DE-KHV`, `DE-RHV`, `DE-APO-TH`, `DE-PFL-NW`…), its name in `last_name` and no first
 * name; its address is its site, one activity links them, and its departments, emergency care,
 * operator type, kind of facility, pharmacy kind, step-free access, short-term care and hospice
 * kind are its qualifications. A facility is placed in its Gemeinde by its municipality key, else
 * its town's name, else its point (`placeFacility`); a pharmacy, care home or hospice is located
 * at its published point (address precision), a hospital or clinic, or a facility of a list
 * without points (Brandenburg's care homes), at its Gemeinde's centre (city precision: no map
 * pin). The rows are grouped here, in memory (about 8,500 facilities), then upserted set-based, guarded by row hashes, so a
 * second run over the same files changes nothing.
 */
import { DE_ID_SCHEMES, type DeIdScheme, deFacilitySlug } from "@apercura/core";
import { deListingSlugFor } from "@apercura/core/taxonomy";
import type { TransactionSql } from "./lib/db";
import { analyzeTables, REMOVAL_TABLES } from "./merge";
import {
	type DePlaceIndex,
	distanceKm,
	loadDePlaceIndex,
	type Placement,
	placeFacility,
	postcodeKey,
} from "./sources/de/places";
import { DE_SOURCES, type DeSourceId, type ParseResult } from "./sources/de/types";

export type DePerson = {
	id_scheme: DeIdScheme;
	national_id: string;
	name: string;
	profession_code: string;
	listing_slug: string | null;
	slug: string;
};

export type DeSite = {
	source: string;
	source_key: string;
	address_line: string | null;
	postcode: string | null;
	city: string;
	municipality_code: string | null;
	state_code: string;
	longitude: number | null;
	latitude: number | null;
	phone: string | null;
};

export type DeActivity = {
	source: string;
	source_key: string;
	id_scheme: DeIdScheme;
	national_id: string;
	site_key: string;
};

export type DeQualificationRow = {
	id_scheme: DeIdScheme;
	national_id: string;
	source: string;
	code: string;
	label: string;
};

export type DeBatch = {
	people: DePerson[];
	sites: DeSite[];
	activities: DeActivity[];
	qualifications: DeQualificationRow[];
};

/** Groups the parsed rows into facilities, sites, activities and qualifications. */
export function buildDeBatch(results: readonly ParseResult[]): DeBatch {
	const batch: DeBatch = { people: [], sites: [], activities: [], qualifications: [] };
	for (const result of results) {
		const { scheme, siteSource } = DE_SOURCES[result.source];
		for (const row of result.rows) {
			batch.people.push({
				id_scheme: scheme,
				national_id: row.nationalId,
				name: row.name,
				profession_code: row.professionCode,
				listing_slug: deListingSlugFor(row.professionCode, null),
				slug: deFacilitySlug(row.name, scheme, row.nationalId),
			});
			batch.sites.push({
				source: siteSource,
				source_key: row.nationalId,
				address_line: row.street,
				postcode: row.postcode,
				city: row.city,
				municipality_code: row.municipalityCode,
				state_code: row.stateCode,
				longitude: row.point?.longitude ?? null,
				latitude: row.point?.latitude ?? null,
				phone: row.phone,
			});
			batch.activities.push({
				source: siteSource,
				source_key: `${row.nationalId}@${row.nationalId}`,
				id_scheme: scheme,
				national_id: row.nationalId,
				site_key: row.nationalId,
			});
			for (const qualification of row.qualifications) {
				batch.qualifications.push({
					id_scheme: scheme,
					national_id: row.nationalId,
					...qualification,
				});
			}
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
	longitude double precision, latitude double precision, phone text, place_id integer,
	placed_by text`;
const ACTIVITY_COLUMNS =
	"source text, source_key text, id_scheme text, national_id text, site_key text";
const QUALIFICATION_COLUMNS =
	"id_scheme text, national_id text, source text, code text, label text";

const SCHEMES = Object.keys(DE_ID_SCHEMES);

/** A staged site as `placeFacility` reads it. */
const placeable = (site: DeSite) => ({
	municipalityCode: site.municipality_code,
	city: site.city,
	stateCode: site.state_code,
	postcode: site.postcode,
	point:
		site.longitude !== null && site.latitude !== null
			? { longitude: site.longitude, latitude: site.latitude }
			: null,
});

/** How far, and how many, of a point's placed neighbours `NeighbourIndex` reads. */
export const NEIGHBOUR_KM = 1.5;
export const NEIGHBOURS = 5;

/**
 * The facilities of a run placed for sure (by their municipality key, or by their town's name
 * beside their point), in cells of about a kilometre, to place a point by its neighbours: the
 * Gemeinde most of its `NEIGHBOURS` nearest neighbours within `NEIGHBOUR_KM` lie in, in its Land
 * (the nearest's on a tie). Germany publishes no open boundaries of its Gemeinden, and a city's
 * practices are dense: its neighbours tell a practice in a city's outskirts from one across the
 * boundary far better than the nearest Gemeinde centre does.
 */
export class NeighbourIndex {
	private readonly cells = new Map<
		string,
		{ longitude: number; latitude: number; placeId: number }[]
	>();

	constructor(points: readonly { longitude: number; latitude: number; placeId: number }[]) {
		for (const point of points) {
			const key = this.cell(point.longitude, point.latitude);
			const cell = this.cells.get(key) ?? [];
			cell.push(point);
			this.cells.set(key, cell);
		}
	}

	private cell(longitude: number, latitude: number, dx = 0, dy = 0): string {
		return `${Math.floor(longitude * 70) + dx}:${Math.floor(latitude * 100) + dy}`;
	}

	/** The Gemeinde of a point's neighbours in its Land, or null without enough of them. */
	placeOf(
		point: { longitude: number; latitude: number },
		stateCode: string,
		communes: ReadonlyMap<number, { stateCode: string }>,
	): number | null {
		const near: { distance: number; placeId: number }[] = [];
		for (let dx = -2; dx <= 2; dx++) {
			for (let dy = -2; dy <= 2; dy++) {
				for (const other of this.cells.get(this.cell(point.longitude, point.latitude, dx, dy)) ??
					[]) {
					if (communes.get(other.placeId)?.stateCode !== stateCode) continue;
					const distance = distanceKm(point, other);
					if (distance <= NEIGHBOUR_KM) near.push({ distance, placeId: other.placeId });
				}
			}
		}
		if (near.length < 3) return null;
		const nearest = near.sort((a, b) => a.distance - b.distance).slice(0, NEIGHBOURS);
		const votes = new Map<number, number>();
		for (const { placeId } of nearest) votes.set(placeId, (votes.get(placeId) ?? 0) + 1);
		const best = Math.max(...votes.values());
		// On a tie, the nearest neighbour's Gemeinde among the tied.
		return nearest.find(({ placeId }) => votes.get(placeId) === best)?.placeId ?? null;
	}
}

/**
 * Places every site (`placeFacility`): a first pass by municipality key, town name and point;
 * then a site without a point that is still not in a Gemeinde (Brandenburg's care homes, whose
 * list has no coordinates) by its postcode, and the Gemeinde the run's other facilities with
 * that postcode lie in, those placed by their key or by their name and point.
 */
export function placeDeSites(sites: readonly DeSite[], places: DePlaceIndex): Placement[] {
	const first = sites.map((site) => placeFacility(placeable(site), places));
	const byPostcode = new Map<string, Set<number>>();
	sites.forEach((site, index) => {
		const placement = first[index];
		// A Gemeinde found by key, or by name beside a point; never the nearest centre, which a
		// district's facility (Annahütte, in Schipkau) may be placed in across a Kreis border.
		const sure =
			placement?.placedBy === "code" || (site.longitude !== null && placement?.placedBy === "name");
		if (!sure || !placement?.placeId || !site.postcode) return;
		const key = postcodeKey(site.state_code, site.postcode);
		byPostcode.set(key, (byPostcode.get(key) ?? new Set()).add(placement.placeId));
	});
	const communes = new Map(places.communes.map((commune) => [commune.id, commune]));
	const neighbours = new NeighbourIndex(
		sites.flatMap((site, index) => {
			const placement = first[index];
			return (placement?.placedBy === "code" || placement?.placedBy === "name") &&
				placement.placeId !== null &&
				site.longitude !== null &&
				site.latitude !== null
				? [{ longitude: site.longitude, latitude: site.latitude, placeId: placement.placeId }]
				: [];
		}),
	);
	return sites.map((site, index) => {
		const placement = first[index] ?? { placeId: null, placedBy: null };
		// A practice OpenStreetMap maps without its town, or with a town no Gemeinde is named (a
		// village of one, a district, #376): the Gemeinde the facilities around it lie in, those
		// placed by their key or by their name and point (`NeighbourIndex`); else its postcode's, as
		// the run's facilities with that postcode place it (the one nearest its point when several
		// do); never first the Gemeinde whose centre is nearest, which in a city's outskirts is
		// often a neighbour's.
		if (
			site.source === "de-osm" &&
			site.longitude !== null &&
			site.latitude !== null &&
			(!site.city || placement.placedBy === "nearest" || placement.placedBy === null)
		) {
			const point = { longitude: site.longitude, latitude: site.latitude };
			const around = neighbours.placeOf(point, site.state_code, communes);
			if (around !== null) return { placeId: around, placedBy: "neighbours" };
			const ids = site.postcode
				? byPostcode.get(postcodeKey(site.state_code, site.postcode))
				: undefined;
			const nearest = [...(ids ?? [])]
				.map((id) => communes.get(id))
				.filter((commune) => commune !== undefined)
				.sort((a, b) => distanceKm(point, a) - distanceKm(point, b))[0];
			return nearest ? { placeId: nearest.id, placedBy: "postcode" } : placement;
		}
		if (
			site.longitude !== null ||
			(placement.placedBy !== null && placement.placedBy !== "district")
		) {
			return placement;
		}
		const again = placeFacility(placeable(site), places, byPostcode);
		return again.placedBy === "postcode" ? again : placement;
	});
}

/**
 * Words two names of one place of care share when they name it: the name's words of three
 * letters or more, without the words every practice's or clinic's name may hold.
 */
const COMMON_WORDS = new Set([
	"praxis",
	"arztpraxis",
	"gemeinschaftspraxis",
	"fuer",
	"und",
	"der",
	"die",
	"das",
	"med",
	"dipl",
	"prof",
	"dres",
	"mvz",
	"medizinisches",
	"versorgungszentrum",
	"gmbh",
	"klinik",
	"klinikum",
	"zentrum",
	"ambulanz",
]);

const nameWords = (name: string) =>
	new Set(
		name
			.toLowerCase()
			.replace(/ß/g, "ss")
			.replace(/ä/g, "ae")
			.replace(/ö/g, "oe")
			.replace(/ü/g, "ue")
			.normalize("NFKD")
			.replace(/\p{Mark}/gu, "")
			.split(/[^a-z0-9]+/)
			.filter((word) => word.length >= 3 && !COMMON_WORDS.has(word)),
	);

/** Lowercase letters and digits only, umlauts spelled out: how two whole names are compared. */
const compact = (name: string) =>
	name
		.toLowerCase()
		.replace(/ß/g, "ss")
		.replace(/ä/g, "ae")
		.replace(/ö/g, "oe")
		.replace(/ü/g, "ue")
		.normalize("NFKD")
		.replace(/\p{Mark}/gu, "")
		.replace(/[^a-z0-9]+/g, "");

/**
 * A practice by its name, never a register's facility, whatever it shares with one: a medical
 * care centre (MVZ), a practice, a practice "am Klinikum" or "im Krankenhaus" (on a hospital's
 * grounds, a place of care of its own).
 */
const PRACTICE_NAME =
	/\b(?:mvz|medizinische[sn]?\s+versorgungszentr\w*|\w*praxis|\w*praxen)\b|\b(?:am|im)\s+(?:[\w.-]+\s+)?[\w-]*(?:krankenhaus|klinikum|hospital|klinik)\b/i;

/**
 * True when two names at one postcode name one place of care, the town's own words aside (a
 * practice and a hospital of one town share its name, not their identity): the same name
 * (`Klinik & Gesundheitszentrum am Kurpark`), one name the start of the other (`Zahnklinik
 * Medeco`, `Zahnklinik MEDECO Potsdamer Platz`), or at least two words in common that make three
 * quarters of the shorter name and half of the longer (`Psychiatrische Institutsambulanz
 * Musterstadt`, `Klinikum Musterstadt – Psychiatrische Institutsambulanz`). An MVZ "am Klinikum"
 * is no clinic's page: it shares one word with it.
 */
export function sameFacilityName(a: string, b: string, town = ""): boolean {
	if (PRACTICE_NAME.test(a)) return false;
	const ignored = nameWords(town);
	const left = new Set([...nameWords(a)].filter((word) => !ignored.has(word)));
	const right = new Set([...nameWords(b)].filter((word) => !ignored.has(word)));
	if (left.size === 0 || right.size === 0) return false;
	const [short, long] = [compact(a), compact(b)].sort((x, y) => x.length - y.length);
	if (short && long && (short === long || (short.length >= 10 && long.startsWith(short)))) {
		return true;
	}
	const shared = [...left].filter((word) => right.has(word)).length;
	return (
		shared >= 2 &&
		shared >= 0.75 * Math.min(left.size, right.size) &&
		shared >= 0.5 * Math.max(left.size, right.size)
	);
}

/**
 * The practices OpenStreetMap maps that the directory already lists (#376): a hospital's
 * outpatient clinic, a rehabilitation clinic or a care home the registers list, mapped as a
 * doctor's practice at the same postcode under the same name. The register's page stays, and the
 * practice is not staged: one place of care, one page.
 */
export function osmDuplicates(
	batch: DeBatch,
	listed: readonly { name: string; postcode: string | null }[],
): Set<string> {
	const byPostcode = new Map<string, string[]>();
	const add = (name: string, postcode: string | null) => {
		if (!postcode) return;
		byPostcode.set(postcode, [...(byPostcode.get(postcode) ?? []), name]);
	};
	batch.people.forEach((person, index) => {
		if (person.id_scheme !== "DE-OSM") add(person.name, batch.sites[index]?.postcode ?? null);
	});
	for (const facility of listed) add(facility.name, facility.postcode);
	const duplicates = new Set<string>();
	batch.people.forEach((person, index) => {
		if (person.id_scheme !== "DE-OSM") return;
		const site = batch.sites[index];
		if (!site?.postcode) return;
		const town = site.city;
		if (
			(byPostcode.get(site.postcode) ?? []).some((name) =>
				sameFacilityName(person.name, name, town),
			)
		) {
			duplicates.add(person.national_id);
		}
	});
	return duplicates;
}

/** The batch without the practices of `osmKeys` (`osmDuplicates`). */
export function withoutOsm(batch: DeBatch, osmKeys: ReadonlySet<string>): DeBatch {
	if (osmKeys.size === 0) return batch;
	const kept = (scheme: string, key: string) => scheme !== "DE-OSM" || !osmKeys.has(key);
	const keptIndexes = batch.people
		.map((person, index) => (kept(person.id_scheme, person.national_id) ? index : -1))
		.filter((index) => index >= 0);
	return {
		people: keptIndexes.flatMap((index) => batch.people[index] ?? []),
		sites: keptIndexes.flatMap((index) => batch.sites[index] ?? []),
		activities: batch.activities.filter((row) => kept(row.id_scheme, row.national_id)),
		qualifications: batch.qualifications.filter((row) => kept(row.id_scheme, row.national_id)),
	};
}

/**
 * The facilities the directory lists from the sources this run does not read (left out, or not
 * asked for), with their postcode: what a practice of OpenStreetMap's is compared with, beside the
 * run's own facilities.
 */
async function listedElsewhere(tx: TransactionSql, batch: DeBatch) {
	const staged = [...new Set(batch.people.map((person) => person.id_scheme))];
	return tx<{ name: string; postcode: string | null }[]>`
		SELECT p.last_name AS name, s.postcode
		FROM directory.practitioners p
		JOIN directory.activities a ON a.practitioner_id = p.id AND a.removed_at IS NULL
		JOIN directory.sites s ON s.id = a.site_id
		WHERE p.country = 'DE' AND p.status = 'active' AND p.id_scheme <> 'DE-OSM'
			AND NOT (p.id_scheme = ANY (${staged}::text[]))
	`;
}

/**
 * Stages the batch in temporary tables, drops suppressed facilities (GDPR objections always
 * win) and the practices of OpenStreetMap's the registers already list (`osmDuplicates`), and
 * places every site (`placeDeSites`: municipality key, town name, point, postcode, Kreis). A
 * practice mapped without its town prints its Gemeinde's name.
 */
export async function stageDe(tx: TransactionSql, input: DeBatch, index?: DePlaceIndex) {
	const places = index ?? (await loadDePlaceIndex(tx));
	const duplicates = input.people.some((person) => person.id_scheme === "DE-OSM")
		? osmDuplicates(input, await listedElsewhere(tx, input))
		: new Set<string>();
	const batch = withoutOsm(input, duplicates);
	const communes = new Map(places.communes.map((commune) => [commune.id, commune]));
	const counts = { code: 0, name: 0, nearest: 0, neighbours: 0, postcode: 0, district: 0, none: 0 };
	const placements = placeDeSites(batch.sites, places);
	const sites = batch.sites.map((site, index) => {
		const placement = placements[index] ?? { placeId: null, placedBy: null };
		counts[placement.placedBy ?? "none"]++;
		return {
			source: site.source,
			source_key: site.source_key,
			address_line: site.address_line,
			postcode: site.postcode,
			city:
				site.city ||
				(placement.placeId !== null ? (communes.get(placement.placeId)?.name ?? "") : ""),
			longitude: site.longitude,
			latitude: site.latitude,
			phone: site.phone,
			place_id: placement.placeId,
			placed_by: placement.placedBy,
		};
	});
	await tx.unsafe(`CREATE TEMP TABLE de_people (${PEOPLE_COLUMNS}) ON COMMIT DROP`);
	await tx.unsafe(
		`CREATE TEMP TABLE de_sites (${SITE_COLUMNS}, location geography(Point, 4326)) ON COMMIT DROP`,
	);
	await tx.unsafe(`CREATE TEMP TABLE de_activities (${ACTIVITY_COLUMNS}) ON COMMIT DROP`);
	await tx.unsafe(`CREATE TEMP TABLE de_quals (${QUALIFICATION_COLUMNS}) ON COMMIT DROP`);
	await insertJson(tx, "de_people", PEOPLE_COLUMNS, batch.people);
	await insertJson(
		tx,
		"de_sites (source, source_key, address_line, postcode, city, longitude, latitude, phone, place_id, placed_by)",
		SITE_COLUMNS,
		sites,
	);
	await insertJson(tx, "de_activities", ACTIVITY_COLUMNS, batch.activities);
	await insertJson(tx, "de_quals", QUALIFICATION_COLUMNS, batch.qualifications);
	await tx`ALTER TABLE de_people ADD PRIMARY KEY (id_scheme, national_id)`;
	await tx`ALTER TABLE de_sites ADD PRIMARY KEY (source, source_key)`;
	await tx`ALTER TABLE de_activities ADD PRIMARY KEY (source, source_key)`;
	await tx`
		UPDATE de_sites SET location = ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography
		WHERE longitude IS NOT NULL AND latitude IS NOT NULL
	`;
	await tx`ANALYZE de_people, de_sites, de_activities, de_quals`;

	const suppressed = await tx`
		DELETE FROM de_people r
		USING directory.suppressions s
		WHERE s.country = 'DE' AND s.id_scheme = r.id_scheme AND s.national_id = r.national_id
	`;
	await tx`
		DELETE FROM de_activities a
		WHERE NOT EXISTS (
			SELECT 1 FROM de_people p WHERE p.id_scheme = a.id_scheme AND p.national_id = a.national_id
		)
	`;
	await tx`
		DELETE FROM de_quals q
		WHERE NOT EXISTS (
			SELECT 1 FROM de_people p WHERE p.id_scheme = q.id_scheme AND p.national_id = q.national_id
		)
	`;
	await tx`
		DELETE FROM de_sites s
		WHERE NOT EXISTS (
			SELECT 1 FROM de_activities a WHERE a.source = s.source AND a.site_key = s.source_key
		)
	`;
	const [staged] = await tx<
		{ people: number; sites: number; placed: number; inCommune: number; located: number }[]
	>`
		SELECT (SELECT count(*) FROM de_people)::integer AS people,
			count(*)::integer AS sites,
			count(s.place_id)::integer AS placed,
			count(*) FILTER (WHERE p.kind = 'commune')::integer AS "inCommune",
			count(*) FILTER (WHERE s.location IS NOT NULL OR p.centroid IS NOT NULL)::integer AS located
		FROM de_sites s
		LEFT JOIN directory.places p ON p.id = s.place_id
	`;
	return {
		people: staged?.people ?? 0,
		sites: staged?.sites ?? 0,
		placed: staged?.placed ?? 0,
		inCommune: staged?.inCommune ?? 0,
		located: staged?.located ?? 0,
		placedBy: counts,
		suppressed: suppressed.count,
		osmDuplicates: duplicates.size,
	};
}

type Returned = { id: number; inserted: boolean }[];

const split = (rows: Returned) => ({
	inserted: rows.filter((row) => row.inserted).length,
	updated: rows.filter((row) => !row.inserted).length,
});

/**
 * Upserts the staged sites: at the published point at address precision (pharmacies), else at
 * the Gemeinde's centre at city precision (the hospital directory publishes no coordinates: no
 * map pin), else unlocated when placed in a Kreis only.
 */
export async function mergeDeSites(tx: TransactionSql) {
	const rows = await tx<Returned>`
		WITH src AS (
			SELECT s.*, CASE WHEN p.kind = 'commune' THEN p.centroid END AS centroid,
				md5(concat_ws('|', s.address_line, s.postcode, s.city, s.place_id,
					ST_AsText(s.location::geometry))) AS address_hash
			FROM de_sites s
			LEFT JOIN directory.places p ON p.id = s.place_id
		)
		INSERT INTO directory.sites AS s (
			source, source_key, kind, name, address_line, postcode, commune_label, country_code,
			place_id, location, geo_precision, geo_source, address_hash, phone, source_hash,
			source_seen_at
		)
		SELECT source, source_key, 'office', NULL, address_line, postcode, city, 'DE',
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
 * Upserts the staged facilities (`country = 'DE'`): the name in `last_name` (and as the source
 * name), no first name. A page's slug is set once, at creation.
 */
export async function mergeDePractitioners(tx: TransactionSql) {
	const rows = await tx<Returned>`
		INSERT INTO directory.practitioners AS p (
			country, id_scheme, national_id, first_name, last_name, first_name_source,
			last_name_source, profession_code, primary_specialty_code, listing_slug, slug,
			source_hash, source_seen_at, missing_runs, status
		)
		SELECT 'DE', r.id_scheme, r.national_id, '', r.name, '', r.name, r.profession_code, NULL,
			r.listing_slug, r.slug,
			md5(concat_ws('|', r.name, r.profession_code, r.listing_slug)),
			now(), 0, 'active'
		FROM de_people r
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
 * Upserts the activities (one per facility) and removes those the sources read no longer give;
 * a source left out of the run keeps its activities.
 */
export async function mergeDeActivities(tx: TransactionSql, sources: readonly DeSourceId[]) {
	const siteSources = sources.map((source) => DE_SOURCES[source].siteSource);
	await tx`
		CREATE TEMP TABLE run_de_activities ON COMMIT DROP AS
		SELECT a.source, a.source_key, p.id AS practitioner_id, s.id AS site_id
		FROM de_activities a
		JOIN directory.practitioners p ON p.country = 'DE' AND p.id_scheme = a.id_scheme
			AND p.national_id = a.national_id
		LEFT JOIN directory.sites s ON s.source = a.source AND s.source_key = a.site_key
	`;
	await tx`ALTER TABLE run_de_activities ADD PRIMARY KEY (source, source_key)`;
	await tx`ANALYZE run_de_activities`;
	const rows = await tx<Returned>`
		INSERT INTO directory.activities AS act (
			practitioner_id, site_id, source, source_key, skill_type_code, skill_code, practice_kind,
			source_hash, source_seen_at
		)
		SELECT r.practitioner_id, r.site_id, r.source, r.source_key, NULL, NULL, 'office',
			md5(concat_ws('|', r.practitioner_id, r.site_id)), now()
		FROM run_de_activities r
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
		WHERE p.id = act.practitioner_id AND p.country = 'DE' AND p.id_scheme = ANY (${SCHEMES}::text[])
			AND act.source = ANY (${siteSources}::text[]) AND act.removed_at IS NULL
			AND NOT EXISTS (
				SELECT 1 FROM run_de_activities r WHERE r.source = act.source AND r.source_key = act.source_key
			)
		RETURNING act.id
	`;
	return { ...split(rows), removed: removed.length };
}

/**
 * Replaces the qualifications of the facilities whose set changed (hash compare, as in the
 * other markets).
 */
export async function mergeDeQualifications(tx: TransactionSql) {
	await tx`
		CREATE TEMP TABLE run_de_quals ON COMMIT DROP AS
		SELECT DISTINCT ON (p.id, q.source, q.code) p.id AS practitioner_id, q.source, q.code, q.label
		FROM de_quals q
		JOIN directory.practitioners p ON p.country = 'DE' AND p.id_scheme = q.id_scheme
			AND p.national_id = q.national_id
		ORDER BY p.id, q.source, q.code, q.label
	`;
	await tx`ANALYZE run_de_quals`;
	await tx`
		CREATE TEMP TABLE run_de_qual_changes ON COMMIT DROP AS
		SELECT p.id AS practitioner_id, h.hash
		FROM directory.practitioners p
		JOIN de_people r ON p.country = 'DE' AND p.id_scheme = r.id_scheme
			AND p.national_id = r.national_id
		LEFT JOIN (
			SELECT practitioner_id,
				md5(string_agg(concat_ws('|', source, 'S', code, label), ',' ORDER BY source, code)) AS hash
			FROM run_de_quals
			GROUP BY practitioner_id
		) h ON h.practitioner_id = p.id
		WHERE p.qualifications_hash IS DISTINCT FROM h.hash
	`;
	await tx`ANALYZE run_de_qual_changes`;
	await tx`
		DELETE FROM directory.practitioner_qualifications q
		USING run_de_qual_changes c
		WHERE q.practitioner_id = c.practitioner_id
	`;
	const inserted = await tx`
		INSERT INTO directory.practitioner_qualifications (practitioner_id, source, type_code, code, label)
		SELECT q.practitioner_id, q.source, 'S', q.code, q.label
		FROM run_de_quals q
		JOIN run_de_qual_changes c ON c.practitioner_id = q.practitioner_id
	`;
	const changed = await tx`
		UPDATE directory.practitioners p SET qualifications_hash = c.hash, updated_at = now()
		FROM run_de_qual_changes c
		WHERE p.id = c.practitioner_id
	`;
	return { practitionersChanged: changed.count, rows: inserted.count };
}

/**
 * How many runs in a row a facility of a source read in the run must be missing from it before
 * its page is removed. The directory of hospitals is a yearly edition: a run reads a new one only
 * once a year (an unchanged file skips the run), and the edition that no longer lists a site is
 * the statistical offices' own count, so one absence removes it. The pharmacy, care-home and
 * hospice lists change as the authorities update them: two absences, as in the other markets.
 */
export const DE_MISSING_RUNS: Readonly<Record<DeSourceId, number>> = {
	khv: 1,
	rhv: 1,
	"apo-th": 2,
	"apo-bb": 2,
	"apo-be": 2,
	"pfl-nw": 2,
	"pfl-be": 2,
	"hos-be": 2,
	"pfl-bb": 2,
	"pfl-hh": 2,
	"pfl-th": 2,
	"hos-th": 2,
	osm: 2,
};

/**
 * Absences: a facility of a source read in this run and missing from it is counted missing, and
 * removed after `DE_MISSING_RUNS` runs in a row (an owner-claimed page is kept and counted for
 * review). The facilities of a source left out of the run are not counted missing.
 */
export async function markDeMissing(tx: TransactionSql, sources: readonly DeSourceId[]) {
	const schemes = sources.map((source) => DE_SOURCES[source].scheme);
	await tx`
		UPDATE directory.practitioners p SET missing_runs = 0, updated_at = now()
		WHERE p.country = 'DE' AND p.missing_runs > 0
			AND EXISTS (
				SELECT 1 FROM de_people r WHERE r.id_scheme = p.id_scheme AND r.national_id = p.national_id
			)
	`;
	const missing = await tx`
		UPDATE directory.practitioners p SET missing_runs = p.missing_runs + 1, updated_at = now()
		WHERE p.country = 'DE' AND p.id_scheme = ANY (${schemes}::text[]) AND p.status = 'active'
			AND NOT EXISTS (
				SELECT 1 FROM de_people r WHERE r.id_scheme = p.id_scheme AND r.national_id = p.national_id
			)
	`;
	let removed = 0;
	for (const source of sources) {
		const result = await tx`
			UPDATE directory.practitioners SET status = 'removed', removed_at = now(), indexable = false,
				updated_at = now()
			WHERE country = 'DE' AND id_scheme = ${DE_SOURCES[source].scheme} AND status = 'active'
				AND missing_runs >= ${DE_MISSING_RUNS[source]} AND claim_status = 'unclaimed'
		`;
		removed += result.count;
	}
	const [review] = await tx<{ count: number }[]>`
		SELECT count(*)::integer AS count FROM directory.practitioners
		WHERE country = 'DE' AND status = 'active' AND missing_runs >= 1 AND claim_status <> 'unclaimed'
	`;
	return { missing: missing.count, removed, claimedNeedingReview: review?.count ?? 0 };
}
