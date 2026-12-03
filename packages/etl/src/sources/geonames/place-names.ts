/**
 * Other names of the places of a market from GeoNames (geonames.org, CC BY 4.0, credited
 * "GeoNames, geonames.org"): its country extract (`<CC>.zip`, every feature with its point, its
 * administrative codes and its population) and its alternate names by language
 * (`alternatenames/<CC>.zip`). Written to `directory.place_names` (source `geonames`), where "Où ?"
 * finds a place by a name no place of its market bears.
 *
 * Only populated places are read (feature class P) that are a seat of an administrative division
 * or have 500 inhabitants or more, as GeoNames' own `cities500` extract counts them, with their
 * name and their alternate names in the languages Apercura's visitors type (`NAME_LANGUAGES`),
 * historic names left out. Each is given to a place of the market:
 *
 * - by name (`byName`: Estonia, Latvia, Lithuania, Cyprus): the place nearest to it within
 *   {@link NAME_KM} km whose name is one of its names (Narva linn for Narva, whose names include
 *   Нарва; Λεμεσός for Limassol). Estonia's places carry their kind after their name ("Narva
 *   linn"), which is compared without it;
 * - else by its administrative code (`container`): the place of that code that holds it, a
 *   Swedish municipality by the locality's second-level code (Visby, Mölnlycke and Södermalm in
 *   Gotland, Härryda and Stockholm), a Norwegian one too (Kirkenes in Sør-Varanger, Jessheim in
 *   Ullensaker), a Finnish one by its third-level code (Ivalo in Inari), a
 *   Cypriot district by its first-level code (Famagusta, whose town is outside the areas the
 *   census covers, in the district of Αμμόχωστος), a Belgian municipality by its fourth-level
 *   code, Statbel's NIS code (Borgerhout in Antwerpen), an Austrian Gemeinde and an Italian
 *   comune by their third-level code (Oberzeiring in Pölstal, Lampedusa in Lampedusa e Linosa).
 *
 * A name several localities give to different places stays with the largest when it has ten
 * times the people of the next one (Södermalm, Stockholm's district, not the hamlet of
 * Härnösand), else with every one of them, and the search asks which. Run after a market's
 * places import, whenever GeoNames is to be read again (`etl:place-names --country <cc>`).
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Sql } from "../../lib/db";
import { downloadFile } from "../../lib/files";
import { type PlaceNameRow, type PlaceNamesStats, writePlaceNames } from "../../lib/place-names";
import { readZipEntries } from "../../lib/zip";

export const GEONAMES_DUMP_URL = "https://download.geonames.org/export/dump";

/** How a market's localities are given to its places (see the module's comment). */
export type GeonamesMarket = {
	/** Given to the nearest place bearing one of their names first. */
	byName?: boolean;
	/** Else to the place of their administrative code at this level, of this kind. */
	container?: {
		admin: 1 | 2 | 3 | 4;
		kind: "department" | "commune";
		/** GeoNames' code to the place's, when they differ (Cyprus's districts). */
		codes?: Readonly<Record<string, string>>;
	};
};

/** The markets whose places take GeoNames' names, and how. */
export const GEONAMES_MARKETS: Readonly<Record<string, GeonamesMarket>> = {
	// A municipality's code (`kommunkod`, `0980`) is the locality's second-level code.
	SE: { container: { admin: 2, kind: "commune" } },
	// A municipality's code (`148`) is the locality's third-level code; the Swedish names of the
	// municipalities come from Statistics Finland (`fi-places`).
	FI: { container: { admin: 3, kind: "commune" } },
	EE: { byName: true },
	LV: { byName: true },
	LT: { byName: true },
	// GeoNames' districts (FIPS) to CYSTAT's: Famagusta, Larnaca, Nicosia, Limassol, Paphos.
	// Kyrenia (02) has no place: the census does not cover it.
	CY: {
		byName: true,
		container: {
			admin: 1,
			kind: "department",
			codes: { "01": "3", "03": "4", "04": "1", "05": "5", "06": "6" },
		},
	},
	// A municipality's CBS code (`0363`) is the locality's second-level code: Scheveningen in Den
	// Haag's ('s-Gravenhage), the Frisian names of Fryslân's towns (Ljouwert).
	NL: { container: { admin: 2, kind: "commune" } },
	// A municipality's NIS code (`11002`) is the locality's fourth-level code: Borgerhout in
	// Antwerpen, Anvers and Antwerp for Antwerpen, Luik for Liège.
	BE: { container: { admin: 4, kind: "commune" } },
	// A municipality's number (`5605`, Kartverket's `kommunenummer` since the 2024 reform) is the
	// locality's second-level code: Kirkenes in Sør-Varanger, Jessheim in Ullensaker, Sandvika in
	// Bærum.
	NO: { container: { admin: 2, kind: "commune" } },
	// A municipality's code (`518263`, the Statistical Office's) is the locality's third-level
	// code: Podbrezová's parts, the Hungarian names of the south's towns (Dunaszerdahely for
	// Dunajská Streda, Losonc for Lučenec).
	SK: { container: { admin: 3, kind: "commune" } },
	// A Gemeinde's code (Statistik Austria's Gemeindekennziffer, `62044`) is the locality's
	// third-level code: the former Gemeinden merged in 2015 and since, now localities of the new
	// one (Oberzeiring in Pölstal, #347).
	AT: { container: { admin: 3, kind: "commune" } },
	// A comune's ISTAT code (`084020`) is the locality's third-level code: the frazioni and main
	// localities of a comune named otherwise (Lampedusa in Lampedusa e Linosa, #347), the German
	// names of South Tyrol's towns (Bozen for Bolzano).
	IT: { container: { admin: 3, kind: "commune" } },
};

