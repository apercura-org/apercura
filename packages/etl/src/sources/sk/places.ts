/**
 * Slovak places from GeoNames (geonames.org, CC BY 4.0): its country extract (the eight
 * self-governing regions, the 79 districts by their code, the municipalities by their code,
 * which are the Statistical Office's (ŠÚ SR), and the populated places with their points) and its
 * postal codes (each post office's postcode and district).
 *
 * Mapped onto the kinds of `directory.places`, as Czechia's:
 * - the eight regions (samosprávne kraje) are regions, by their NUTS 3 code (`SK032`), with no
 *   listing of their own;
 * - the 79 districts (okresy) are departments of their region, by their three-digit code (`604`
 *   Detva), named without GeoNames' "Okres" (`/sk/lekarne/detva`);
 * - every municipality (obec, mesto, and the city districts of Bratislava and Košice, which are
 *   municipalities of their own) is a commune of its district, by its six-digit code (`518263`
 *   Detva). Each carries the postcodes of the post offices of its name.
 *
 * Every region's places are imported, the six whose registers are not open yet included: a
 * search there finds the place and answers that its region is not covered yet (the regional
 * gap), never "check the spelling".
 *
 * The post offices whose name is no municipality's (`Bratislava 1`, `Zvolen 1`) and the cities of
 * Bratislava and Košice, which are no municipality but the sum of their city districts, are found
 * by name in the search (`directory.place_names`, source `sk-places`). The municipalities, the
 * postcodes and the districts' names are kept as one document, the locator, in `directory.meta`
 * (`sk:locator`), written by the same command, which places the registers' facilities
 * (`placeSkRow`).
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { slugify } from "@apercura/core";
import { SK_REGIONS } from "@apercura/core/country";
import type { Sql } from "../../lib/db";
import { downloadFile } from "../../lib/files";
import { type PlaceNameRow, type PlaceNamesStats, writePlaceNames } from "../../lib/place-names";
import { type ExistingPlace, type PlaceRow, type PlacesStats, writePlaces } from "../../lib/places";
import { readZipEntries } from "../../lib/zip";

/** GeoNames' Slovak files: the country extract and the postal codes (ZIP archives). */
export const GEONAMES_SK_URLS = {
	geonames: "https://download.geonames.org/export/dump/SK.zip",
	postcodes: "https://download.geonames.org/export/zip/SK.zip",
} as const;

/** The files of `--source-dir` (the archives' `SK.txt`, unpacked, or the archives themselves). */
export const SK_PLACE_FILES = {
	geonames: "sk-geonames.txt",
	postcodes: "sk-postcodes.txt",
} as const;

/** The date the places were read (`{ "date": "YYYY-MM-DD" }`). */
export const SK_PLACES_STATE_FILE = "sk-places-state.json";

/** The key of the locator in `directory.meta`. */
export const SK_LOCATOR_KEY = "sk:locator";

/** The source of the other names in `directory.place_names`. */
export const SK_PLACE_NAMES_SOURCE = "sk-places";

export type SkPlaceSources = {
	/** The day the files were read (`YYYY-MM-DD`). */
	date: string;
	/** The country extract (GeoNames' `SK.txt`). */
	geonames: string;
	/** The postal codes (GeoNames' postal `SK.txt`). */
	postcodes: string;
};

export type SkLocatorDistrict = {
	/** The district's code (`604`). */
	code: string;
	/** Its name without "Okres" (`Detva`, `Bratislava I`). */
	name: string;
	/** Its region's NUTS 3 code (`SK032`). */
	region: string;
};

export type SkLocatorMunicipality = {
	/** The municipality's code (`518263`). */
	code: string;
	name: string;
	/** Its district's code. */
	district: string;
	longitude: number | null;
	latitude: number | null;
	population: number | null;
	/** The postcodes of its post offices (`962 12`). */
	postcodes: string[];
};

/** A post office whose name is no municipality's (`Zvolen 1`), in the municipality it serves. */
export type SkLocatorPostOffice = {
	name: string;
	postcode: string;
	municipality: string;
};

/** What `placeSkRow` reads. */
export type SkLocator = {
	date: string;
	districts: SkLocatorDistrict[];
	municipalities: SkLocatorMunicipality[];
	postOffices: SkLocatorPostOffice[];
};

const round = (value: number) => Math.round(value * 1e6) / 1e6;

