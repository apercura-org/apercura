/**
 * Icelandic places from GeoNames (geonames.org, CC BY 4.0): its country extract (the
 * municipalities by their National Registry code, the populated places with their points) and
 * its postal codes (each postcode's post town and point; GeoNames gives them no municipality).
 *
 * Mapped onto the kinds of `directory.places`:
 * - the eight regions (landshlutar) are departments (`IS_REGIONS`, `/is/lyfjabudir/nordurland-eystra`),
 *   with no region above them;
 * - the 62 municipalities (sveitarfélög, GeoNames' second-level divisions) are communes of their
 *   region, by their four-digit code (`6000` Akureyri), named as `IS_MUNICIPALITIES` names them;
 *   a municipality merged into another since GeoNames drew it is read as the survivor
 *   (`IS_MERGED_MUNICIPALITIES`). Each carries its postcodes.
 *
 * A postcode's municipality is that of the populated place at its point: GeoNames puts a postcode
 * at its town (`640` at Húsavík, in Norðurþing), so the place found within `POSTCODE_RADIUS_KM`
 * tells it; a postcode of a rural area, whose point lies at no town, is left without one, and a
 * place there is placed by its town's name instead.
 *
 * Localities (the populated places, and the post towns: Selfoss, Húsavík, Egilsstaðir) are no
 * pages: they are found by name in the search (`directory.place_names`, source `is-places`), in
 * their municipality. With the postcodes they are kept as one document, the locator, in
 * `directory.meta` (`is:locator`), written by the same command, which places the agency's
 * pharmacies and medical centres (`placeIsPlace`).
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { slugifyIs } from "@apercura/core";
import {
	IS_MERGED_MUNICIPALITIES,
	IS_MUNICIPALITIES,
	IS_REGIONS,
	isMunicipalityOf,
	isPostTownNominative,
	isRegionOfMunicipality,
} from "@apercura/core/country";
import type { Sql } from "../../lib/db";
import { downloadFile } from "../../lib/files";
import { type PlaceNameRow, type PlaceNamesStats, writePlaceNames } from "../../lib/place-names";
import { type ExistingPlace, type PlaceRow, type PlacesStats, writePlaces } from "../../lib/places";
import { readZipEntries } from "../../lib/zip";

/** GeoNames' Icelandic files: the country extract and the postal codes (ZIP archives). */
export const GEONAMES_IS_URLS = {
	geonames: "https://download.geonames.org/export/dump/IS.zip",
	postcodes: "https://download.geonames.org/export/zip/IS.zip",
} as const;

/** The files of `--source-dir` (the archives' `IS.txt`, unpacked, or the archives themselves). */
export const IS_PLACE_FILES = {
	geonames: "is-geonames.txt",
	postcodes: "is-postcodes.txt",
} as const;

/** The date the places were read (`{ "date": "YYYY-MM-DD" }`). */
export const IS_PLACES_STATE_FILE = "is-places-state.json";

/** The key of the locator in `directory.meta`. */
export const IS_LOCATOR_KEY = "is:locator";

/** The source of the localities' names in `directory.place_names`. */
export const IS_PLACE_NAMES_SOURCE = "is-places";

/**
 * How far from a postcode's point its town may lie (km). GeoNames puts a postcode at its town's
 * point; one whose point lies farther from every town is a rural area's, told by no town.
 */
export const POSTCODE_RADIUS_KM = 2;

export type IsPlaceSources = {
	/** The day the files were read (`YYYY-MM-DD`). */
	date: string;
	/** The country extract (GeoNames' `IS.txt`). */
	geonames: string;
	/** The postal codes (GeoNames' postal `IS.txt`). */
	postcodes: string;
};

export type IsLocatorMunicipality = {
	/** The municipality code (`6000`). */
	code: string;
	name: string;
	/** The region's code (`6`). */
	region: string;
	longitude: number;
	latitude: number;
	population: number | null;
};

/** A locality of the locator: a populated place, or a postcode's post town. */
export type IsLocatorLocality = {
	name: string;
	/** Its municipality's code. */
	municipality: string;
	/** The postcode, for a post town. */
	postcode: string | null;
	longitude: number;
	latitude: number;
};

