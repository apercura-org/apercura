/**
 * RIVM's map of the Netherlands' GP out-of-hours posts (VZinfo.nl, "Locaties
 * huisartsenspoedposten 2025", peildatum december 2025, "Gebaseerd op Benchmark
 * huisartsenspoedposten 2024 (InEen, 2025); bewerkt door het RIVM"), free to reuse on VZinfo.nl's
 * terms: "Informatie uit VZinfo.nl is vrij te gebruiken mits duidelijk wordt verwezen naar deze
 * site" (https://www.vzinfo.nl/over).
 *
 * The map (https://www.vzinfo.nl/eerstelijnszorg/regionaal/hap) is drawn from three files under
 * `cstm.rivm.nl/vzinfo/custom-vzinfo-data/maps/`: its configuration (`maps/<map>/config.json`:
 * its title, reference month and the names of the two others), its table (`klik_hap_2025.csv`,
 * the CSV the map offers for download: RIVM's number of the post, its name, its kind of
 * cooperation with a hospital, its town) and its points (`locationfiles/hap103_2024.json`, a
 * GeoJSON of the posts' points in the Dutch national grid, EPSG:28992, by the same number). The
 * import downloads the three and keeps them as one file (`huisartsenposten.json`), so a run
 * checksums them together and an offline run reads them from one fixture.
 *
 * A post is keyed by its number on the map, the same from one edition to the next (the 2024 and
 * 2025 tables share their 103 numbers). The list gives no address, postcode or phone number: a post
 * is located at its point, and placed in the municipality the BAG gives there (`./locate.ts`).
 * A name RIVM writes as a bare town or a hospital's site ("Nijmegen", "Locatie Leyweg") is
 * printed as a post's ("Huisartsenpost Nijmegen", "Huisartsenpost Leyweg"); the others as RIVM
 * writes them. The kind of cooperation and the opening hours are not printed: the map's classes
 * ("HAP alle ANW-uren plus SEH 24/7") describe the post's reachability for RIVM's analysis, not
 * hours a patient can rely on.
 */
import { NL_OUT_OF_HOURS_POST } from "@apercura/core/taxonomy";
import { fetchJson, fetchText } from "../../lib/files";
import { rdToWgs84 } from "./locate";
import { clean, columnsOf, csvRecords } from "./text";
import { emptyResult, type ParseResult, quarantine, skip } from "./types";
import { referenceMonth } from "./ziekenhuizen";

/** The map's configuration, as far as it is read. */
type MapConfig = {
	id?: string;
	changed?: string;
	map?: {
		title?: string;
		subtitle?: string;
		credits?: string;
		csv?: string;
		locations?: { uri?: string; key?: string }[] | null;
	};
};

/** A GeoJSON of points, as far as it is read. */
type Points = {
	features?: {
		properties?: Record<string, unknown> | null;
		geometry?: { type?: string; coordinates?: unknown } | null;
	}[];
};

/** The file the import keeps: the map's configuration, its table and its points. */
export type NlPostsFile = {
	/** Where the three were read (the configuration's URL, then the table's and the points'). */
	urls: { config: string; table: string; points: string };
	title: string | null;
	/** The map's subtitle, its reference month ("Peildatum december 2025"). */
	subtitle: string | null;
	/** RIVM's stamp of the map's last change (`20251208-1900`). */
	changed: string | null;
	/** The map's table: semicolon separated, UTF-8. */
	table: string;
	/** The map's points: a GeoJSON feature collection. */
	points: Points;
	/** The property the points are keyed by (`id`). */
	pointKey: string;
};

/**
 * Downloads the map's configuration, then its table and points, beside it on RIVM's server: the
 * table under the map's folder, the points under the data folder two levels up, as VZinfo's map
 * script reads them. Throws when the configuration names neither.
 */
export async function fetchOutOfHoursPosts(configUrl: string): Promise<NlPostsFile> {
	const config = await fetchJson<MapConfig>(configUrl);
	const table = config.map?.csv;
	const location = config.map?.locations?.find((entry) => entry.uri);
	if (!table || !location?.uri) {
		throw new Error("not RIVM's map of GP out-of-hours posts: no table or points in its config");
	}
	const tableUrl = new URL(table, configUrl).toString();
	const pointsUrl = new URL(`../../${location.uri}`, configUrl).toString();
	return {
		urls: { config: configUrl, table: tableUrl, points: pointsUrl },
		title: clean(config.map?.title) || null,
		subtitle: clean(config.map?.subtitle) || null,
		changed: config.changed ?? null,
		table: await fetchText(tableUrl),
		points: await fetchJson<Points>(pointsUrl),
		pointKey: location.key || "id",
	};
}