/**
 * A place name as compared: lowercase, without accents, dashes and spaces alike (`Banská
 * Bystrica`, `banska bystrica`; `Bratislava-Ružinov`, `Bratislava - Ružinov`).
 */
export function skPlaceKey(name: string): string {
	return name
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase()
		.replace(/[\s\-–—]+/g, " ")
		.trim();
}

/**
 * A district's name as GeoNames gives it, without "Okres" (`Okres Detva` → `Detva`), and with the
 * caron GeoNames writes as an acute (`Stará Ĺubovňa` → `Stará Ľubovňa`): no Slovak place name
 * starts with `Ĺ`.
 */
export function skDistrictName(raw: string): string {
	return raw
		.replace(/^okres\s+/i, "")
		.replace(/Ĺ/g, "Ľ")
		.trim();
}

/** The region of GeoNames' first-level code (`01` → `SK032`), or null. */
function regionOfGeonames(code: string): string | null {
	return Object.entries(SK_REGIONS).find(([, region]) => region.geonames === code)?.[0] ?? null;
}

/**
 * The locator from GeoNames' files: the districts (second-level divisions, by their code, in the
 * region of their first-level code), the municipalities (third-level divisions, by their code, in
 * their district), and the postcodes, each given to the municipality of its post office's name in
 * its district (`Zvolen 1` is Zvolen's). Throws when the files hold no municipality.
 */
export function buildSkLocator(sources: SkPlaceSources): SkLocator {
	const districts = new Map<string, SkLocatorDistrict>();
	const municipalities = new Map<string, SkLocatorMunicipality>();
	for (const line of sources.geonames.split("\n")) {
		const fields = line.split("\t");
		if (fields.length < 15 || fields[8] !== "SK" || fields[6] !== "A") continue;
		const name = (fields[1] ?? "").trim();
		const region = regionOfGeonames((fields[10] ?? "").trim());
		const districtCode = (fields[11] ?? "").trim();
		if (!name || !region || !/^[1-8]\d{2}$/.test(districtCode)) continue;
		if (fields[7] === "ADM2") {
			districts.set(districtCode, { code: districtCode, name: skDistrictName(name), region });
		} else if (fields[7] === "ADM3") {
			const code = (fields[12] ?? "").trim();
			if (!/^\d{6}$/.test(code) || municipalities.has(code)) continue;
			const latitude = Number(fields[4]);
			const longitude = Number(fields[5]);
			const population = Number(fields[14] ?? "");
			municipalities.set(code, {
				code,
				name,
				district: districtCode,
				longitude: Number.isFinite(longitude) ? round(longitude) : null,
				latitude: Number.isFinite(latitude) ? round(latitude) : null,
				population: Number.isFinite(population) && population > 0 ? population : null,
				postcodes: [],
			});
		}
	}
	if (municipalities.size === 0) throw new Error("GeoNames SK: no municipality");
	const known = [...municipalities.values()].filter((unit) => districts.has(unit.district));
	const byName = new Map<string, SkLocatorMunicipality>();
	const byDistrict = new Map<string, SkLocatorMunicipality[]>();
	for (const unit of known) {
		byName.set(`${unit.district}|${skPlaceKey(unit.name)}`, unit);
		byDistrict.set(unit.district, [...(byDistrict.get(unit.district) ?? []), unit]);
	}

	const postOffices: SkLocatorPostOffice[] = [];
	const seen = new Set<string>();
	for (const line of sources.postcodes.split("\n")) {
		const fields = line.split("\t");
		if (fields.length < 7 || fields[0] !== "SK") continue;
		const postcode = (fields[1] ?? "").trim();
		const name = (fields[2] ?? "").trim();
		const district = (fields[6] ?? "").trim();
		if (!/^[089]\d{2} \d{2}$/.test(postcode) || !name) continue;
		// A town's numbered post offices (`Zvolen 1`, `Bratislava 25`) are the town's; a post office
		// named after no municipality, in a district of one municipality (`Bratislava 1` in
		// Bratislava I, `Košice 1` in Košice I), is that municipality's.
		const town = name.replace(/\s+\d+$/, "");
		const alone = byDistrict.get(district);
		const unit =
			byName.get(`${district}|${skPlaceKey(town)}`) ??
			(alone?.length === 1 && town !== name ? alone[0] : undefined);
		if (unit) {
			if (!unit.postcodes.includes(postcode)) unit.postcodes.push(postcode);
			if (town !== name && !seen.has(`${unit.code}|${name}`)) {
				seen.add(`${unit.code}|${name}`);
				postOffices.push({ name, postcode, municipality: unit.code });
			}
		}
	}
	for (const unit of known) unit.postcodes.sort();
	return {
		date: sources.date,
		districts: [...districts.values()].sort((a, b) => a.code.localeCompare(b.code)),
		municipalities: known.sort((a, b) => a.code.localeCompare(b.code)),
		postOffices: postOffices.sort(
			(a, b) => a.municipality.localeCompare(b.municipality) || a.name.localeCompare(b.name, "sk"),
		),
	};
}

