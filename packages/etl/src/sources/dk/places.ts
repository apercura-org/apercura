/**
 * Danish places from GeoNames (geonames.org, CC BY 4.0): its country extract (the regions, the
 * municipalities by their municipality code, the populated places with their points) and its
 * postal codes (each postcode's postal district, its municipality's code and its point).
 *
 * Mapped onto the kinds of `directory.places`:
 * - the regions are departments, in their shape from 1 January 2027 (`DK_REGIONS`): Region
 *   Nordjylland, Midtjylland, Syddanmark and Østdanmark, the Capital Region and Region Zealand
 *   merged into the last (`/dk/apoteker/oestdanmark`), with no region above them;
 * - the 98 municipalities (kommuner, GeoNames' second-level divisions) are communes of their
 *   region, by their three-digit municipality code (`751` Aarhus), named as `DK_MUNICIPALITIES`
 *   names them. Each carries its postcodes. Christiansø, which no municipality covers, is not one.
 *
 * Localities (the populated places, and the postal districts: Hellerup, Aarhus C) are no pages:
 * they are found by name in the search (`directory.place_names`, source `dk-places`), in their
 * municipality. With the postcodes they are kept as one document, the locator, in
 * `directory.meta` (`dk:locator`), written by the same command, which places the Medicines
 * Agency's pharmacies (`placeDkPharmacy`).
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { slugifyDa } from "@apercura/core";
import { DK_MUNICIPALITIES, DK_REGIONS, dkRegionOfGeonames } from "@apercura/core/country";
import type { Sql } from "../../lib/db";
import { downloadFile } from "../../lib/files";
import { type PlaceNameRow, type PlaceNamesStats, writePlaceNames } from "../../lib/place-names";
import { type ExistingPlace, type PlaceRow, type PlacesStats, writePlaces } from "../../lib/places";
import { readZipEntries } from "../../lib/zip";

/** GeoNames' Danish files: the country extract and the postal codes (ZIP archives). */
export const GEONAMES_DK_URLS = {
	geonames: "https://download.geonames.org/export/dump/DK.zip",
	postcodes: "https://download.geonames.org/export/zip/DK.zip",
} as const;

/** The files of `--source-dir` (the archives' `DK.txt`, unpacked, or the archives themselves). */
export const DK_PLACE_FILES = {
	geonames: "dk-geonames.txt",
	postcodes: "dk-postcodes.txt",
} as const;

/** The date the places were read (`{ "date": "YYYY-MM-DD" }`). */
export const DK_PLACES_STATE_FILE = "dk-places-state.json";

/** The key of the locator in `directory.meta`. */
export const DK_LOCATOR_KEY = "dk:locator";

/** The source of the localities' names in `directory.place_names`. */
export const DK_PLACE_NAMES_SOURCE = "dk-places";

export type DkPlaceSources = {
	/** The day the files were read (`YYYY-MM-DD`). */
	date: string;
	/** The country extract (GeoNames' `DK.txt`). */
	geonames: string;
	/** The postal codes (GeoNames' postal `DK.txt`). */
	postcodes: string;
};

export type DkLocatorMunicipality = {
	/** The municipality code (`751`). */
	code: string;
	name: string;
	/** The region's code (`1082`). */
	region: string;
	longitude: number;
	latitude: number;
	population: number | null;
};

/** A locality of the locator: a populated place, or a postcode's postal district. */
export type DkLocatorLocality = {
	name: string;
	/** Its municipality's code. */
	municipality: string;
	/** The postcode, for a postal district. */
	postcode: string | null;
	longitude: number;
	latitude: number;
};

/** What `placeDkPharmacy` reads. */
export type DkLocator = {
	date: string;
	municipalities: DkLocatorMunicipality[];
	localities: DkLocatorLocality[];
};

const round = (value: number) => Math.round(value * 1e6) / 1e6;

/**
 * The locator from GeoNames' files: the municipalities of `DK_MUNICIPALITIES` (second-level
 * divisions, by their code, in the region of their first-level code), the populated places of a
 * municipality, and every postcode with its postal district, in the municipality GeoNames gives
 * it. Throws when the files hold no municipality.
 */