/** What `placeIsPlace` reads. */
export type IsLocator = {
	date: string;
	municipalities: IsLocatorMunicipality[];
	localities: IsLocatorLocality[];
};

const round = (value: number) => Math.round(value * 1e6) / 1e6;

/** Distance in km between two points, close enough for a few km in Iceland. */
function distanceKm(a: { latitude: number; longitude: number }, b: typeof a): number {
	const latitude = (a.latitude - b.latitude) * 111.2;
	const longitude =
		(a.longitude - b.longitude) *
		111.2 *
		Math.cos(((a.latitude + b.latitude) / 2) * (Math.PI / 180));
	return Math.hypot(latitude, longitude);
}

/**
 * A post town as GeoNames writes it, as a page prints it: the district number after Reykjavík
 * left out (`Reykjavík - 1` → `Reykjavík`), the dative put in the nominative (`Kópavogi` →
 * `Kópavogur`), the brackets left out (`Borgarfirði (eystri)` → `Borgarfirði eystri`).
 */
export function postTownOf(name: string): string {
	const text = name
		.replace(/\s+-\s+\d+$/, "")
		.replace(/[()]/g, "")
		.replace(/\s+/g, " ")
		.trim();
	return isPostTownNominative(text);
}

/**
 * The locator from GeoNames' files: the municipalities of `IS_MUNICIPALITIES` (second-level
 * divisions, by their code, a merged one read as its survivor), the populated places of a
 * municipality, and every postcode with its post town, in the municipality of the town at its
 * point. Throws when the files hold no municipality.
 */
export function buildIsLocator(sources: IsPlaceSources): IsLocator {
	const municipalities: IsLocatorMunicipality[] = [];
	const localities: IsLocatorLocality[] = [];
	for (const line of sources.geonames.split("\n")) {
		const fields = line.split("\t");
		if (fields.length < 15 || fields[8] !== "IS") continue;
		const latitude = Number(fields[4]);
		const longitude = Number(fields[5]);
		if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
		const name = (fields[1] ?? "").trim();
		const raw = (fields[11] ?? "").trim();
		const code = isMunicipalityOf(raw);
		if (!code) continue;
		if (fields[6] === "A" && fields[7] === "ADM2") {
			// A merged municipality's division is not one of today's: its places are the survivor's.
			if (IS_MERGED_MUNICIPALITIES[raw] || municipalities.some((unit) => unit.code === code)) {
				continue;
			}
			const region = isRegionOfMunicipality(code);
			if (!region) continue;
			const population = Number(fields[14] ?? "");
			municipalities.push({
				code,
				name: IS_MUNICIPALITIES[code] ?? name,
				region,
				longitude: round(longitude),
				latitude: round(latitude),
				population: Number.isFinite(population) && population > 0 ? population : null,
			});
		} else if (fields[6] === "P" && name && !["PPLH", "PPLQ", "PPLX"].includes(fields[7] ?? "")) {
			localities.push({
				name,
				municipality: code,
				postcode: null,
				longitude: round(longitude),
				latitude: round(latitude),
			});
		}
	}
	if (municipalities.length === 0) throw new Error("GeoNames IS: no municipality");
	const known = new Set(municipalities.map((unit) => unit.code));
	const placed = localities.filter((locality) => known.has(locality.municipality));
	const postal: IsLocatorLocality[] = [];
	for (const line of sources.postcodes.split("\n")) {
		const fields = line.split("\t");
		if (fields.length < 11 || fields[0] !== "IS") continue;
		const postcode = (fields[1] ?? "").trim();
		const name = postTownOf(fields[2] ?? "");
		const latitude = Number(fields[9]);
		const longitude = Number(fields[10]);
		if (!/^[1-9]\d{2}$/.test(postcode) || !name) continue;
		if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
		const point = { latitude, longitude };
		let nearest: IsLocatorLocality | null = null;
		let best = Number.POSITIVE_INFINITY;
		for (const locality of placed) {
			const km = distanceKm(point, locality);
			if (km < best) {
				best = km;
				nearest = locality;
			}
		}
		if (!nearest || best > POSTCODE_RADIUS_KM) continue;
		postal.push({
			name,
			municipality: nearest.municipality,
			postcode,
			longitude: round(longitude),
			latitude: round(latitude),
		});
	}
	municipalities.sort((a, b) => a.code.localeCompare(b.code));
	const all = [...placed, ...postal].sort(
		(a, b) =>
			a.municipality.localeCompare(b.municipality) ||
			a.name.localeCompare(b.name, "is") ||
			(a.postcode ?? "").localeCompare(b.postcode ?? ""),
	);
	return { date: sources.date, municipalities, localities: all };
}