/** The archive's `SK.txt`, or the text itself when the file is not a ZIP archive. */
function textOf(data: Buffer): string {
	const isZip = data.length > 4 && data.readUInt32LE(0) === 0x04034b50;
	if (!isZip) return data.toString("utf8");
	const [found] = readZipEntries(data, (name) => name === "SK.txt");
	if (!found) throw new Error("GeoNames: SK.txt is not in the archive");
	return found.data.toString("utf8");
}

/** Reads the files saved in a directory (fixtures, `--source-dir`). */
export async function readSkPlaceSources(dir: string): Promise<SkPlaceSources> {
	const state = JSON.parse(await readFile(join(dir, SK_PLACES_STATE_FILE), "utf8")) as {
		date?: unknown;
	};
	if (typeof state.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(state.date)) {
		throw new Error(`${SK_PLACES_STATE_FILE}: no date`);
	}
	return {
		date: state.date,
		geonames: textOf(await readFile(join(dir, SK_PLACE_FILES.geonames))),
		postcodes: textOf(await readFile(join(dir, SK_PLACE_FILES.postcodes))),
	};
}

/** Downloads GeoNames' two Slovak archives into `dir`, one after the other, then reads them. */
export async function fetchSkPlaceSources(
	dir: string,
	today: string,
	urls: { geonames: string; postcodes: string } = GEONAMES_SK_URLS,
): Promise<SkPlaceSources> {
	for (const key of ["geonames", "postcodes"] as const) {
		await downloadFile({
			key: `sk-${key}`,
			url: urls[key],
			path: join(dir, SK_PLACE_FILES[key]),
			text: false,
		});
	}
	await writeFile(join(dir, SK_PLACES_STATE_FILE), JSON.stringify({ date: today }));
	return readSkPlaceSources(dir);
}

/**
 * The place rows of Slovakia. Existing slugs are kept; a renamed place gets a new slug and keeps
 * the old one as an alias, as in the other markets. Regions and districts share one slug space
 * (`banskobystricky-kraj`, `banska-bystrica`); a municipality's slug is unique within its
 * district (`-{code}` on a collision).
 */
