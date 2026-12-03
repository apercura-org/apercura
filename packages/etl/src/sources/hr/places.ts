/**
 * Croatian places from GeoNames (geonames.org, CC BY 4.0): its country extract (the counties,
 * the towns and municipalities and the City of Zagreb's districts, the populated places with
 * their points) and its postal codes (each settlement's post office).
 *
 * Mapped onto the kinds of `directory.places`:
 * - the twenty counties (županije) and the City of Zagreb are departments, by their official code
 *   (`1`–`21`, `/hr/obiteljska-medicina/splitsko-dalmatinska`), with no region above them;
 * - the towns and municipalities (gradovi, općine; GeoNames' second-level divisions) are
 *   communes of their county, by GeoNames' code; the City of Zagreb's are its seventeen city
 *   districts (gradske četvrti), which the insurer's lists name as a practice's municipality.
 *   Each carries the postcodes of its settlements.
 *
 * Settlements (naselja) are no pages: they locate the insurer's practices (`./locate.ts`) and are
 * found by name in the search (`directory.place_names`, source `hr-places`), in their town or
 * municipality. They are kept as one document, the locator, in `directory.meta` (`hr:locator`),
 * written by the same command, with Zagreb's streets and the district of each of their house
 * numbers (`./streets.ts`, from the State Geodetic Administration's addresses and the City of
 * Zagreb's districts).
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { slugifyHr } from "@apercura/core";
import { HR_COUNTIES } from "@apercura/core/country";
import type { Sql } from "../../lib/db";
import { downloadFile } from "../../lib/files";
import { type PlaceNameRow, type PlaceNamesStats, writePlaceNames } from "../../lib/place-names";
import { type ExistingPlace, type PlaceRow, type PlacesStats, writePlaces } from "../../lib/places";
import { readZipEntries } from "../../lib/zip";
import { foldLabel } from "./names";
import {
	boxAround,
	buildHrStreets,
	HR_STREET_URLS,
	type HrRegister,
	type HrRegisterSettlement,
	type HrStreets,
	readZagrebDistricts,
} from "./streets";

/** GeoNames' Croatian files: the country extract and the postal codes (ZIP archives). */
export const GEONAMES_HR_URLS = {
	geonames: "https://download.geonames.org/export/dump/HR.zip",
	postcodes: "https://download.geonames.org/export/zip/HR.zip",
} as const;

/** Every file the places are read from: GeoNames', the register's addresses, Zagreb's districts. */
export const HR_PLACES_URLS = { ...GEONAMES_HR_URLS, ...HR_STREET_URLS } as const;

/**
 * The files of `--source-dir` (GeoNames' archives' `HR.txt`, unpacked, or the archives
 * themselves; the register's addresses and Zagreb's districts as published, ZIP archives).
 */
export const HR_PLACE_FILES = {
	geonames: "hr-geonames.txt",
	postcodes: "hr-postcodes.txt",
	addresses: "hr-dgu-addresses.zip",
	districts: "hr-zagreb-districts.zip",
} as const;

/** The date the places were read (`{ "date": "YYYY-MM-DD" }`). */
export const HR_PLACES_STATE_FILE = "hr-places-state.json";

/** The key of the locator in `directory.meta`. */
export const HR_LOCATOR_KEY = "hr:locator";

/** The source of the settlements' names in `directory.place_names`. */
export const HR_PLACE_NAMES_SOURCE = "hr-places";

/** The other names of a department people type: the City of Zagreb is "Zagreb". */
const DEPARTMENT_NAMES: Readonly<Record<string, readonly string[]>> = { "21": ["Zagreb"] };

/**
 * GeoNames' first-level codes (FIPS) to the counties' official codes. GeoNames numbers them in
 * the order of their English names (01 Bjelovar-Bilogora … 21 City of Zagreb).
 */