export function buildDkLocator(sources: DkPlaceSources): DkLocator {
	const municipalities: DkLocatorMunicipality[] = [];
	const localities: DkLocatorLocality[] = [];
	for (const line of sources.geonames.split("\n")) {
		const fields = line.split("\t");
		if (fields.length < 15 || fields[8] !== "DK") continue;
		const latitude = Number(fields[4]);
		const longitude = Number(fields[5]);
		if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
		const name = (fields[1] ?? "").trim();
		const code = (fields[11] ?? "").trim();
		if (!DK_MUNICIPALITIES[code]) continue;
		if (fields[6] === "A" && fields[7] === "ADM2") {
			const region = dkRegionOfGeonames(fields[10]);
			if (!region || municipalities.some((unit) => unit.code === code)) continue;
			const population = Number(fields[14] ?? "");
			municipalities.push({
				code,
				name: DK_MUNICIPALITIES[code] ?? name,
				region,
				longitude: round(longitude),
				latitude: round(latitude),
				population: Number.isFinite(population) && population > 0 ? population : null,
			});
		} else if (fields[6] === "P" && name && fields[7] !== "PPLH" && fields[7] !== "PPLQ") {
			localities.push({
				name,
				municipality: code,
				postcode: null,
				longitude: round(longitude),
				latitude: round(latitude),
			});
		}
	}
	if (municipalities.length === 0) throw new Error("GeoNames DK: no municipality");
	const known = new Set(municipalities.map((unit) => unit.code));
	const placed = localities.filter((locality) => known.has(locality.municipality));
	const postal: DkLocatorLocality[] = [];
	for (const line of sources.postcodes.split("\n")) {
		const fields = line.split("\t");
		if (fields.length < 11 || fields[0] !== "DK") continue;
		const postcode = (fields[1] ?? "").trim();
		const name = (fields[2] ?? "").trim();
		const municipality = (fields[6] ?? "").trim();
		const latitude = Number(fields[9]);
		const longitude = Number(fields[10]);
		if (!/^[1-9]\d{3}$/.test(postcode) || !name || !known.has(municipality)) continue;
		if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
		postal.push({
			name,
			municipality,
			postcode,
			longitude: round(longitude),
			latitude: round(latitude),
		});
	}
	municipalities.sort((a, b) => a.code.localeCompare(b.code));
	const all = [...placed, ...postal].sort(
		(a, b) =>
			a.municipality.localeCompare(b.municipality) ||
			a.name.localeCompare(b.name, "da") ||
			(a.postcode ?? "").localeCompare(b.postcode ?? ""),
	);
	return { date: sources.date, municipalities, localities: all };
}

/** The archive's `DK.txt`, or the text itself when the file is not a ZIP archive. */
function textOf(data: Buffer): string {
	const isZip = data.length > 4 && data.readUInt32LE(0) === 0x04034b50;
	if (!isZip) return data.toString("utf8");
	const [found] = readZipEntries(data, (name) => name === "DK.txt");
	if (!found) throw new Error("GeoNames: DK.txt is not in the archive");
	return found.data.toString("utf8");
}

/** Reads the files saved in a directory (fixtures, `--source-dir`). */
export async function readDkPlaceSources(dir: string): Promise<DkPlaceSources> {
	const state = JSON.parse(await readFile(join(dir, DK_PLACES_STATE_FILE), "utf8")) as {
		date?: unknown;
	};
	if (typeof state.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(state.date)) {
		throw new Error(`${DK_PLACES_STATE_FILE}: no date`);
	}
	return {
		date: state.date,
		geonames: textOf(await readFile(join(dir, DK_PLACE_FILES.geonames))),
		postcodes: textOf(await readFile(join(dir, DK_PLACE_FILES.postcodes))),
	};
}

/** Downloads GeoNames' two Danish archives into `dir`, one after the other, then reads them. */
export async function fetchDkPlaceSources(
	dir: string,
	today: string,
	urls: { geonames: string; postcodes: string } = GEONAMES_DK_URLS,
): Promise<DkPlaceSources> {
	for (const key of ["geonames", "postcodes"] as const) {
		await downloadFile({
			key: `dk-${key}`,
			url: urls[key],
			path: join(dir, DK_PLACE_FILES[key]),
			text: false,
		});
	}
	await writeFile(join(dir, DK_PLACES_STATE_FILE), JSON.stringify({ date: today }));
	return readDkPlaceSources(dir);
}