export function buildSkPlaceRows(locator: SkLocator, existing: ExistingPlace[]): PlaceRow[] {
	const existingByKey = new Map(existing.map((place) => [`${place.kind}:${place.code}`, place]));
	const keep = (kind: PlaceRow["kind"], code: string, name: string, fresh: () => string) => {
		const known = existingByKey.get(`${kind}:${code}`);
		if (known && known.name === name) return { slug: known.slug, previous: null };
		const slug = fresh();
		return { slug, previous: known && known.slug !== slug ? known.slug : null };
	};
	const topTaken = new Set<string>();
	const localTaken = new Map<string, Set<string>>();
	for (const place of existing) {
		if (place.kind === "region" || place.kind === "department") topTaken.add(place.slug);
		else {
			const set = localTaken.get(place.departmentCode ?? "") ?? new Set<string>();
			set.add(place.slug);
			localTaken.set(place.departmentCode ?? "", set);
		}
	}
	const topSlug = (kind: PlaceRow["kind"], code: string, name: string, base: string) =>
		keep(kind, code, name, () => {
			const slug = topTaken.has(base) ? `${base}-${code.toLowerCase()}` : base;
			topTaken.add(slug);
			return slug;
		});
	const populations = new Map<string, number>();
	const regionPopulations = new Map<string, number>();
	const districtRegion = new Map(locator.districts.map((d) => [d.code, d.region]));
	for (const unit of locator.municipalities) {
		const people = unit.population ?? 0;
		populations.set(unit.district, (populations.get(unit.district) ?? 0) + people);
		const region = districtRegion.get(unit.district);
		if (region) regionPopulations.set(region, (regionPopulations.get(region) ?? 0) + people);
	}
	// A district's point is its namesake town's (`Detva` in Okres Detva), else its largest one's.
	const districtNames = new Map(locator.districts.map((d) => [d.code, skPlaceKey(d.name)]));
	const seats = new Map<string, SkLocatorMunicipality>();
	const rank = (unit: SkLocatorMunicipality) =>
		(skPlaceKey(unit.name) === districtNames.get(unit.district) ? 1e9 : 0) + (unit.population ?? 0);
	for (const unit of locator.municipalities) {
		const current = seats.get(unit.district);
		if (!current || rank(unit) > rank(current)) seats.set(unit.district, unit);
	}

	const rows: PlaceRow[] = [];
	for (const [code, region] of Object.entries(SK_REGIONS)) {
		const { slug, previous } = topSlug("region", code, region.name, region.slug);
		rows.push({
			kind: "region",
			code,
			name: region.name,
			slug,
			department_code: null,
			region_code: code,
			parent_kind: null,
			parent_code: null,
			longitude: null,
			latitude: null,
			population: regionPopulations.get(code) || null,
			postcodes: [],
			previous_slug: previous,
		});
	}
	for (const district of locator.districts) {
		const base = slugify(district.name) || district.code;
		const { slug, previous } = topSlug("department", district.code, district.name, base);
		const seat = seats.get(district.code);
		rows.push({
			kind: "department",
			code: district.code,
			name: district.name,
			slug,
			department_code: district.code,
			region_code: district.region,
			parent_kind: "region",
			parent_code: district.region,
			longitude: seat?.longitude ?? null,
			latitude: seat?.latitude ?? null,
			population: populations.get(district.code) || null,
			postcodes: [],
			previous_slug: previous,
		});
	}
	for (const unit of locator.municipalities) {
		const region = districtRegion.get(unit.district);
		if (!region) continue;
		const { slug, previous } = keep("commune", unit.code, unit.name, () => {
			const set = localTaken.get(unit.district) ?? new Set<string>();
			localTaken.set(unit.district, set);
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
			department_code: unit.district,
			region_code: region,
			parent_kind: "department",
			parent_code: unit.district,
			longitude: unit.longitude,
			latitude: unit.latitude,
			population: unit.population,
			postcodes: unit.postcodes,
			previous_slug: previous,
		});
	}
	return rows;
}

/**
 * The names the search finds Slovakia's places by beyond their own: a numbered post office in
 * its town (`Zvolen 1`), and the cities of Bratislava and Košice, no municipality of their own
 * but the sum of their city districts, in their first district (Bratislava I, Košice I: the old
 * towns), so that a search for either answers there.
 */
export function skPlaceNameRows(locator: SkLocator): PlaceNameRow[] {
	const rows: PlaceNameRow[] = [];
	const districts = new Set(locator.districts.map((district) => district.code));
	if (districts.has("101"))
		rows.push({ kind: "department", code: "101", name: "Bratislava", lang: "sk" });
	if (districts.has("802"))
		rows.push({ kind: "department", code: "802", name: "Košice", lang: "sk" });
	const seen = new Set<string>();
	for (const office of locator.postOffices) {
		const key = `${office.municipality}|${office.name}`;
		if (seen.has(key)) continue;
		seen.add(key);
		rows.push({ kind: "commune", code: office.municipality, name: office.name, lang: "sk" });
	}
	return rows;
}

/**
 * Upserts Slovakia's places (country `SK`), their other names and the locator; no other market's
 * places are read or touched. Throws when a region would be left without districts, or a district
 * without municipalities (a broken file).
 */