export const GEONAMES_COUNTY: Readonly<Record<string, string>> = {
	"01": "7",
	"02": "12",
	"03": "19",
	"04": "18",
	"05": "4",
	"06": "6",
	"07": "2",
	"08": "9",
	"09": "20",
	"10": "14",
	"11": "11",
	"12": "8",
	"13": "15",
	"14": "3",
	"15": "17",
	"16": "5",
	"17": "10",
	"18": "16",
	"19": "13",
	"20": "1",
	"21": "21",
};

/**
 * The Croatian names of Istria's bilingual towns and municipalities, which GeoNames writes with
 * their Italian name (`Umag-Umago`): the insurer's lists, and people, use the Croatian one.
 */
const BILINGUAL: Readonly<Record<string, string>> = {
	"Bale-Valle": "Bale",
	"Brtonigla-Verteneglio": "Brtonigla",
	"Fažana-Fasana": "Fažana",
	"Funtana-Fontane": "Funtana",
	"Grožnjan-Grisignana": "Grožnjan",
	"Ližnjan-Lisignano": "Ližnjan",
	"Motovun-Montona": "Motovun",
	"Novigrad-Cittanova": "Novigrad",
	"Oprtalj-Portole": "Oprtalj",
	"Tar-Vabriga-Torre Abrega": "Tar-Vabriga",
	"Umag-Umago": "Umag",
	"Višnjan-Visignano": "Višnjan",
	"Vižinada-Visinada": "Vižinada",
	"Vodnjan-Dignano": "Vodnjan",
	"Vrsar-Orsera": "Vrsar",
};

/**
 * A town's or municipality's name without its title (`Grad Split`, `Općina Gvozd`, `Town of Vis`,
 * `Rogoznica Općina`), in Croatian (`Umag-Umago` → `Umag`), with one kind of dash (`Novi Zagreb –
 * istok` → `Novi Zagreb - istok`).
 */
export function communeName(name: string): string {
	const bare = name
		.replace(/^(?:Grad|Općina|Opcina|Town of|Municipality of|City of)\s+/i, "")
		.replace(/\s+(?:Općina|Opcina)$/i, "")
		.replace(/\s+[–—]\s+/g, " - ")
		.trim();
	return BILINGUAL[bare] ?? bare;
}

export type HrPlaceSources = {
	/** The day the files were read (`YYYY-MM-DD`). */
	date: string;
	/** The country extract (GeoNames' `HR.txt`). */
	geonames: string;
	/** The postal codes (GeoNames' postal `HR.txt`). */
	postcodes: string;
	/** The register's addresses (DGU's INSPIRE archive) and Zagreb's districts (a shapefile's ZIP). */
	streets?: { addresses: Buffer; districts: Buffer };
};

/** A settlement of the locator: where a practice of the insurer's lists is put. */
export type HrLocatorSettlement = {
	name: string;
	/** The county's official code. */
	county: string;
	/** The town, municipality or city district (its GeoNames code), when known. */
	commune: string | null;
	postcodes: string[];
	longitude: number;
	latitude: number;
	population: number;
};

export type HrLocatorCommune = {
	code: string;
	name: string;
	county: string;
	longitude: number;
	latitude: number;
};

/** What `./locate.ts` reads. */
export type HrLocator = {
	date: string;
	communes: HrLocatorCommune[];
	settlements: HrLocatorSettlement[];
	/**
	 * Zagreb's streets and districts (`./streets.ts`); absent from a locator written before them,
	 * whose Zagreb practices that name only the city are put in the city as a whole.
	 */
	streets?: HrStreets;
};

/** About 2 km, in degrees: the margin around Zagreb County's settlements whose streets are kept. */
const AROUND_MARGIN = 0.02;

/**
 * Zagreb's streets and districts for a locator, from the register's addresses and the city's
 * districts (the settlements around Zagreb are Zagreb County's, code 1, as GeoNames places them),
 * and the post offices of the register's settlements.
 */