/**
 * The place rows of Denmark. Existing slugs are kept; a renamed place gets a new slug and keeps
 * the old one as an alias, as in the other markets. A region's slug is fixed (`DK_REGIONS`); a
 * municipality's is its name's with the Danish letters spelled out (`hoeje-taastrup`), unique in
 * its region (`-{code}` on a collision).
 */
export function buildDkPlaceRows(locator: DkLocator, existing: ExistingPlace[]): PlaceRow[] {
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
	const postcodesOf = new Map<string, Set<string>>();
	for (const locality of locator.localities) {
		if (!locality.postcode) continue;
		const set = postcodesOf.get(locality.municipality) ?? new Set<string>();
		set.add(locality.postcode);
		postcodesOf.set(locality.municipality, set);
	}
	const populations = new Map<string, number>();
	for (const unit of locator.municipalities) {
		populations.set(unit.region, (populations.get(unit.region) ?? 0) + (unit.population ?? 0));
	}
	const rows: PlaceRow[] = [];
	for (const [code, region] of Object.entries(DK_REGIONS)) {
		const { slug, previous } = keep("department", code, region.name, () => region.slug);
		rows.push({
			kind: "department",
			code,
			name: region.name,
			slug,
			department_code: code,
			region_code: null,
			parent_kind: null,
			parent_code: null,
			longitude: null,
			latitude: null,
			population: populations.get(code) || null,
			postcodes: [],
			previous_slug: previous,
		});
	}
	for (const unit of locator.municipalities) {
		const { slug, previous } = keep("commune", unit.code, unit.name, () => {
			const set = taken.get(unit.region) ?? new Set<string>();
			taken.set(unit.region, set);
			const base = slugifyDa(unit.name) || unit.code;
			const fresh = set.has(base) ? `${base}-${unit.code}` : base;
			set.add(fresh);
			return fresh;
		});
		rows.push({
			kind: "commune",
			code: unit.code,
			name: unit.name,
			slug,
			department_code: unit.region,
			region_code: null,
			parent_kind: "department",
			parent_code: unit.region,
			longitude: unit.longitude,
			latitude: unit.latitude,
			population: unit.population,
			postcodes: [...(postcodesOf.get(unit.code) ?? [])].sort(),
			previous_slug: previous,
		});
	}
	return rows;
}

/**
 * The names the search finds Denmark's places by beyond their own: every locality and postal
 * district in its municipality (Hellerup in Gentofte, Aarhus C in Aarhus), and the regions
 * merged into Region Østdanmark by their former names (Region Hovedstaden, Region Sjælland).
 */
export function dkPlaceNameRows(locator: DkLocator): PlaceNameRow[] {
	const rows: PlaceNameRow[] = [
		{ kind: "department", code: "1086", name: "Region Hovedstaden", lang: "da" },
		{ kind: "department", code: "1086", name: "Region Sjælland", lang: "da" },
	];
	const names = new Map(locator.municipalities.map((unit) => [unit.code, unit.name]));
	const seen = new Set<string>();
	for (const locality of locator.localities) {
		if (names.get(locality.municipality) === locality.name) continue;
		const key = `${locality.municipality}|${locality.name}`;
		if (seen.has(key)) continue;
		seen.add(key);
		rows.push({ kind: "commune", code: locality.municipality, name: locality.name, lang: null });
	}
	return rows;
}

/**
 * Upserts Denmark's places (country `DK`), their localities' names and the locator; no other
 * market's places are read or touched. Throws when a region would be left without municipalities
 * (a broken file).
 */