/** How far a locality may be from the place whose name it bears (its centre). */
export const NAME_KM = 25;

/**
 * The languages whose names are kept: those of the markets and of Apercura’s catalogs (Hungarian
 * for the south of Slovakia, whose towns have Hungarian names), and
 * Russian, Ukrainian and Belarusian, in which the Baltic cities are often written; plus the names
 * GeoNames gives no language. Codes, links and postal codes (`iata`, `link`, `post`…) are not
 * languages and are never kept.
 */
export const NAME_LANGUAGES: ReadonlySet<string> = new Set([
	"",
	"en",
	"fr",
	"de",
	"it",
	"es",
	"pl",
	"cs",
	"et",
	"lv",
	"lt",
	"fi",
	"sv",
	"nl",
	"fy",
	"no",
	"nb",
	"nn",
	"sl",
	"sk",
	"hu",
	"el",
	"tr",
	"se",
	"smn",
	"sms",
	"ru",
	"uk",
	"be",
]);

/** Feature codes of the seats of administrative divisions (kept whatever their population). */
const SEATS = /^PPL(?:A|A2|A3|A4|C|G)$/;

/** A populated place of GeoNames and its names. */
export type GeonamesLocality = {
	id: number;
	name: string;
	longitude: number;
	latitude: number;
	/** First- to fourth-level administrative codes. */
	admin: [string, string, string, string];
	population: number;
	/** Its name and alternate names, with their language (null: none given). */
	names: { name: string; lang: string | null }[];
};

/** Reads a GeoNames extract: a ZIP holding `entry`, or the text itself. */
function textOf(data: Buffer, entry: string): string {
	const isZip = data.length > 4 && data.readUInt32LE(0) === 0x04034b50;
	if (!isZip) return data.toString("utf8");
	const [found] = readZipEntries(data, (name) => name === entry);
	if (!found) throw new Error(`GeoNames: ${entry} is not in the archive`);
	return found.data.toString("utf8");
}

/** A name worth matching: letters, no figure, not an all-capitals code (`VBY`, `RIX`). */
function isNameWorthKeeping(name: string): boolean {
	const text = name.trim();
	if (text.length < 2 || text.length > 100 || /\d/.test(text)) return false;
	if (/^[A-Z]{2,5}$/.test(text)) return false;
	return /\p{L}/u.test(text);
}

/**
 * The populated places of a country extract (`<CC>.txt`, tab-separated: 0 id, 1 name,
 * 4 latitude, 5 longitude, 6 class, 7 code, 8 country, 10–13 admin1–4, 14 population) that are
 * a seat or have 500 inhabitants, with their alternate names (`alternatenames/<CC>.txt`: 1 id,
 * 2 language, 3 name, 7 historic) in `NAME_LANGUAGES`.
 */