/** The columns read, by the table's headers (2024: `Samenwerking` for the kind; 2025: `Waarde`). */
const COLUMNS = {
	number: ["id"],
	name: ["Naam"],
	town: ["Plaats"],
} as const;

/** Words that make a name a post's, whatever else it says. */
const POST_WORDS = /huisarts|spoedpost|spoedzorg|dokter|\bhap\b|dienstenstructuur/i;

/**
 * The name a page prints for a post: RIVM's, its spacing cleaned and `Ij` written `IJ` (`Oude
 * Ijssel` → `Oude IJssel`); a name that names no post (`Nijmegen`, `CHPA`, `Hellegat Klaaswaal`,
 * `Locatie Leyweg`) gets `Huisartsenpost` before it, without RIVM's `Locatie`.
 */
export function postName(value: string): string {
	const name = clean(value).replace(/\bIj(?=\p{Ll})/gu, "IJ");
	if (!name || POST_WORDS.test(name)) return name;
	return `Huisartsenpost ${name.replace(/^locatie\s+/i, "")}`;
}

/** The town as RIVM's table writes it, its apostrophe back (`s-Gravenhage` → `'s-Gravenhage`). */
export function postTown(value: string): string {
	return clean(value).replace(/^[’']?s-(?=\p{Lu})/u, "'s-");
}

/** The points by the map's number: RD coordinates converted, outside the country left out. */
function pointsByNumber(
	points: Points,
	key: string,
): Map<string, { longitude: number; latitude: number } | null> {
	const byNumber = new Map<string, { longitude: number; latitude: number } | null>();
	for (const feature of points.features ?? []) {
		const number = String(feature.properties?.[key] ?? "").trim();
		const coordinates = feature.geometry?.coordinates;
		if (!number || feature.geometry?.type !== "Point" || !Array.isArray(coordinates)) continue;
		const [x, y] = coordinates.map(Number);
		byNumber.set(number, rdToWgs84(x ?? Number.NaN, y ?? Number.NaN));
	}
	return byNumber;
}

/**
 * Reads the kept file. Throws when it is not RIVM's map (not JSON, a missing column, no row). A
 * post without a number, a name or a point inside the Netherlands is quarantined.
 */
export function parseOutOfHoursPosts(data: Buffer): ParseResult & { asOf: string | null } {
	const result = emptyResult("huisartsenposten");
	let file: NlPostsFile;
	try {
		file = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data)) as NlPostsFile;
	} catch {
		throw new Error("not RIVM's map of GP out-of-hours posts: not JSON");
	}
	if (typeof file?.table !== "string" || !file.points) {
		throw new Error("not RIVM's map of GP out-of-hours posts: no table or points");
	}
	const [header, ...records] = csvRecords(Buffer.from(file.table, "utf8"), ";");
	if (!header) throw new Error("not RIVM's map of GP out-of-hours posts: empty table");
	const columns = columnsOf(header.fields, COLUMNS, "map of GP out-of-hours posts");
	const read = (fields: string[], key: keyof typeof COLUMNS) => clean(fields[columns[key]]);
	const points = pointsByNumber(file.points, file.pointKey || "id");
	const seen = new Set<string>();
	for (const { lineNo, fields } of records) {
		result.lines++;
		const number = read(fields, "number");
		if (!/^[1-9]\d{0,3}$/.test(number)) {
			quarantine(result, lineNo, "no post number", number || String(lineNo));
			continue;
		}
		if (seen.has(number)) {
			skip(result, "duplicate");
			continue;
		}
		const listed = read(fields, "name");
		const name = postName(listed);
		if (!name) {
			quarantine(result, lineNo, "no name", number);
			continue;
		}
		const point = points.get(number);
		if (!point) {
			quarantine(
				result,
				lineNo,
				point === null ? "point outside the Netherlands" : "no point",
				number,
			);
			continue;
		}
		seen.add(number);
		result.rows.push({
			source: "huisartsenposten",
			lineNo,
			idScheme: "NL-HAP",
			nationalId: number,
			professionCode: NL_OUT_OF_HOURS_POST,
			name,
			...(name !== listed ? { listName: listed } : {}),
			street: "",
			houseNumber: null,
			postcode: "",
			town: postTown(read(fields, "town")),
			point,
			hospitalType: null,
		});
	}
	if (result.lines === 0) throw new Error("not RIVM's map of GP out-of-hours posts: no row");
	return { ...result, asOf: referenceMonth(file.subtitle ?? "") };
}