export async function importDkPlaces(
	sql: Sql,
	sources: DkPlaceSources,
	runId: number,
): Promise<PlacesStats & { localities: number; postcodes: number; names: PlaceNamesStats }> {
	const locator = buildDkLocator(sources);
	const regions = new Set(locator.municipalities.map((unit) => unit.region));
	const empty = Object.keys(DK_REGIONS).filter((code) => !regions.has(code));
	if (empty.length > 0) throw new Error(`regions without municipalities: ${empty.join(", ")}`);
	const stats = await writePlaces(
		sql,
		"DK",
		(existing) => buildDkPlaceRows(locator, existing),
		runId,
		{ regions: 0, communes: locator.municipalities.length, arrondissements: 0 },
	);
	const names = await writePlaceNames(sql, "DK", DK_PLACE_NAMES_SOURCE, dkPlaceNameRows(locator));
	await sql`
		INSERT INTO directory.meta (key, value, updated_at)
		VALUES (${DK_LOCATOR_KEY}, ${JSON.stringify(locator)}, now())
		ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now()
	`;
	return {
		...stats,
		localities: locator.localities.filter((locality) => !locality.postcode).length,
		postcodes: locator.localities.filter((locality) => locality.postcode).length,
		names,
	};
}

/** The locator written by `importDkPlaces`, or null before Denmark's places are imported. */
export async function loadDkLocator(sql: Sql): Promise<DkLocator | null> {
	const [row] = await sql<{ value: string }[]>`
		SELECT value FROM directory.meta WHERE key = ${DK_LOCATOR_KEY}
	`;
	return row ? (JSON.parse(row.value) as DkLocator) : null;
}

// ---------------------------------------------------------------------------
// Placing a pharmacy
// ---------------------------------------------------------------------------

export type DkPlacementIndex = {
	municipalities: Map<string, DkLocatorMunicipality>;
	/** Each postcode's postal district. */
	byPostcode: Map<string, DkLocatorLocality>;
	/** The localities by their folded name. */
	byName: Map<string, DkLocatorLocality[]>;
};

/**
 * A postal district's or locality's name as compared: lowercase, the district's letters after
 * the town left out (`Aarhus C`, `Odense SØ`, `Vejle Øst`), `Århus` read as `Aarhus`, and the
 * part of Denmark some write after it (`Karup Jylland`, `Viby Sjælland`).
 */
export function townKey(name: string): string {
	return name
		.toLowerCase()
		.replace(/\s+(?:c|k|n|s|v|ø|nv|nø|sv|sø|øst|vest|nord|syd|jylland|sjælland|j|sj)$/u, "")
		.replace(/^å/u, "aa")
		.replace(/\s+/g, " ")
		.trim();
}

export function buildDkPlacementIndex(locator: DkLocator): DkPlacementIndex {
	const byPostcode = new Map<string, DkLocatorLocality>();
	const byName = new Map<string, DkLocatorLocality[]>();
	for (const locality of locator.localities) {
		if (locality.postcode) byPostcode.set(locality.postcode, locality);
		const key = townKey(locality.name);
		const list = byName.get(key) ?? [];
		list.push(locality);
		byName.set(key, list);
	}
	return {
		municipalities: new Map(locator.municipalities.map((unit) => [unit.code, unit])),
		byPostcode,
		byName,
	};
}

export type DkPlacement = {
	/** The municipality's code. */
	code: string;
	/** The point the pharmacy is shown at: its postcode's, else its town's. */
	longitude: number;
	latitude: number;
	/**
	 * How it was told: the municipality GeoNames gives the postcode, or (the postcode unknown) the
	 * one municipality whose localities bear the town's name.
	 */
	placedBy: "postcode" | "town";
};

/**
 * Places a pharmacy in its municipality: its postcode's, else, its postcode unknown to GeoNames,
 * the one municipality with a locality of its town's name. Null when neither tells it (a town
 * name several municipalities bear). The list gives no point: a pharmacy is shown at its postcode
 * (or town), never at its address.
 */
export function placeDkPharmacy(
	row: { postcode: string; town: string },
	index: DkPlacementIndex,
): DkPlacement | null {
	const postal = index.byPostcode.get(row.postcode);
	if (postal && index.municipalities.has(postal.municipality)) {
		return {
			code: postal.municipality,
			longitude: postal.longitude,
			latitude: postal.latitude,
			placedBy: "postcode",
		};
	}
	const candidates = (index.byName.get(townKey(row.town)) ?? []).filter((locality) =>
		index.municipalities.has(locality.municipality),
	);
	const codes = new Set(candidates.map((locality) => locality.municipality));
	const [found] = candidates;
	if (codes.size !== 1 || !found) return null;
	return {
		code: found.municipality,
		longitude: found.longitude,
		latitude: found.latitude,
		placedBy: "town",
	};
}