export function parseGeonames(
	country: string,
	extract: string,
	alternateNames: string,
): GeonamesLocality[] {
	const localities = new Map<number, GeonamesLocality>();
	for (const line of extract.split("\n")) {
		const fields = line.split("\t");
		if (fields.length < 15 || fields[6] !== "P" || fields[8] !== country) continue;
		const population = Number(fields[14] ?? 0) || 0;
		if (population < 500 && !SEATS.test(fields[7] ?? "")) continue;
		const id = Number(fields[0]);
		const latitude = Number(fields[4]);
		const longitude = Number(fields[5]);
		const name = (fields[1] ?? "").trim();
		if (!Number.isInteger(id) || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
			continue;
		}
		if (!isNameWorthKeeping(name)) continue;
		localities.set(id, {
			id,
			name,
			latitude,
			longitude,
			admin: [fields[10] ?? "", fields[11] ?? "", fields[12] ?? "", fields[13] ?? ""],
			population,
			names: [{ name, lang: null }],
		});
	}
	if (localities.size === 0) throw new Error(`GeoNames ${country}: no populated place`);
	for (const line of alternateNames.split("\n")) {
		const fields = line.split("\t");
		if (fields.length < 4) continue;
		const locality = localities.get(Number(fields[1]));
		if (!locality) continue;
		const lang = (fields[2] ?? "").trim();
		const name = (fields[3] ?? "").trim();
		if (!NAME_LANGUAGES.has(lang) || fields[7] === "1" || !isNameWorthKeeping(name)) continue;
		if (locality.names.some((known) => known.name === name)) continue;
		locality.names.push({ name, lang: lang || null });
	}
	return [...localities.values()];
}

/** The files of a country in `--source-dir`: `<CC>.txt` (or `.zip`) and `<CC>-alternatenames.txt`. */
export const geonamesFiles = (country: string) => ({
	extract: `${country}.txt`,
	alternateNames: `${country}-alternatenames.txt`,
});

/** Reads a country's extract and alternate names from `--source-dir` (text or ZIP). */
export async function readGeonames(dir: string, country: string): Promise<GeonamesLocality[]> {
	const files = geonamesFiles(country);
	const read = async (name: string) =>
		readFile(join(dir, name)).catch(() => readFile(join(dir, name.replace(/\.txt$/, ".zip"))));
	return parseGeonames(
		country,
		textOf(await read(files.extract), `${country}.txt`),
		textOf(await read(files.alternateNames), `${country}.txt`),
	);
}

/** Downloads a country's extract and alternate names (a few MB each) to `dir`, and reads them. */
export async function fetchGeonames(
	dir: string,
	country: string,
	base = GEONAMES_DUMP_URL,
): Promise<GeonamesLocality[]> {
	const extract = await downloadFile({
		key: `geonames-${country}`,
		url: `${base}/${country}.zip`,
		path: join(dir, `${country}.zip`),
		text: false,
	});
	const alternateNames = await downloadFile({
		key: `geonames-${country}-alternatenames`,
		url: `${base}/alternatenames/${country}.zip`,
		path: join(dir, `${country}-alternatenames.zip`),
		text: false,
	});
	return parseGeonames(
		country,
		textOf(await readFile(extract.path), `${country}.txt`),
		textOf(await readFile(alternateNames.path), `${country}.txt`),
	);
}

/** A place a locality is given to. */
type Target = { kind: PlaceNameRow["kind"]; code: string };

/**
 * The place each locality is given to (see the module's comment), by locality id: one query for
 * the names (the nearest place bearing one, within `NAME_KM`), the codes read in code.
 */
