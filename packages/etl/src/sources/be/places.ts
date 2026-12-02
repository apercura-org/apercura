/**
 * Belgian places from GeoNames (geonames.org, CC BY 4.0): its country extract (the provinces and
 * the Brussels-Capital Region, the 565 municipalities of 2025 with Statbel's NIS codes, and the
 * populated places with their points) and its postal codes (each postcode's localities).
 *
 * Mapped onto the kinds of `directory.places`:
 * - the ten provinces and the Brussels-Capital Region are departments, by their NIS code (`10000`
 *   Antwerpen … `04000`), named in their language (`BE_PROVINCES`), with no region above them;
 * - the municipalities (GeoNames' fourth-level divisions) are communes of their province, by their
 *   NIS code (`44021` Gent), named in their language area's language, both names in Brussels
 *   (`Ixelles / Elsene`) and German in the German-speaking Community (`beMunicipalityName`). Each
 *   carries its postcodes.
 *
 * Localities (the former municipalities, deelgemeenten and sections, and the postal localities)
 * are no pages: they place the lists' sites (`placeBeFacility`) and are found by name in the
 * search (`directory.place_names`, source `be-places`), in their municipality. They are kept as one
 * document, the locator, in `directory.meta` (`be:locator`), written by the same command.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { slugify } from "@apercura/core";
import { BE_PROVINCES, beMunicipalityName, beProvinceOfGeonames } from "@apercura/core/country";
import type { Sql } from "../../lib/db";
import { downloadFile } from "../../lib/files";
import { type PlaceNameRow, type PlaceNamesStats, writePlaceNames } from "../../lib/place-names";
import { type ExistingPlace, type PlaceRow, type PlacesStats, writePlaces } from "../../lib/places";
import { readZipEntries } from "../../lib/zip";

/** GeoNames' Belgian files: the country extract and the postal codes (ZIP archives). */
export const GEONAMES_BE_URLS = {
	geonames: "https://download.geonames.org/export/dump/BE.zip",
	postcodes: "https://download.geonames.org/export/zip/BE.zip",
} as const;

/** The files of `--source-dir` (the archives' `BE.txt`, unpacked, or the archives themselves). */
export const BE_PLACE_FILES = {
	geonames: "be-geonames.txt",
	postcodes: "be-postcodes.txt",
} as const;

/** The date the places were read (`{ "date": "YYYY-MM-DD" }`). */
export const BE_PLACES_STATE_FILE = "be-places-state.json";

/** The key of the locator in `directory.meta`. */
export const BE_LOCATOR_KEY = "be:locator";

/** The source of the localities' names in `directory.place_names`. */
export const BE_PLACE_NAMES_SOURCE = "be-places";

export type BePlaceSources = {
	/** The day the files were read (`YYYY-MM-DD`). */
	date: string;
	/** The country extract (GeoNames' `BE.txt`). */
	geonames: string;
	/** The postal codes (GeoNames' postal `BE.txt`). */
	postcodes: string;
};

export type BeLocatorMunicipality = {
	/** The NIS code (`44021`). */
	code: string;
	name: string;
	/** The province's NIS code (`40000`). */
	province: string;
	longitude: number;
	latitude: number;
	population: number | null;
};

/** A locality of the locator: a populated place, or a postcode's place, in its municipality. */
export type BeLocatorLocality = {
	name: string;
	/** Its municipality's NIS code. */
	municipality: string;
	/** The postcode, for a postal locality. */
	postcode: string | null;
	longitude: number;
	latitude: number;
};

/** What `placeBeFacility` reads. */
export type BeLocator = {
	date: string;
	municipalities: BeLocatorMunicipality[];
	localities: BeLocatorLocality[];
};

const round = (value: number) => Math.round(value * 1e6) / 1e6;

/** Squared distance in degrees of latitude, the longitude shrunk to the latitude's scale. */
export const squared = (
	a: { longitude: number; latitude: number },
	b: { longitude: number; latitude: number },
) => {
	const dx = (a.longitude - b.longitude) * Math.cos((a.latitude * Math.PI) / 180);
	const dy = a.latitude - b.latitude;
	return dx * dx + dy * dy;
};

/** About 15 km, squared in degrees of latitude: a site farther from every locality is not placed. */
const FAR = 0.135 * 0.135;

/**
 * The locator from GeoNames' files: its municipalities (fourth-level divisions, by their NIS code)
 * and its localities: the populated places with their municipality's code, and every postcode's
 * localities, each in the municipality of the nearest populated place (Belgium's are a few
 * kilometres apart, and a postcode's locality is one of them). Throws when the files hold no
 * municipality.
 */
