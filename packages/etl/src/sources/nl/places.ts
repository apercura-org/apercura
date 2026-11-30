/**
 * The Netherlands' places, from two open sources:
 * - CBS's "Gebieden in Nederland" table of the year (86247NED for 2026, StatLine's OData API,
 *   CC BY 4.0 "Bron: CBS"): every municipality (gemeente) by its four-digit code (`GM0363` →
 *   `0363`) and official name, its province (`PV27`) and its population (`Inwonertal`);
 * - PDOK's location server (`type:gemeente`, from Kadaster's administrative boundaries and the
 *   BAG, CC0 1.0): every municipality's centre (`centroide_ll`).
 *
 * Mapped onto `directory.places`: the twelve provinces are departments (`20` Groningen … `31`
 * Limburg, CBS's code without `PV`), every municipality a commune of its province, with its
 * population and centre; its slug is its name (`amsterdam`, `s-gravenhage`, `sudwest-fryslan`),
 * unique within its province. No postcode list is kept: a postcode is found by the places of care
 * at it, whose addresses give it (`sites_postcode_place_idx`). Run once, then each year when CBS
 * publishes the next table (`etl:places --country nl`, `ETL_NL_PLACES_TABLE`).
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { slugify } from "@apercura/core";
import { NL_PROVINCES, nlProvinceOfCode } from "@apercura/core/country";
import type { Sql, TransactionSql } from "../../lib/db";
import { fetchJson } from "../../lib/files";
import { type ExistingPlace, type PlaceRow, type PlacesStats, writePlaces } from "../../lib/places";
import { type NlLocation, type PdokDoc, pointOf } from "./locate";
import { clean, nameKey } from "./text";

/** File names in `--source-dir`. */
export const NL_PLACE_FILES = { cbs: "cbs-gebieden.json", centres: "pdok-gemeenten.json" } as const;

/** CBS's table of the year's areas, "Gebieden in Nederland 2026" (`ETL_NL_PLACES_TABLE`). */
export const DEFAULT_NL_PLACES_TABLE = "86247NED";

/** StatLine's OData API: the table's rows, the municipalities' columns only. */
export const cbsTableUrl = (table: string) =>
	`https://opendata.cbs.nl/ODataApi/odata/${encodeURIComponent(table)}/TypedDataSet?$format=json&$select=RegioS,Naam_2,Code_28,Inwonertal_56`;

export type NlMunicipality = {
	/** CBS's four-digit code (`0363`). */
	code: string;
	/** Its official name (`Amsterdam`, `'s-Gravenhage`, `Súdwest-Fryslân`). */
	name: string;
	/** The province's code (`27`). */
	province: string;
	population: number | null;
	longitude: number | null;
	latitude: number | null;
};

export type NlPlaceSources = { municipalities: NlMunicipality[] };

type CbsRow = { RegioS?: string; Naam_2?: string; Code_28?: string; Inwonertal_56?: number | null };

/**
 * Joins CBS's table (`{ value: [...] }`) and the location server's municipalities (an array of
 * its documents) into the municipalities. Throws when CBS's table holds none.
 */
export function parseNlPlaceSources(cbs: unknown, centres: readonly PdokDoc[]): NlPlaceSources {
	const rows = (cbs as { value?: CbsRow[] } | null)?.value;
	if (!Array.isArray(rows)) throw new Error("not CBS's table of areas: no rows");
	const points = new Map<string, { longitude: number; latitude: number }>();
	for (const doc of centres) {
		const point = pointOf(doc.centroide_ll);
		if (point && /^\d{4}$/.test(doc.gemeentecode ?? "")) points.set(doc.gemeentecode ?? "", point);
	}
	const municipalities: NlMunicipality[] = [];
	for (const row of rows) {
		const code = /^GM(\d{4})$/.exec(clean(row.RegioS))?.[1];
		const province = nlProvinceOfCode(clean(row.Code_28));
		const name = clean(row.Naam_2);
		if (!code || !province || !name) continue;
		const point = points.get(code);
		municipalities.push({
			code,
			name,
			province,
			population:
				typeof row.Inwonertal_56 === "number" && Number.isFinite(row.Inwonertal_56)
					? row.Inwonertal_56
					: null,
			longitude: point?.longitude ?? null,
			latitude: point?.latitude ?? null,
		});
	}
	if (municipalities.length === 0) throw new Error("not CBS's table of areas: no municipality");
	return { municipalities };
}