/** The archive's `IS.txt`, or the text itself when the file is not a ZIP archive. */
function textOf(data: Buffer): string {
	const isZip = data.length > 4 && data.readUInt32LE(0) === 0x04034b50;
	if (!isZip) return data.toString("utf8");
	const [found] = readZipEntries(data, (name) => name === "IS.txt");
	if (!found) throw new Error("GeoNames: IS.txt is not in the archive");
	return found.data.toString("utf8");
}

/** Reads the files saved in a directory (fixtures, `--source-dir`). */
export async function readIsPlaceSources(dir: string): Promise<IsPlaceSources> {
	const state = JSON.parse(await readFile(join(dir, IS_PLACES_STATE_FILE), "utf8")) as {
		date?: unknown;
	};
	if (typeof state.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(state.date)) {
		throw new Error(`${IS_PLACES_STATE_FILE}: no date`);
	}
	return {
		date: state.date,
		geonames: textOf(await readFile(join(dir, IS_PLACE_FILES.geonames))),
		postcodes: textOf(await readFile(join(dir, IS_PLACE_FILES.postcodes))),
	};
}

/** Downloads GeoNames' two Icelandic archives into `dir`, one after the other, then reads them. */
export async function fetchIsPlaceSources(
	dir: string,
	today: string,
	urls: { geonames: string; postcodes: string } = GEONAMES_IS_URLS,
): Promise<IsPlaceSources> {
	for (const key of ["geonames", "postcodes"] as const) {
		await downloadFile({
			key: `is-${key}`,
			url: urls[key],
			path: join(dir, IS_PLACE_FILES[key]),
			text: false,
		});
	}
	await writeFile(join(dir, IS_PLACES_STATE_FILE), JSON.stringify({ date: today }));
	return readIsPlaceSources(dir);
}

/**
 * The place rows of Iceland. Existing slugs are kept; a renamed place gets a new slug and keeps
 * the old one as an alias, as in the other markets. A region's slug is fixed (`IS_REGIONS`); a
 * municipality's is its name's with `þ` written `th`, `ð` `d`, `æ` `ae` and the accents dropped
 * (`thingeyjarsveit`), unique in its region (`-{code}` on a collision).
 */