export function buildBeLocator(sources: BePlaceSources): BeLocator {
	const municipalities: BeLocatorMunicipality[] = [];
	const localities: BeLocatorLocality[] = [];
	for (const line of sources.geonames.split("\n")) {
		const fields = line.split("\t");
		if (fields.length < 15 || fields[8] !== "BE") continue;
		const latitude = Number(fields[4]);
		const longitude = Number(fields[5]);
		if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
		const name = (fields[1] ?? "").trim();
		const code = (fields[13] ?? "").trim();
		if (fields[6] === "A" && fields[7] === "ADM4" && /^\d{5}$/.test(code)) {
			const province = beProvinceOfGeonames(fields[11]);
			if (!province) continue;
			const population = Number(fields[14] ?? "");
			municipalities.push({
				code,
				name: beMunicipalityName(code, name),
				province,
				longitude: round(longitude),
				latitude: round(latitude),
				population: Number.isFinite(population) && population > 0 ? population : null,
			});
		} else if (fields[6] === "P" && /^\d{5}$/.test(code) && name && fields[7] !== "PPLH") {
			localities.push({
				name,
				municipality: code,
				postcode: null,
				longitude: round(longitude),
				latitude: round(latitude),
			});
		}
	}
	if (municipalities.length === 0) throw new Error("GeoNames BE: no municipality");
	const known = new Set(municipalities.map((unit) => unit.code));
	const placed = localities.filter((locality) => known.has(locality.municipality));
	const postal: BeLocatorLocality[] = [];
	for (const line of sources.postcodes.split("\n")) {
		const fields = line.split("\t");
		if (fields.length < 11 || fields[0] !== "BE") continue;
		const postcode = (fields[1] ?? "").trim();
		const name = (fields[2] ?? "").trim();
		const latitude = Number(fields[9]);
		const longitude = Number(fields[10]);
		if (!/^[1-9]\d{3}$/.test(postcode) || !name) continue;
		if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
		const point = { longitude, latitude };
		let best: BeLocatorLocality | null = null;
		let bestDistance = Number.POSITIVE_INFINITY;
		for (const locality of placed) {
			const distance = squared(locality, point);
			if (distance < bestDistance) {
				best = locality;
				bestDistance = distance;
			}
		}
		if (!best || bestDistance > FAR) continue;
		postal.push({
			name,
			municipality: best.municipality,
			postcode,
			longitude: round(longitude),
			latitude: round(latitude),
		});
	}
	municipalities.sort((a, b) => a.code.localeCompare(b.code));
	const all = [...placed, ...postal].sort(
		(a, b) =>
			a.municipality.localeCompare(b.municipality) ||
			a.name.localeCompare(b.name, "fr") ||
			(a.postcode ?? "").localeCompare(b.postcode ?? ""),
	);
	return { date: sources.date, municipalities, localities: all };
}

/** The archive's `BE.txt`, or the text itself when the file is not a ZIP archive. */
function textOf(data: Buffer): string {
	const isZip = data.length > 4 && data.readUInt32LE(0) === 0x04034b50;
	if (!isZip) return data.toString("utf8");
	const [found] = readZipEntries(data, (name) => name === "BE.txt");
	if (!found) throw new Error("GeoNames: BE.txt is not in the archive");
	return found.data.toString("utf8");
}

/** Reads the files saved in a directory (fixtures, `--source-dir`). */
export async function readBePlaceSources(dir: string): Promise<BePlaceSources> {
	const state = JSON.parse(await readFile(join(dir, BE_PLACES_STATE_FILE), "utf8")) as {
		date?: unknown;
	};
	if (typeof state.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(state.date)) {
		throw new Error(`${BE_PLACES_STATE_FILE}: no date`);
	}
	return {
		date: state.date,
		geonames: textOf(await readFile(join(dir, BE_PLACE_FILES.geonames))),
		postcodes: textOf(await readFile(join(dir, BE_PLACE_FILES.postcodes))),
	};
}

/** Downloads GeoNames' two Belgian archives into `dir`, one after the other, then reads them. */
export async function fetchBePlaceSources(
	dir: string,
	today: string,
	urls: { geonames: string; postcodes: string } = GEONAMES_BE_URLS,
): Promise<BePlaceSources> {
	for (const key of ["geonames", "postcodes"] as const) {
		await downloadFile({
			key: `be-${key}`,
			url: urls[key],
			path: join(dir, BE_PLACE_FILES[key]),
			text: false,
		});
	}
	await writeFile(join(dir, BE_PLACES_STATE_FILE), JSON.stringify({ date: today }));
	return readBePlaceSources(dir);
}

