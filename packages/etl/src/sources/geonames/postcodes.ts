/**
 * The points of a market's postcodes from GeoNames' postal codes (download.geonames.org/export/
 * zip, CC BY 4.0, credited "GeoNames, geonames.org"): one file per country (`<CC>.zip`, holding
 * `<CC>.txt`), tab-separated, one row per postcode and locality: 0 country, 1 postal code, 2 place
 * name, 3–8 admin names and codes, 9 latitude, 10 longitude, 11 accuracy. Several localities may
 * share a code (Hamburg's 20144 is Eimsbüttel, Rotherbaum, Harvestehude…): the code's point is
 * their mean.
 *
 * Every open market is published, some partly: Ireland's Eircodes by their routing key only
 * (`D02`), Malta's postcodes by their letters only (`VLT`), the Netherlands' by their four
 * figures (`1012`), the UK's by their outward code (`SW1A`; Great Britain's points come from
 * Code-Point Open instead, `../gb/postcode-areas.ts`, and GeoNames gives Northern Ireland's). Each
 * code is written in the market's written form (`parseSearchPostcode`: `LT-01100` for `01100`,
 * `385 01`), so the search finds it as typed.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseSearchPostcode } from "@apercura/core";
import { downloadFile } from "../../lib/files";
import { readZipEntries } from "../../lib/zip";

export const GEONAMES_POSTCODES_URL = "https://download.geonames.org/export/zip";

/** A postcode's point, as written to `directory.postcodes`. */
export type PostcodePoint = {
	/** In the market's written form (`20144`, `00-950`, `LV-1050`, `SW1A 1`, `D02`, `VLT`). */
	code: string;
	/** The town the source names the code after, when it names one. */
	name: string | null;
	/** Longitude and latitude (WGS 84), or eastings and northings (British National Grid). */
	x: number;
	y: number;
	srid: 4326 | 27700;
	source: "geonames" | "gb-codepoint";
};

/**
 * A code of the source in the market's written form, or null when the market does not read it
 * as one of its postcodes (a row of another territory). Maltese codes are their letters alone,
 * which the search reads as the area of a whole postcode (`VLT` for `VLT 1000`).
 */
export function writtenPostcode(country: string, raw: string): string | null {
	const text = raw.trim().toUpperCase();
	if (country === "MT") return /^[A-Z]{3}$/.test(text) ? text : null;
	return parseSearchPostcode(country, text)?.code ?? null;
}

/**
 * The town several localities of one code share: the words their names start with
 * ("Hamburg" for "Hamburg Eimsbüttel" and "Hamburg Rotherbaum", "Zagreb" for "Zagreb-Trnje"
 * and "Zagreb-Donji Grad"), else the name most of them bear, else the first.
 */
export function townOf(names: readonly string[]): string | null {
	const cleaned = names.map((name) => name.replace(/\s+/g, " ").trim()).filter(Boolean);
	const [first] = cleaned;
	if (!first) return null;
	if (cleaned.every((name) => name === first)) return first;
	const words = cleaned.map((name) => name.split(/[\s,-]+/).filter(Boolean));
	const shared: string[] = [];
	for (const [index, word] of (words[0] ?? []).entries()) {
		if (!words.every((other) => other[index] === word)) break;
		shared.push(word);
	}
	const prefix = shared.join(" ");
	if (prefix.length >= 3 && /\p{L}/u.test(prefix)) return prefix;
	const counts = new Map<string, number>();
	for (const name of cleaned) counts.set(name, (counts.get(name) ?? 0) + 1);
	let best = first;
	for (const [name, count] of counts) if (count > (counts.get(best) ?? 0)) best = name;
	return best;
}

/**
 * The town a row of GeoNames' file names its code after, as the market's postal authority does
 * (#378), from the row's fields (2 the locality, 3–8 the admin names and codes):
 * - Croatia: the post office (the third admin name), which Hrvatska pošta names the code after:
 *   `Zagreb` for 10000's localities (`Zagreb-Trnje`, `Sljeme (Medvednica-Tomislavac)`),
 *   `Zagreb-Sloboština` for 10010's, `Brezovica` for 10257's villages;
 * - Estonia: a district of a city (a `linnaosa`, the third admin name) its city, the second
 *   admin name without `linn`: `Tallinn` for `Kesklinna`, `Kohtla-Järve` for `Järve`;
 * - elsewhere the locality.
 */
export function townOfRow(country: string, fields: readonly string[]): string {
	const locality = fields[2] ?? "";
	if (country === "HR") return fields[7]?.trim() || locality;
	if (country === "EE" && /\slinnaosa$/u.test(fields[7]?.trim() ?? "")) {
		const city = fields[5]?.trim() ?? "";
		return (city.endsWith(" linn") ? city.slice(0, -" linn".length).trim() : city) || locality;
	}
	return locality;
}

/**
 * The postcodes of a market's GeoNames file, one point each: the mean of its localities' points
 * (rows without a usable point left out). `keep` filters the codes kept (Northern Ireland's
 * only, for the UK).
 */
export function parseGeonamesPostcodes(
	country: string,
	text: string,
	keep: (code: string) => boolean = () => true,
): PostcodePoint[] {
	const codes = new Map<string, { names: string[]; lat: number; lon: number; n: number }>();
	for (const line of text.split("\n")) {
		const fields = line.split("\t");
		if (fields.length < 11 || fields[0] !== country) continue;
		const code = writtenPostcode(country, fields[1] ?? "");
		if (!code || !keep(code)) continue;
		const lat = Number(fields[9]);
		const lon = Number(fields[10]);
		if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
		if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
		const entry = codes.get(code) ?? { names: [], lat: 0, lon: 0, n: 0 };
		entry.names.push(townOfRow(country, fields));
		entry.lat += lat;
		entry.lon += lon;
		entry.n += 1;
		codes.set(code, entry);
	}
	return [...codes.entries()]
		.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
		.map(([code, entry]) => ({
			code,
			name: townOf(entry.names),
			x: entry.lon / entry.n,
			y: entry.lat / entry.n,
			srid: 4326,
			source: "geonames",
		}));
}

/** A country's file in `--source-dir`: `<CC>.txt`, or the archive as published (`<CC>.zip`). */
export async function readGeonamesPostcodesText(dir: string, country: string): Promise<string> {
	const text = await readFile(join(dir, `${country}.txt`)).catch(() => null);
	if (text) return text.toString("utf8");
	return textOfArchive(await readFile(join(dir, `${country}.zip`)), country);
}

/** Downloads a country's file (a few hundred kB) to `dir` and reads it. */
export async function fetchGeonamesPostcodesText(
	dir: string,
	country: string,
	base = GEONAMES_POSTCODES_URL,
): Promise<string> {
	const file = await downloadFile({
		key: `geonames-postcodes-${country}`,
		url: `${base}/${country}.zip`,
		path: join(dir, `geonames-postcodes-${country}.zip`),
		text: false,
	});
	return textOfArchive(await readFile(file.path), country);
}

function textOfArchive(data: Buffer, country: string): string {
	const isZip = data.length > 4 && data.readUInt32LE(0) === 0x04034b50;
	if (!isZip) return data.toString("utf8");
	const [found] = readZipEntries(data, (name) => name === `${country}.txt`);
	if (!found) throw new Error(`GeoNames postal codes: ${country}.txt is not in the archive`);
	return found.data.toString("utf8");
}
