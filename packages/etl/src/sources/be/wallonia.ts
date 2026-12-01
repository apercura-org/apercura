/**
 * Wallonia's establishments for older people ("Établissements pour aînés (hors territoire de la
 * Communauté germanophone)", AViQ's Direction des Aînés, a dataset of the Public Service of
 * Wallonia under CC BY 4.0), read as the Public Service of Wallonia's own CSV download
 * (Géoportail de la Wallonie, `;`-separated, UTF-8 with a BOM). ODWB's JSON export of the same
 * dataset is read too (`--wallonie-url`), but it is a copy that stood still for three years: every
 * record of it was dated 13 October 2023 until ODWB synced it again on 30 November 2026. The
 * Public Service's download is the publisher's own, extracted afresh (`DATE_TRANS`, 30 November
 * 2026 when this was written).
 *
 * One record per establishment or site, with its number at the Public Service of Wallonia
 * (`SPW_ID`, `MR/193088113`), its kind (`TYPE_ET`: `MR` a care home, `RS` service flats, `CJ` a
 * day centre), its state (`ETAT`: `OUV` an open establishment, `OUV_SITE` one of its other sites,
 * whose establishment `LIEN_ET` names), its name, address, postcode and locality, its
 * municipality's NIS code (`COMM_INS`), its point (`GPS_LAT`, `GPS_LON`), its phone and the date
 * of the extraction (`DATE_TRANS`).
 *
 * Read: the care homes (maisons de repos, `MR`), the same kind as Flanders' woonzorgcentra.
 * Service flats are housing and day centres are not places one stays in: they are counted and
 * left out. A site at its home's own address (the same street and postcode, or the same point) is
 * the home itself, listed twice: it is merged into the home's page (`mergedInto`); a site
 * elsewhere keeps a page of its own. The director's and the organising body's representative's
 * names (`NOM_DIR`, `NOM_REPR_PO`), the organising body's name and company number (a natural
 * person's, for some), the e-mail address (often a person's) and the fax are personal or not
 * needed: they are never read. A mobile number is a person's line as often as the home's: only a
 * landline is kept.
 */
import { isBeMobile, normalizeBePostcode, toE164Be } from "@apercura/core";
import { BE_CARE_HOME } from "@apercura/core/taxonomy";
import { parseQuotedRecord } from "../../lib/text";
import {
	type BeFacility,
	clean,
	emptyResult,
	isInBelgium,
	type ParseResult,
	quarantine,
	skip,
} from "./types";

/**
 * The Public Service of Wallonia's CSV download of the dataset (about 850 records, 400 kB), from
 * its metadata record on Géoportail de la Wallonie (`6bb4a41f-8477-4a0c-95f9-7d2807ee0589`).
 */
export const DEFAULT_BE_WALLONIE_URL =
	"https://geoservices.wallonie.be/geotraitement/spwdatadownload/results/6bb4a41f-8477-4a0c-95f9-7d2807ee0589/ETAB_AINES_31370.csv";

/** The kinds of establishment read (`type_et`), and the market's kind of each. */
export const WALLOON_KINDS: Readonly<Record<string, string>> = { MR: BE_CARE_HOME };

/** How far apart a site's and its home's points may be for the site to be the home itself. */
const SAME_POINT_METRES = 30;

/**
 * The columns read, lower-cased (the CSV writes them in capitals, ODWB's JSON in lower case). The
 * director's, the representative's and the organising body's never are.
 */
type WalloonRecord = {
	spw_id?: unknown;
	type_et?: unknown;
	etat?: unknown;
	lien_et?: unknown;
	nom_et?: unknown;
	adresse?: unknown;
	cpostal?: unknown;
	comm_ins?: unknown;
	gps_lat?: unknown;
	gps_lon?: unknown;
	tel?: unknown;
	date_trans?: unknown;
};

const READ_COLUMNS: readonly (keyof WalloonRecord)[] = [
	"spw_id",
	"type_et",
	"etat",
	"lien_et",
	"nom_et",
	"adresse",
	"cpostal",
	"comm_ins",
	"gps_lat",
	"gps_lon",
	"tel",
	"date_trans",
];

/** The digits of a number at the Public Service of Wallonia (`MR/193088113` → `193088113`). */
export function spwNumber(value: unknown): string | null {
	return /^[A-Z]{2,4}\/(\d{9})$/.exec(clean(value))?.[1] ?? null;
}

/**
 * The name a care home's page prints: the list's, without the kind it adds in brackets
 * (`Résidence des Saules (MR)` → `Résidence des Saules`).
 */
export function walloonName(value: unknown): string {
	return clean(value)
		.replace(/\s*\((?:MR|MRS|RS|CJ|MR\/MRS)\)\s*$/i, "")
		.trim();
}

/** The street and number as Belgian addresses write them (`Rue de Morialmé, 62` → `Rue de Morialmé 62`). */
export function walloonStreet(value: unknown): string {
	return clean(value).replace(/,\s*(?=\d)/, " ");
}

/**
 * A street compared with another: lower case, without accents, punctuation or spaces
 * (`Grand'Route, 274` and `Grand Route 274` are one).
 */
export function streetKey(street: string): string {
	return street
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "");
}

/** Metres between two WGS84 points close to each other (an equirectangular approximation). */
function metresBetween(a: BeFacility, b: BeFacility): number {
	if (a.longitude === null || a.latitude === null || b.longitude === null || b.latitude === null) {
		return Number.POSITIVE_INFINITY;
	}
	const toRadians = Math.PI / 180;
	const x =
		(b.longitude - a.longitude) * toRadians * Math.cos(((a.latitude + b.latitude) / 2) * toRadians);
	const y = (b.latitude - a.latitude) * toRadians;
	return Math.hypot(x, y) * 6_371_000;
}