export async function buildHrLocatorStreets(
	locator: HrLocator,
	files: { addresses: Buffer; districts: Buffer },
): Promise<HrRegister> {
	const districts = readZagrebDistricts(files.districts, locator.communes);
	const around = boxAround(
		locator.settlements.filter((settlement) => settlement.county === "1"),
		AROUND_MARGIN,
	);
	return buildHrStreets(files.addresses, districts, around);
}

/** A post office's share of a settlement's addresses under which it is not the settlement's. */
const MINOR_POST_OFFICE = 0.05;

/**
 * Each settlement's post offices from the register's (#350): a settlement of the places takes the
 * post offices of the register's settlement of its name nearest it (within about 12 km), those
 * of at least 5% of its addresses (a handful of addresses filed under a neighbour's office is
 * not the settlement's), in place of GeoNames' postal file's, which gives a village the head
 * office its own office reports to (Josipdol `47300`, Ogulin's, for `47303`). A settlement the
 * register has not, or has no address with a post office of, keeps GeoNames'; so does a town of
 * several post offices whose GeoNames office is one of them. Returns how many settlements the
 * register knows and how many of them changed.
 */
export function applyRegisterPostcodes(
	locator: HrLocator,
	register: readonly HrRegisterSettlement[],
): { matched: number; changed: number } {
	const byName = new Map<string, HrRegisterSettlement[]>();
	for (const settlement of register) {
		const key = foldLabel(settlement.name);
		byName.set(key, [...(byName.get(key) ?? []), settlement]);
	}
	let matched = 0;
	let changed = 0;
	for (const settlement of locator.settlements) {
		const nearest = (byName.get(foldLabel(settlement.name)) ?? [])
			.filter((candidate) => squared(candidate, settlement) <= NEAR)
			.sort((a, b) => squared(a, settlement) - squared(b, settlement))[0];
		if (!nearest || nearest.addresses === 0) continue;
		const postcodes = Object.entries(nearest.postcodes)
			.filter(([, count]) => count >= nearest.addresses * MINOR_POST_OFFICE)
			.map(([code]) => code)
			.sort();
		if (postcodes.length === 0) continue;
		matched++;
		// A town of several post offices (Sesvete: 10360, 10361, 10040) keeps GeoNames' head office
		// when it is one of them: the settlement's post office is the street's, which the register
		// alone tells, and a page of the town is as it was.
		const own = settlement.postcodes;
		if (postcodes.length > 1 && own.length > 0 && own.every((code) => postcodes.includes(code))) {
			continue;
		}
		if (postcodes.join(",") !== settlement.postcodes.join(",")) changed++;
		settlement.postcodes = postcodes;
	}
	return { matched, changed };
}

const round = (value: number) => Math.round(value * 1e6) / 1e6;

const squared = (
	a: { longitude: number; latitude: number },
	b: { longitude: number; latitude: number },
) => {
	const dx = (a.longitude - b.longitude) * Math.cos((a.latitude * Math.PI) / 180);
	const dy = a.latitude - b.latitude;
	return dx * dx + dy * dy;
};

/** About 12 km, squared in degrees of latitude: a settlement is in the nearest commune's seat within it. */
const NEAR = 0.11 * 0.11;

/**
 * The locator from GeoNames' files: its towns, municipalities and city districts (second-level
 * divisions), and its settlements (populated places, and the postal codes' places it lacks), each
 * in a commune: its own second-level code, else the commune of the nearest settlement that has
 * one in the same county, within about 12 km. Throws when the files hold no commune.
 */