/**
 * The place rows of the Netherlands. Existing slugs are kept; a renamed place gets a new slug and
 * keeps the old one as an alias, as in the other markets. A province's slug is its name
 * (`noord-holland`, `fryslan`); a municipality's its name, unique within its province (`-{code}`
 * on a collision).
 */
export function buildNlPlaceRows(sources: NlPlaceSources, existing: ExistingPlace[]): PlaceRow[] {
	const existingByKey = new Map(existing.map((place) => [`${place.kind}:${place.code}`, place]));
	const keep = (kind: PlaceRow["kind"], code: string, name: string, fresh: () => string) => {
		const known = existingByKey.get(`${kind}:${code}`);
		if (known && known.name === name) return { slug: known.slug, previous: null };
		const slug = fresh();
		return { slug, previous: known && known.slug !== slug ? known.slug : null };
	};
	const taken = new Map<string, Set<string>>();
	for (const place of existing) {
		if (place.kind !== "commune") continue;
		const set = taken.get(place.departmentCode ?? "") ?? new Set<string>();
		set.add(place.slug);
		taken.set(place.departmentCode ?? "", set);
	}
	const base = {
		region_code: null,
		parent_kind: null,
		parent_code: null,
		longitude: null,
		latitude: null,
		population: null,
		postcodes: [] as string[],
	};
	const rows: PlaceRow[] = [];
	const populations = new Map<string, number>();
	for (const unit of sources.municipalities) {
		populations.set(unit.province, (populations.get(unit.province) ?? 0) + (unit.population ?? 0));
	}
	for (const [code, name] of Object.entries(NL_PROVINCES)) {
		const { slug, previous } = keep("department", code, name, () => slugify(name));
		rows.push({
			...base,
			kind: "department",
			code,
			name,
			slug,
			department_code: code,
			population: populations.get(code) || null,
			previous_slug: previous,
		});
	}
	for (const unit of [...sources.municipalities].sort((a, b) => a.code.localeCompare(b.code))) {
		const { slug, previous } = keep("commune", unit.code, unit.name, () => {
			const set = taken.get(unit.province) ?? new Set<string>();
			taken.set(unit.province, set);
			const fresh = slugify(unit.name) || unit.code;
			const slug = set.has(fresh) ? `${fresh}-${unit.code}` : fresh;
			set.add(slug);
			return slug;
		});
		rows.push({
			...base,
			kind: "commune",
			code: unit.code,
			name: unit.name,
			slug,
			department_code: unit.province,
			parent_kind: "department",
			parent_code: unit.province,
			longitude: unit.longitude,
			latitude: unit.latitude,
			population: unit.population,
			previous_slug: previous,
		});
	}
	return rows;
}

/** Upserts the Netherlands' places (country `NL`); no other market's are read or touched. */
export async function importNlPlaces(
	sql: Sql,
	sources: NlPlaceSources,
	runId: number,
): Promise<PlacesStats & { located: number }> {
	const stats = await writePlaces(
		sql,
		"NL",
		(existing) => buildNlPlaceRows(sources, existing),
		runId,
		{ regions: 0, communes: sources.municipalities.length, arrondissements: 0 },
	);
	return {
		...stats,
		located: sources.municipalities.filter((unit) => unit.longitude !== null).length,
	};
}

/** Reads both files from `--source-dir`. */
export async function readNlPlaceSources(dir: string): Promise<NlPlaceSources> {
	return parseNlPlaceSources(
		JSON.parse(await readFile(join(dir, NL_PLACE_FILES.cbs), "utf8")),
		JSON.parse(await readFile(join(dir, NL_PLACE_FILES.centres), "utf8")) as PdokDoc[],
	);
}