export async function importSkPlaces(
	sql: Sql,
	sources: SkPlaceSources,
	runId: number,
): Promise<PlacesStats & { postcodes: number; names: PlaceNamesStats }> {
	const locator = buildSkLocator(sources);
	const regions = new Set(locator.districts.map((district) => district.region));
	const empty = Object.keys(SK_REGIONS).filter((code) => !regions.has(code));
	if (empty.length > 0) throw new Error(`regions without districts: ${empty.join(", ")}`);
	const peopled = new Set(locator.municipalities.map((unit) => unit.district));
	const bare = locator.districts.filter((district) => !peopled.has(district.code));
	if (bare.length > 0) {
		throw new Error(`districts without municipalities: ${bare.map((d) => d.code).join(", ")}`);
	}
	const stats = await writePlaces(
		sql,
		"SK",
		(existing) => buildSkPlaceRows(locator, existing),
		runId,
		{
			regions: Object.keys(SK_REGIONS).length,
			communes: locator.municipalities.length,
			arrondissements: 0,
		},
	);
	const names = await writePlaceNames(sql, "SK", SK_PLACE_NAMES_SOURCE, skPlaceNameRows(locator));
	await sql`
		INSERT INTO directory.meta (key, value, updated_at)
		VALUES (${SK_LOCATOR_KEY}, ${JSON.stringify(locator)}, now())
		ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now()
	`;
	return {
		...stats,
		postcodes: new Set(locator.municipalities.flatMap((unit) => unit.postcodes)).size,
		names,
	};
}

/** The locator written by `importSkPlaces`, or null before Slovakia's places are imported. */
export async function loadSkLocator(sql: Sql): Promise<SkLocator | null> {
	const [row] = await sql<{ value: string }[]>`
		SELECT value FROM directory.meta WHERE key = ${SK_LOCATOR_KEY}
	`;
	return row ? (JSON.parse(row.value) as SkLocator) : null;
}

// ---------------------------------------------------------------------------
// Placing a facility
// ---------------------------------------------------------------------------

export type SkPlacementIndex = {
	municipalities: Map<string, SkLocatorMunicipality>;
	districts: Map<string, SkLocatorDistrict>;
	/** The municipalities by `{district name key}|{name key}`. */
	byName: Map<string, SkLocatorMunicipality>;
	/** The municipalities of a postcode (one, or several sharing a post office). */
	byPostcode: Map<string, SkLocatorMunicipality[]>;
};

export function buildSkPlacementIndex(locator: SkLocator): SkPlacementIndex {
	const districts = new Map(locator.districts.map((district) => [district.code, district]));
	const byName = new Map<string, SkLocatorMunicipality>();
	const byPostcode = new Map<string, SkLocatorMunicipality[]>();
	for (const unit of locator.municipalities) {
		const district = districts.get(unit.district);
		if (!district) continue;
		byName.set(`${skPlaceKey(district.name)}|${skPlaceKey(unit.name)}`, unit);
		for (const postcode of unit.postcodes) {
			byPostcode.set(postcode, [...(byPostcode.get(postcode) ?? []), unit]);
		}
	}
	return {
		municipalities: new Map(locator.municipalities.map((unit) => [unit.code, unit])),
		districts,
		byName,
		byPostcode,
	};
}

export type SkPlacement = {
	/** The municipality's code. */
	code: string;
	/** Its district's code and its region's NUTS 3 code. */
	district: string;
	region: string;
	/** The municipality's point, where the layer gives none. */
	longitude: number | null;
	latitude: number | null;
	/**
	 * How it was told: the municipality code the layer gives, the municipality of that name in the
	 * layer's district, or (neither known) the one municipality of the postcode.
	 */
	placedBy: "code" | "name" | "postcode";
};

/**
 * Places a facility in its municipality: by the code the layer gives (the Banská Bystrica
 * region's facilities), else by its municipality's name in its district (`Galanta` in Okres
 * Galanta), else by its postcode when one municipality has it. Null when none tells it.
 */
export function placeSkRow(
	row: {
		municipalityCode: string | null;
		municipality: string;
		district: string;
		postcode: string | null;
	},
	index: SkPlacementIndex,
): SkPlacement | null {
	const found = (unit: SkLocatorMunicipality | undefined, placedBy: SkPlacement["placedBy"]) => {
		const district = unit ? index.districts.get(unit.district) : undefined;
		if (!unit || !district) return null;
		return {
			code: unit.code,
			district: district.code,
			region: district.region,
			longitude: unit.longitude,
			latitude: unit.latitude,
			placedBy,
		};
	};
	if (row.municipalityCode) {
		const placed = found(index.municipalities.get(row.municipalityCode), "code");
		if (placed) return placed;
	}
	const byName = found(
		index.byName.get(`${skPlaceKey(row.district)}|${skPlaceKey(row.municipality)}`),
		"name",
	);
	if (byName) return byName;
	const candidates = row.postcode ? (index.byPostcode.get(row.postcode) ?? []) : [];
	return candidates.length === 1 ? found(candidates[0], "postcode") : null;
}