/** True when a site is its home itself: the same postcode, and the same street or point. */
export function isHomeAddress(site: BeFacility, home: BeFacility): boolean {
	if (site.postcode !== home.postcode) return false;
	return (
		streetKey(site.street) === streetKey(home.street) ||
		metresBetween(site, home) <= SAME_POINT_METRES
	);
}

/**
 * The records of the file, whatever its format: ODWB's JSON array, or the Public Service's
 * `;`-separated CSV with a header (its column names lower-cased). Throws when it is neither.
 */
function readRecords(text: string): WalloonRecord[] {
	const body = text.replace(/^\uFEFF/, "");
	if (body.trimStart().startsWith("[") || body.trimStart().startsWith("{")) {
		const json = JSON.parse(body) as unknown;
		if (!Array.isArray(json)) throw new Error("not Wallonia's establishments for older people");
		return json as WalloonRecord[];
	}
	const lines = body.split(/\r?\n/);
	const header = parseQuotedRecord(lines[0] ?? "", ";")?.map((name) => name.trim().toLowerCase());
	if (!header?.includes("spw_id") || !header.includes("type_et")) {
		throw new Error("not Wallonia's establishments for older people: no SPW_ID column");
	}
	const indexes = READ_COLUMNS.map((column) => [column, header.indexOf(column)] as const);
	const records: WalloonRecord[] = [];
	let pending: string | null = null;
	for (const line of lines.slice(1)) {
		const input: string = pending === null ? line : `${pending}\n${line}`;
		const fields = parseQuotedRecord(input, ";");
		if (fields === null) {
			pending = input;
			continue;
		}
		pending = null;
		if (fields.length === 1 && fields[0]?.trim() === "") continue;
		const record: Record<string, string | null> = {};
		for (const [column, index] of indexes) {
			const value = index < 0 ? "" : (fields[index] ?? "");
			record[column] = value === "" ? null : value;
		}
		records.push(record);
	}
	return records;
}

/** Reads the list. Throws when it is not the list (not an array or a CSV of it, no record). */
export function parseWallonia(data: Buffer | string): ParseResult {
	const result = emptyResult("wallonie");
	const records = readRecords(typeof data === "string" ? data : data.toString("utf8"));
	const seen = new Set<string>();
	/** The sites of a home (`OUV_SITE`), with the home's number, decided once every row is read. */
	const sites: { row: BeFacility; home: string | null }[] = [];
	let listDate: string | null = null;
	records.forEach((record, index) => {
		const lineNo = index + 1;
		result.lines++;
		const date = /^\d{4}-\d{2}-\d{2}/.exec(clean(record.date_trans))?.[0];
		if (date && (listDate === null || date > listDate)) listDate = date;
		const type = clean(record.type_et).toUpperCase();
		const kind = WALLOON_KINDS[type];
		if (!kind) {
			skip(
				result,
				type === "RS" ? "service flats" : type === "CJ" ? "day centre" : "kind not listed",
			);
			return;
		}
		const number = spwNumber(record.spw_id);
		if (!number) {
			quarantine(result, lineNo, "no SPW number", clean(record.spw_id) || String(lineNo));
			return;
		}
		if (seen.has(number)) {
			skip(result, "duplicate");
			return;
		}
		const name = walloonName(record.nom_et);
		const street = walloonStreet(record.adresse);
		const postcode = normalizeBePostcode(clean(record.cpostal));
		if (!name || !street || !postcode) {
			quarantine(result, lineNo, name ? "no address" : "no name", number);
			return;
		}
		seen.add(number);
		const longitude = Number(clean(record.gps_lon) || Number.NaN);
		const latitude = Number(clean(record.gps_lat) || Number.NaN);
		const point =
			Number.isFinite(longitude) && Number.isFinite(latitude) && isInBelgium(longitude, latitude);
		const code = /^\d{4,5}$/.exec(clean(record.comm_ins))?.[0];
		const phone = toE164Be(clean(record.tel));
		const row: BeFacility = {
			source: "wallonie",
			lineNo,
			idScheme: "BE-AVIQ",
			nationalId: number,
			professionCode: kind,
			name,
			street,
			postcode,
			municipalityCode: code ? code.padStart(5, "0") : null,
			longitude: point ? longitude : null,
			latitude: point ? latitude : null,
			phone: phone?.startsWith("+32") && !isBeMobile(phone) ? phone : null,
		};
		if (clean(record.etat).toUpperCase() === "OUV_SITE") {
			sites.push({ row, home: spwNumber(record.lien_et) });
			return;
		}
		result.rows.push(row);
	});
	if (result.lines === 0)
		throw new Error("not Wallonia's establishments for older people: no record");

	// A site at its home's own address is the home listed twice: one page, the home's.
	const homes = new Map(result.rows.map((row) => [row.nationalId, row]));
	for (const { row, home: homeNumber } of sites) {
		const home = homeNumber && homeNumber !== row.nationalId ? homes.get(homeNumber) : undefined;
		if (home && isHomeAddress(row, home)) {
			skip(result, "site at its home's address");
			result.mergedInto.push({ nationalId: row.nationalId, into: home.nationalId });
			continue;
		}
		result.rows.push(row);
	}
	for (const row of result.rows) {
		result.counters.kinds[row.professionCode] =
			(result.counters.kinds[row.professionCode] ?? 0) + 1;
		if (row.longitude !== null) result.counters.withPoint++;
	}
	result.listDate = listDate;
	return result;
}