export function buildIsPlaceRows(locator: IsLocator, existing: ExistingPlace[]): PlaceRow[] {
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
	for (const [code, region] of Object.entries(IS_REGIONS)) {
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
			const base = slugifyIs(unit.name) || unit.code;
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
 * The names the search finds Iceland's places by beyond their own: every locality and post town
 * in its municipality (Selfoss in Árborg, Húsavík in Norðurþing), a municipality's formal name as
 * GeoNames writes it (Reykjavíkurborg, Kópavogsbær, Sveitarfélagið Árborg), and a merged
 * municipality's name in the one that took it over (Tálknafjarðarhreppur in Vesturbyggð).
 */
export function isPlaceNameRows(locator: IsLocator, geonames: string): PlaceNameRow[] {
	const names = new Map(locator.municipalities.map((unit) => [unit.code, unit.name]));
	const rows: PlaceNameRow[] = [];
	const seen = new Set<string>();
	const add = (code: string, name: string) => {
		const text = name.replace(/\s+/g, " ").trim();
		if (!text || names.get(code) === text) return;
		const key = `${code}|${text}`;
		if (seen.has(key)) return;
		seen.add(key);
		rows.push({ kind: "commune", code, name: text, lang: null });
	};
	for (const line of geonames.split("\n")) {
		const fields = line.split("\t");
		if (fields.length < 15 || fields[8] !== "IS" || fields[6] !== "A" || fields[7] !== "ADM2") {
			continue;
		}
		const code = isMunicipalityOf(fields[11]);
		if (code && names.has(code)) add(code, fields[1] ?? "");
	}
	for (const locality of locator.localities) add(locality.municipality, locality.name);
	return rows;
}

/**
 * Upserts Iceland's places (country `IS`), their localities' names and the locator; no other
 * market's places are read or touched. Throws when a region would be left without municipalities
 * (a broken file).
 */
export async function importIsPlaces(
	sql: Sql,
	sources: IsPlaceSources,
	runId: number,
): Promise<PlacesStats & { localities: number; postcodes: number; names: PlaceNamesStats }> {
	const locator = buildIsLocator(sources);
	const regions = new Set(locator.municipalities.map((unit) => unit.region));
	const empty = Object.keys(IS_REGIONS).filter((code) => !regions.has(code));
	if (empty.length > 0) throw new Error(`regions without municipalities: ${empty.join(", ")}`);
	const stats = await writePlaces(
		sql,
		"IS",
		(existing) => buildIsPlaceRows(locator, existing),
		runId,
		{ regions: 0, communes: locator.municipalities.length, arrondissements: 0 },
	);
	const names = await writePlaceNames(
		sql,
		"IS",
		IS_PLACE_NAMES_SOURCE,
		isPlaceNameRows(locator, sources.geonames),
	);
	await sql`
		INSERT INTO directory.meta (key, value, updated_at)
		VALUES (${IS_LOCATOR_KEY}, ${JSON.stringify(locator)}, now())
		ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now()
	`;
	return {
		...stats,
		localities: locator.localities.filter((locality) => !locality.postcode).length,
		postcodes: locator.localities.filter((locality) => locality.postcode).length,
		names,
	};
}

/** The locator written by `importIsPlaces`, or null before Iceland's places are imported. */
export async function loadIsLocator(sql: Sql): Promise<IsLocator | null> {
	const [row] = await sql<{ value: string }[]>`
		SELECT value FROM directory.meta WHERE key = ${IS_LOCATOR_KEY}
	`;
	return row ? (JSON.parse(row.value) as IsLocator) : null;
}

// ---------------------------------------------------------------------------
// Placing a pharmacy or a medical centre
// ---------------------------------------------------------------------------

export type IsPlacementIndex = {
	municipalities: Map<string, IsLocatorMunicipality>;
	/** Each postcode's post town. */
	byPostcode: Map<string, IsLocatorLocality>;
	/** The localities by their folded name. */
	byName: Map<string, IsLocatorLocality[]>;
};

/** A town's name as compared: lowercase, in the nominative, spaces collapsed. */
export function townKey(name: string): string {
	return postTownOf(name).toLowerCase();
}

export function buildIsPlacementIndex(locator: IsLocator): IsPlacementIndex {
	const byPostcode = new Map<string, IsLocatorLocality>();
	const byName = new Map<string, IsLocatorLocality[]>();
	for (const locality of locator.localities) {
		if (locality.postcode) byPostcode.set(locality.postcode, locality);
		const key = townKey(locality.name);
		const list = byName.get(key) ?? [];
		list.push(locality);
		byName.set(key, list);
	}
	// A municipality is found by its own name too (`Akureyri`, `Hveragerði`).
	for (const unit of locator.municipalities) {
		const key = townKey(unit.name);
		const list = byName.get(key) ?? [];
		if (!list.some((locality) => locality.municipality === unit.code)) {
			list.push({
				name: unit.name,
				municipality: unit.code,
				postcode: null,
				longitude: unit.longitude,
				latitude: unit.latitude,
			});
		}
		byName.set(key, list);
	}
	return {
		municipalities: new Map(locator.municipalities.map((unit) => [unit.code, unit])),
		byPostcode,
		byName,
	};
}

export type IsPlacement = {
	/** The municipality's code. */
	code: string;
	/** The point the place is shown at: its postcode's, else its town's. */
	longitude: number;
	latitude: number;
	/**
	 * How it was told: the municipality of its postcode's town, or (the postcode tells none) the
	 * one municipality whose localities bear its post town's name.
	 */
	placedBy: "postcode" | "town";
};

/**
 * Places a pharmacy or a medical centre in its municipality: its postcode's, else the one
 * municipality with a locality of its post town's name. Null when neither tells it. The lists
 * give no point: a place is shown at its postcode (or town), never at its address.
 */
export function placeIsPlace(
	row: { postcode: string; town: string },
	index: IsPlacementIndex,
): IsPlacement | null {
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