/**
 * The place rows of Belgium. Existing slugs are kept; a renamed place gets a new slug and keeps the
 * old one as an alias, as in the other markets. A province's slug is fixed (`BE_PROVINCES`); a
 * municipality's is its name's, unique in its province (`-{code}` on a collision).
 */
export function buildBePlaceRows(locator: BeLocator, existing: ExistingPlace[]): PlaceRow[] {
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
		populations.set(unit.province, (populations.get(unit.province) ?? 0) + (unit.population ?? 0));
	}
	const rows: PlaceRow[] = [];
	for (const [code, province] of Object.entries(BE_PROVINCES)) {
		const { slug, previous } = keep("department", code, province.name, () => province.slug);
		rows.push({
			kind: "department",
			code,
			name: province.name,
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
			const set = taken.get(unit.province) ?? new Set<string>();
			taken.set(unit.province, set);
			const base = slugify(unit.name) || unit.code;
			const fresh = set.has(base) ? `${base}-${unit.code}` : base;
			set.add(fresh);
			return fresh;
		});
		rows.push({
			kind: "commune",
			code: unit.code,
			name: unit.name,
			slug,
			department_code: unit.province,
			region_code: null,
			parent_kind: "department",
			parent_code: unit.province,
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
 * The names the search finds Belgium's places by beyond their own: every locality in its
 * municipality (Borgerhout in Antwerpen, Laeken in Bruxelles / Brussel), and each name of a
 * Brussels municipality alone (`Ixelles`, `Elsene`).
 */
export function bePlaceNameRows(locator: BeLocator): PlaceNameRow[] {
	const rows: PlaceNameRow[] = [];
	for (const unit of locator.municipalities) {
		const names = unit.name.split(" / ");
		if (names.length < 2) continue;
		for (const [index, name] of names.entries()) {
			rows.push({ kind: "commune", code: unit.code, name, lang: index === 0 ? "fr" : "nl" });
		}
	}
	for (const [code, province] of Object.entries(BE_PROVINCES)) {
		const names = province.name.split(" / ");
		if (names.length < 2) continue;
		for (const [index, name] of names.entries()) {
			rows.push({ kind: "department", code, name, lang: index === 0 ? "fr" : "nl" });
		}
	}
	const seen = new Set<string>();
	for (const locality of locator.localities) {
		const key = `${locality.municipality}|${locality.name}`;
		if (seen.has(key)) continue;
		seen.add(key);
		rows.push({ kind: "commune", code: locality.municipality, name: locality.name, lang: null });
	}
	return rows;
}

/**
 * Upserts Belgium's places (country `BE`), their localities' names and the locator; no other
 * market's places are read or touched. Throws when a province would be left without
 * municipalities (a broken file).
 */
export async function importBePlaces(
	sql: Sql,
	sources: BePlaceSources,
	runId: number,
): Promise<PlacesStats & { localities: number; names: PlaceNamesStats }> {
	const locator = buildBeLocator(sources);
	const provinces = new Set(locator.municipalities.map((unit) => unit.province));
	const empty = Object.keys(BE_PROVINCES).filter((code) => !provinces.has(code));
	if (empty.length > 0) throw new Error(`provinces without municipalities: ${empty.join(", ")}`);
	const stats = await writePlaces(
		sql,
		"BE",
		(existing) => buildBePlaceRows(locator, existing),
		runId,
		{ regions: 0, communes: locator.municipalities.length, arrondissements: 0 },
	);
	const names = await writePlaceNames(sql, "BE", BE_PLACE_NAMES_SOURCE, bePlaceNameRows(locator));
	await sql`
		INSERT INTO directory.meta (key, value, updated_at)
		VALUES (${BE_LOCATOR_KEY}, ${JSON.stringify(locator)}, now())
		ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now()
	`;
	return { ...stats, localities: locator.localities.length, names };
}

/** The locator written by `importBePlaces`, or null before Belgium's places are imported. */
export async function loadBeLocator(sql: Sql): Promise<BeLocator | null> {
	const [row] = await sql<{ value: string }[]>`
		SELECT value FROM directory.meta WHERE key = ${BE_LOCATOR_KEY}
	`;
	return row ? (JSON.parse(row.value) as BeLocator) : null;
}

// ---------------------------------------------------------------------------
// Placing a place of care
// ---------------------------------------------------------------------------

export type BePlacementIndex = {
	municipalities: Map<string, BeLocatorMunicipality>;
	/** The municipalities of each postcode. */
	byPostcode: Map<string, Set<string>>;
	/**
	 * The municipality each town name means under a postcode: the postcode's localities and the
	 * names of its municipalities (both of a bilingual one), plain (`placeName`).
	 */
	townsByPostcode: Map<string, Map<string, string>>;
	localities: readonly BeLocatorLocality[];
};

/**
 * The names a list's town may be read as, plain, the whole first: `SAMBREVILLE (Tamines)` is
 * Sambreville or Tamines, `LEDEBERG - GENT` Ledeberg or Gent.
 */
export function townNames(town: string): string[] {
	const parts = [town, town.replace(/\(.*?\)/g, " "), ...(town.match(/\(([^)]*)\)/g) ?? [])];
	parts.push(...town.split(/\s+-\s+|\s*\/\s*/));
	return [...new Set(parts.map(placeName).filter(Boolean))];
}

/** A town's name compared with another: lower case, without accents or punctuation. */
export function placeName(value: string): string {
	return value
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.trim();
}

export function buildBePlacementIndex(locator: BeLocator): BePlacementIndex {
	const byPostcode = new Map<string, Set<string>>();
	for (const locality of locator.localities) {
		if (!locality.postcode) continue;
		const set = byPostcode.get(locality.postcode) ?? new Set<string>();
		set.add(locality.municipality);
		byPostcode.set(locality.postcode, set);
	}
	const municipalities = new Map(locator.municipalities.map((unit) => [unit.code, unit]));
	const townsByPostcode = new Map<string, Map<string, string>>();
	const name = (postcode: string, town: string, code: string) => {
		const towns = townsByPostcode.get(postcode) ?? new Map<string, string>();
		const key = placeName(town);
		// A name two municipalities of the postcode share tells neither.
		if (key) towns.set(key, towns.has(key) && towns.get(key) !== code ? "" : code);
		townsByPostcode.set(postcode, towns);
	};
	for (const locality of locator.localities) {
		if (locality.postcode) name(locality.postcode, locality.name, locality.municipality);
	}
	for (const [postcode, codes] of byPostcode) {
		for (const code of codes) {
			for (const part of (municipalities.get(code)?.name ?? "").split(" / ")) {
				name(postcode, part, code);
			}
		}
	}
	return { municipalities, byPostcode, townsByPostcode, localities: locator.localities };
}

export type BePlacement = {
	/** The municipality's NIS code. */
	code: string;
	/**
	 * How it was told: the NIS code the list gives, the postcode's only municipality, the
	 * postcode's municipality whose locality is nearest to the site's point, the postcode's
	 * municipality the list's town names (`town`), or the nearest locality's when the postcode is
	 * unknown.
	 */
	placedBy: "code" | "postcode" | "town" | "point";
};

/**
 * Places a site in its municipality: the one whose NIS code the list gives, when it is current
 * (Wallonia's lists predate the 2025 mergers); else its postcode's, when the postcode has one;
 * else, among its postcode's municipalities, the one whose locality is nearest to the site's
 * point, or, the list giving no point, the one its town names (INAMI's `Couillet`, `Bruxelles`);
 * else, the postcode unknown, the municipality of the locality nearest to the point within about
 * 15 km. Null when none of these tells it.
 */
export function placeBeFacility(
	site: {
		municipalityCode: string | null;
		postcode: string;
		town?: string | null;
		longitude: number | null;
		latitude: number | null;
	},
	index: BePlacementIndex,
): BePlacement | null {
	if (site.municipalityCode && index.municipalities.has(site.municipalityCode)) {
		return { code: site.municipalityCode, placedBy: "code" };
	}
	const candidates = index.byPostcode.get(site.postcode);
	if (candidates?.size === 1) {
		const [only] = [...candidates];
		if (only) return { code: only, placedBy: "postcode" };
	}
	if (site.longitude === null || site.latitude === null) {
		// Several municipalities share the postcode: the one the list's town names.
		const towns = index.townsByPostcode.get(site.postcode);
		const named = site.town
			? townNames(site.town)
					.map((name) => towns?.get(name))
					.find((code) => code && candidates?.has(code))
			: undefined;
		if (named) return { code: named, placedBy: "town" };
		// No point and no town tells them apart: the first by code, a choice that stays the same
		// from one run to the next.
		const first = candidates ? [...candidates][0] : undefined;
		return first ? { code: first, placedBy: "postcode" } : null;
	}
	const point = { longitude: site.longitude, latitude: site.latitude };
	let best: BeLocatorLocality | null = null;
	let bestDistance = Number.POSITIVE_INFINITY;
	for (const locality of index.localities) {
		if (candidates && !candidates.has(locality.municipality)) continue;
		const distance = squared(locality, point);
		if (distance < bestDistance) {
			best = locality;
			bestDistance = distance;
		}
	}
	if (!best || (!candidates && bestDistance > FAR)) return null;
	return { code: best.municipality, placedBy: candidates ? "postcode" : "point" };
}