export async function placeLocalities(
	sql: Sql,
	country: string,
	localities: readonly GeonamesLocality[],
	market: GeonamesMarket,
): Promise<Map<number, Target>> {
	const found = new Map<number, Target>();
	if (market.byName) {
		const json = JSON.stringify(
			localities.map((locality) => ({
				id: locality.id,
				x: locality.longitude,
				y: locality.latitude,
				names: locality.names.map((entry) => entry.name),
			})),
		);
		const rows = await sql<{ id: number; kind: Target["kind"]; code: string }[]>`
			WITH loc AS (
				SELECT r.id, ST_SetSRID(ST_MakePoint(r.x, r.y), 4326)::geography AS point,
					ARRAY(SELECT DISTINCT directory.place_name_key(n) FROM unnest(r.names) AS n
						WHERE directory.place_name_key(n) <> '') AS keys
				FROM jsonb_to_recordset(${json}::text::jsonb) AS r (id integer, x float8, y float8, names text[])
			), own AS MATERIALIZED (
				SELECT p.id, p.kind, p.code, p.centroid,
					CASE WHEN p.country = 'EE'
						THEN regexp_replace(directory.place_name_key(p.name),
							' (linn|vald|alev|alevik|kula|linnaosa)$', '')
						ELSE directory.place_name_key(p.name) END AS key
				FROM directory.places p
				WHERE p.country = ${country} AND p.removed_at IS NULL
					AND p.kind IN ('commune', 'arrondissement', 'department')
			)
			SELECT l.id, m.kind, m.code
			FROM loc l
			CROSS JOIN LATERAL (
				SELECT o.kind, o.code FROM own o
				WHERE o.key = ANY (l.keys)
					AND (o.centroid IS NULL OR ST_DWithin(o.centroid, l.point, ${NAME_KM * 1000}))
				ORDER BY o.centroid <-> l.point NULLS LAST,
					CASE o.kind WHEN 'arrondissement' THEN 0 WHEN 'commune' THEN 1 ELSE 2 END, o.code
				LIMIT 1
			) m
		`;
		for (const row of rows) found.set(Number(row.id), { kind: row.kind, code: row.code });
	}
	const container = market.container;
	if (container) {
		const codes = await sql<{ code: string }[]>`
			SELECT code FROM directory.places
			WHERE country = ${country} AND kind = ${container.kind} AND removed_at IS NULL
		`;
		const known = new Set(codes.map((row) => row.code));
		for (const locality of localities) {
			if (found.has(locality.id)) continue;
			const raw = locality.admin[container.admin - 1] ?? "";
			const code = container.codes ? container.codes[raw] : raw;
			if (code && known.has(code)) found.set(locality.id, { kind: container.kind, code });
		}
	}
	return found;
}

/**
 * The names to write: each locality's names on its place, a name several places get kept on the
 * largest locality's when it has ten times the people of the next one.
 */
export function geonamesNameRows(
	localities: readonly GeonamesLocality[],
	targets: ReadonlyMap<number, Target>,
	key: (name: string) => string,
): PlaceNameRow[] {
	type Claim = { target: Target; population: number; name: string; lang: string | null };
	const byKey = new Map<string, Claim[]>();
	for (const locality of localities) {
		const target = targets.get(locality.id);
		if (!target) continue;
		for (const entry of locality.names) {
			const k = key(entry.name);
			if (!k) continue;
			const claims = byKey.get(k) ?? [];
			claims.push({ target, population: locality.population, ...entry });
			byKey.set(k, claims);
		}
	}
	const rows: PlaceNameRow[] = [];
	for (const claims of byKey.values()) {
		// The largest locality's place per place, then the places by people.
		const perPlace = new Map<string, Claim>();
		for (const claim of claims) {
			const id = `${claim.target.kind}:${claim.target.code}`;
			const known = perPlace.get(id);
			if (!known || claim.population > known.population) perPlace.set(id, claim);
		}
		const ranked = [...perPlace.values()].sort((a, b) => b.population - a.population);
		const [first, second] = ranked;
		const kept =
			first && second && first.population > 0 && first.population >= 10 * second.population
				? [first]
				: ranked;
		for (const claim of kept) {
			// Every spelling of the name the place's localities give (`Mölnlycke`, `Molnlycke`).
			for (const other of claims) {
				if (other.target.kind !== claim.target.kind || other.target.code !== claim.target.code) {
					continue;
				}
				rows.push({ ...claim.target, name: other.name, lang: other.lang });
			}
		}
	}
	return rows;
}

/**
 * How `geonamesNameRows` groups the spellings of one name: accents, case and punctuation
 * aside. Scripts stay apart (Нарва and Narva are two names), unlike `directory.place_name_key`,
 * which the database matches by.
 */
export function nameGroupKey(name: string): string {
	return name
		.normalize("NFKD")
		.replace(/\p{M}+/gu, "")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

export type GeonamesStats = {
	localities: number;
	placed: number;
	names: PlaceNamesStats;
};

/** Reads a market's localities and writes their names (source `geonames`). */
export async function importGeonamesPlaceNames(
	sql: Sql,
	country: string,
	localities: readonly GeonamesLocality[],
): Promise<GeonamesStats> {
	const market = GEONAMES_MARKETS[country];
	if (!market) throw new Error(`GeoNames: no rule for ${country}`);
	const targets = await placeLocalities(sql, country, localities, market);
	const rows = geonamesNameRows(localities, targets, nameGroupKey);
	const names = await writePlaceNames(sql, country, "geonames", rows);
	return { localities: localities.length, placed: targets.size, names };
}