/**
 * Downloads CBS's table and the location server's municipalities (four pages of a hundred) to
 * `dir`, then reads them.
 */
export async function fetchNlPlaceSources(
	urls: { table: string; pdok: string },
	dir: string,
): Promise<NlPlaceSources> {
	const cbs = await fetchJson<unknown>(cbsTableUrl(urls.table));
	const centres: PdokDoc[] = [];
	for (let start = 0; start < 1_000; start += 100) {
		const url = new URL(urls.pdok);
		url.searchParams.set("q", "*:*");
		url.searchParams.set("fq", "type:gemeente");
		url.searchParams.set("fl", "gemeentecode,gemeentenaam,centroide_ll");
		url.searchParams.set("rows", "100");
		url.searchParams.set("start", String(start));
		const page = await fetchJson<{ response?: { docs?: PdokDoc[]; numFound?: number } }>(
			url.toString(),
		);
		const docs = page.response?.docs ?? [];
		centres.push(...docs);
		if (docs.length < 100 || centres.length >= (page.response?.numFound ?? 0)) break;
	}
	await writeFile(join(dir, NL_PLACE_FILES.cbs), JSON.stringify(cbs));
	await writeFile(join(dir, NL_PLACE_FILES.centres), JSON.stringify(centres));
	return parseNlPlaceSources(cbs, centres);
}

// ---------------------------------------------------------------------------
// Placing a place of care
// ---------------------------------------------------------------------------

export type NlPlace = {
	id: number;
	code: string;
	name: string;
	provinceCode: string;
	longitude: number | null;
	latitude: number | null;
};

export type NlPlaceIndex = {
	byCode: Map<string, NlPlace>;
	/** Municipalities by their name's key (`s gravenhage`), several when the name is shared. */
	byName: Map<string, NlPlace[]>;
};

export function buildNlPlaceIndex(places: readonly NlPlace[]): NlPlaceIndex {
	const index: NlPlaceIndex = { byCode: new Map(), byName: new Map() };
	for (const place of places) {
		index.byCode.set(place.code, place);
		const key = nameKey(place.name);
		index.byName.set(key, [...(index.byName.get(key) ?? []), place]);
	}
	return index;
}

/** Builds the index of the Netherlands' municipalities the places of care are placed in. */
export async function loadNlPlaceIndex(sql: Sql | TransactionSql): Promise<NlPlaceIndex> {
	const places = await sql<NlPlace[]>`
		SELECT id, code, name, department_code AS "provinceCode",
			ST_X(centroid::geometry) AS longitude, ST_Y(centroid::geometry) AS latitude
		FROM directory.places
		WHERE country = 'NL' AND kind = 'commune' AND removed_at IS NULL
	`;
	return buildNlPlaceIndex(places);
}

export type NlPlacement = {
	place: NlPlace;
	/** How the municipality was told: by the BAG's answer, or by the town the list names. */
	placedBy: "address" | "town";
};

/**
 * Places a place of care in its municipality: the one the BAG names for its address or postcode,
 * else the municipality whose name is the town the list names (`Aalsmeer`, `Utrecht`), when one
 * municipality bears it. Null when neither tells it: a town that is not a municipality's name
 * (`Hellevoetsluis`, in Voorne aan Zee) needs the BAG.
 */
export function placeFacility(
	location: NlLocation | null,
	town: string,
	index: NlPlaceIndex,
): NlPlacement | null {
	const byCode = location?.municipality ? index.byCode.get(location.municipality) : undefined;
	if (byCode) return { place: byCode, placedBy: "address" };
	for (const name of [location?.town, town]) {
		const named = name ? index.byName.get(nameKey(name)) : undefined;
		if (named?.length === 1 && named[0]) return { place: named[0], placedBy: "town" };
	}
	return null;
}