export function buildHrLocator(sources: HrPlaceSources): HrLocator {
	const communes: HrLocatorCommune[] = [];
	const settlements: HrLocatorSettlement[] = [];
	for (const line of sources.geonames.split("\n")) {
		const fields = line.split("\t");
		if (fields.length < 15 || fields[8] !== "HR") continue;
		const county = GEONAMES_COUNTY[fields[10] ?? ""];
		const latitude = Number(fields[4]);
		const longitude = Number(fields[5]);
		if (!county || !Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
		const name = (fields[1] ?? "").trim();
		const admin2 = (fields[11] ?? "").trim();
		if (fields[6] === "A" && fields[7] === "ADM2" && admin2) {
			communes.push({
				code: admin2,
				name: communeName(name),
				county,
				longitude: round(longitude),
				latitude: round(latitude),
			});
		} else if (fields[6] === "P" && name && fields[7] !== "PPLH" && fields[7] !== "PPLQ") {
			settlements.push({
				name,
				county,
				commune: admin2 || null,
				postcodes: [],
				longitude: round(longitude),
				latitude: round(latitude),
				population: Number(fields[14] ?? 0) || 0,
			});
		}
	}
	if (communes.length === 0) throw new Error("GeoNames HR: no town or municipality");
	const communeCodes = new Set(communes.map((commune) => commune.code));
	for (const settlement of settlements) {
		if (settlement.commune && !communeCodes.has(settlement.commune)) settlement.commune = null;
	}
	// Postal codes: a settlement's post office, by its name in its county; a place GeoNames'
	// extract lacks is added from the postal file.
	const byKey = new Map<string, HrLocatorSettlement[]>();
	const keyOf = (county: string, name: string) => `${county}|${foldLabel(name)}`;
	// The postal file names a place's town or municipality (`Bjelovar`): its commune, by name.
	const municipalityOf = new Map<HrLocatorSettlement, string>();
	for (const settlement of settlements) {
		const key = keyOf(settlement.county, settlement.name);
		byKey.set(key, [...(byKey.get(key) ?? []), settlement]);
	}
	for (const line of sources.postcodes.split("\n")) {
		const fields = line.split("\t");
		if (fields.length < 11 || fields[0] !== "HR") continue;
		const postcode = (fields[1] ?? "").trim();
		const name = (fields[2] ?? "").trim();
		const county = GEONAMES_COUNTY[(fields[4] ?? "").trim()];
		const latitude = Number(fields[9]);
		const longitude = Number(fields[10]);
		if (!/^[1-5]\d{4}$/.test(postcode) || !name || !county) continue;
		if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
		const point = { longitude, latitude };
		const municipality = (fields[7] ?? "").trim();
		const known = (byKey.get(keyOf(county, name)) ?? []).sort(
			(a, b) => squared(a, point) - squared(b, point),
		)[0];
		if (known && squared(known, point) <= NEAR) {
			if (!known.postcodes.includes(postcode)) known.postcodes.push(postcode);
			if (municipality && !municipalityOf.has(known)) municipalityOf.set(known, municipality);
			continue;
		}
		const added: HrLocatorSettlement = {
			name,
			county,
			commune: null,
			postcodes: [postcode],
			longitude: round(longitude),
			latitude: round(latitude),
			population: 0,
		};
		settlements.push(added);
		if (municipality) municipalityOf.set(added, municipality);
		byKey.set(keyOf(county, name), [...(byKey.get(keyOf(county, name)) ?? []), added]);
	}
	// A settlement without a commune: the commune the postal file names, else the commune of the
	// nearest settlement that has one.
	const communeByName = new Map(
		communes.map((commune) => [keyOf(commune.county, commune.name), commune.code]),
	);
	for (const [settlement, municipality] of municipalityOf) {
		if (!settlement.commune) {
			settlement.commune = communeByName.get(keyOf(settlement.county, municipality)) ?? null;
		}
	}
	const placed = settlements.filter((settlement) => settlement.commune);
	for (const settlement of settlements) {
		if (settlement.commune) continue;
		let best: HrLocatorSettlement | null = null;
		for (const other of placed) {
			if (other.county !== settlement.county) continue;
			if (!best || squared(other, settlement) < squared(best, settlement)) best = other;
		}
		if (best && squared(best, settlement) <= NEAR) settlement.commune = best.commune;
	}
	for (const settlement of settlements) settlement.postcodes.sort();
	communes.sort((a, b) => Number(a.code) - Number(b.code));
	settlements.sort(
		(a, b) =>
			Number(a.county) - Number(b.county) ||
			a.name.localeCompare(b.name, "hr") ||
			a.longitude - b.longitude,
	);
	return { date: sources.date, communes, settlements };
}

/** The archive's `HR.txt`, or the text itself when the file is not a ZIP archive. */
function textOf(data: Buffer): string {
	const isZip = data.length > 4 && data.readUInt32LE(0) === 0x04034b50;
	if (!isZip) return data.toString("utf8");
	const [found] = readZipEntries(data, (name) => name === "HR.txt");
	if (!found) throw new Error("GeoNames: HR.txt is not in the archive");
	return found.data.toString("utf8");
}

/** A file of `dir`, or null when it is not there. */
async function readIfThere(path: string): Promise<Buffer | null> {
	try {
		return await readFile(path);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw error;
	}
}

/**
 * Reads the files saved in a directory (fixtures, `--source-dir`); the register's addresses and
 * Zagreb's districts when both are there.
 */
export async function readHrPlaceSources(dir: string): Promise<HrPlaceSources> {
	const state = JSON.parse(await readFile(join(dir, HR_PLACES_STATE_FILE), "utf8")) as {
		date?: unknown;
	};
	if (typeof state.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(state.date)) {
		throw new Error(`${HR_PLACES_STATE_FILE}: no date`);
	}
	const addresses = await readIfThere(join(dir, HR_PLACE_FILES.addresses));
	const districts = await readIfThere(join(dir, HR_PLACE_FILES.districts));
	return {
		date: state.date,
		geonames: textOf(await readFile(join(dir, HR_PLACE_FILES.geonames))),
		postcodes: textOf(await readFile(join(dir, HR_PLACE_FILES.postcodes))),
		...(addresses && districts ? { streets: { addresses, districts } } : {}),
	};
}

/**
 * Downloads the places' four archives into `dir` (GeoNames' two, the register's addresses,
 * Zagreb's districts), one after the other, then reads them.
 */
export async function fetchHrPlaceSources(
	dir: string,
	today: string,
	urls: Record<keyof typeof HR_PLACE_FILES, string> = HR_PLACES_URLS,
): Promise<HrPlaceSources> {
	for (const key of ["geonames", "postcodes", "addresses", "districts"] as const) {
		await downloadFile({
			key: `hr-${key}`,
			url: urls[key],
			path: join(dir, HR_PLACE_FILES[key]),
			text: false,
		});
	}
	await writeFile(join(dir, HR_PLACES_STATE_FILE), JSON.stringify({ date: today }));
	return readHrPlaceSources(dir);
}

/**
 * The place rows of Croatia. Existing slugs are kept; a renamed place gets a new slug and keeps
 * the old one as an alias, as in France. A commune's slug is its name's, unique in its county.
 */
export function buildHrPlaceRows(locator: HrLocator, existing: ExistingPlace[]): PlaceRow[] {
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
	for (const settlement of locator.settlements) {
		if (!settlement.commune) continue;
		const set = postcodesOf.get(settlement.commune) ?? new Set<string>();
		for (const postcode of settlement.postcodes) set.add(postcode);
		postcodesOf.set(settlement.commune, set);
	}
	const rows: PlaceRow[] = [];
	for (const [code, name] of Object.entries(HR_COUNTIES)) {
		const { slug, previous } = keep("department", code, name, () => slugifyHr(name));
		rows.push({
			kind: "department",
			code,
			name,
			slug,
			department_code: code,
			region_code: null,
			parent_kind: null,
			parent_code: null,
			longitude: null,
			latitude: null,
			population: null,
			postcodes: [],
			previous_slug: previous,
		});
	}
	for (const commune of locator.communes) {
		const { slug, previous } = keep("commune", commune.code, commune.name, () => {
			const set = taken.get(commune.county) ?? new Set<string>();
			taken.set(commune.county, set);
			const base = slugifyHr(commune.name) || commune.code;
			const fresh = set.has(base) ? `${base}-${commune.code}` : base;
			set.add(fresh);
			return fresh;
		});
		rows.push({
			kind: "commune",
			code: commune.code,
			name: commune.name,
			slug,
			department_code: commune.county,
			region_code: null,
			parent_kind: "department",
			parent_code: commune.county,
			longitude: commune.longitude,
			latitude: commune.latitude,
			population: null,
			postcodes: [...(postcodesOf.get(commune.code) ?? [])].sort(),
			previous_slug: previous,
		});
	}
	return rows;
}

/**
 * The names the search finds Croatia's places by beyond their own: every settlement in its town,
 * municipality or city district (Veliki Zdenci in Grubišno Polje), and "Zagreb" for the City of
 * Zagreb.
 */
export function hrPlaceNameRows(locator: HrLocator): PlaceNameRow[] {
	const rows: PlaceNameRow[] = [];
	for (const [code, names] of Object.entries(DEPARTMENT_NAMES)) {
		for (const name of names) rows.push({ kind: "department", code, name, lang: "hr" });
	}
	for (const settlement of locator.settlements) {
		if (!settlement.commune) continue;
		rows.push({ kind: "commune", code: settlement.commune, name: settlement.name, lang: "hr" });
	}
	return rows;
}

/**
 * Upserts Croatia's places (country `HR`), their settlements' names and the locator; no other
 * market's places are read or touched. Throws when a county would be left without communes (a
 * broken file).
 */
export async function importHrPlaces(
	sql: Sql,
	sources: HrPlaceSources,
	runId: number,
): Promise<
	PlacesStats & {
		settlements: number;
		names: PlaceNamesStats;
		streets: { zagreb: number; acrossDistricts: number; around: number } | null;
		/** Settlements given the register's post offices, and how many of them changed (#350). */
		postOffices: { matched: number; changed: number } | null;
	}
> {
	const locator = buildHrLocator(sources);
	const counties = new Set(locator.communes.map((commune) => commune.county));
	const empty = Object.keys(HR_COUNTIES).filter((code) => !counties.has(code));
	if (empty.length > 0)
		throw new Error(`counties without towns or municipalities: ${empty.join(", ")}`);
	// Before anything is written: a broken archive leaves the places and the locator as they were.
	let postOffices: { matched: number; changed: number } | null = null;
	if (sources.streets) {
		const register = await buildHrLocatorStreets(locator, sources.streets);
		locator.streets = register.streets;
		postOffices = applyRegisterPostcodes(locator, register.settlements);
	}
	const stats = await writePlaces(
		sql,
		"HR",
		(existing) => buildHrPlaceRows(locator, existing),
		runId,
		{ regions: 0, communes: locator.communes.length, arrondissements: 0 },
	);
	const names = await writePlaceNames(sql, "HR", HR_PLACE_NAMES_SOURCE, hrPlaceNameRows(locator));
	await sql`
		INSERT INTO directory.meta (key, value, updated_at)
		VALUES (${HR_LOCATOR_KEY}, ${JSON.stringify(locator)}, now())
		ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now()
	`;
	// Zagreb's streets in all its settlements, those across districts, the settlements around it.
	const zagrebStreets = Object.values(locator.streets?.zagreb ?? {}).flatMap((named) =>
		Object.values(named),
	);
	const streets = locator.streets
		? {
				zagreb: zagrebStreets.length,
				acrossDistricts: zagrebStreets.filter(Array.isArray).length,
				around: Object.keys(locator.streets.around).length,
			}
		: null;
	return { ...stats, settlements: locator.settlements.length, names, streets, postOffices };
}

/** The locator written by `importHrPlaces`, or null before Croatia's places are imported. */
export async function loadHrLocator(sql: Sql): Promise<HrLocator | null> {
	const [row] = await sql<{ value: string }[]>`
		SELECT value FROM directory.meta WHERE key = ${HR_LOCATOR_KEY}
	`;
	return row ? (JSON.parse(row.value) as HrLocator) : null;
}
