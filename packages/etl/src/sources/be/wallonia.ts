/**
 * Wallonia's establishments for older people ("Établissements pour aînés (hors territoire de la
 * Communauté germanophone)", AViQ's Direction des Aînés, a dataset of the Public Service of
 * Wallonia republished by Open Data Wallonie-Bruxelles, CC BY 4.0), read as ODWB's JSON export:
 * one record per establishment, with its number at the Public Service of Wallonia (`spw_id`,
 * `MR/193088113`), its kind (`type_et`: `MR` a care home, `RS` service flats, `CJ` a day centre),
 * its name, address, postcode and locality, its municipality's NIS code (`comm_ins`), its point
 * (`gps_lat`, `gps_lon`) and its phone.
 *
 * Read: the care homes (maisons de repos, `MR`), the same kind as Flanders' woonzorgcentra.
 * Service flats are housing and day centres are not places one stays in: they are counted and
 * left out. The director's and the organising body's representative's names (`nom_dir`,
 * `nom_repr_po`), the organising body's name and company number (a natural person's, for some),
 * the e-mail address (often a person's) and the fax are personal or not needed: they are never
 * read. A mobile number is a person's line as often as the home's: only a landline is kept.
 */
import { isBeMobile, normalizeBePostcode, toE164Be } from "@apercura/core";
import { BE_CARE_HOME } from "@apercura/core/taxonomy";
import {
	type BeFacility,
	clean,
	emptyResult,
	isInBelgium,
	type ParseResult,
	quarantine,
	skip,
} from "./types";

/** ODWB's export of the whole dataset as one JSON array (about 860 records). */
export const DEFAULT_BE_WALLONIE_URL =
	"https://www.odwb.be/api/explore/v2.1/catalog/datasets/etab-aines-31370/exports/json";

/** The kinds of establishment read (`type_et`), and the market's kind of each. */
export const WALLOON_KINDS: Readonly<Record<string, string>> = { MR: BE_CARE_HOME };

/** The columns read. The director's, the representative's and the organising body's never are. */
type WalloonRecord = {
	spw_id?: unknown;
	type_et?: unknown;
	nom_et?: unknown;
	adresse?: unknown;
	cpostal?: unknown;
	comm_ins?: unknown;
	gps_lat?: unknown;
	gps_lon?: unknown;
	tel?: unknown;
};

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

/** Reads ODWB's export. Throws when it is not the list (not an array, no record). */
export function parseWallonia(data: Buffer | string): ParseResult {
	const result = emptyResult("wallonie");
	const json = JSON.parse(typeof data === "string" ? data : data.toString("utf8")) as unknown;
	if (!Array.isArray(json)) throw new Error("not Wallonia's establishments for older people");
	const seen = new Set<string>();
	(json as WalloonRecord[]).forEach((record, index) => {
		const lineNo = index + 1;
		result.lines++;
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
		const longitude = Number(record.gps_lon);
		const latitude = Number(record.gps_lat);
		const point =
			record.gps_lon !== null &&
			record.gps_lat !== null &&
			Number.isFinite(longitude) &&
			Number.isFinite(latitude) &&
			isInBelgium(longitude, latitude);
		const code = /^\d{4,5}$/.exec(clean(record.comm_ins))?.[0];
		const phone = toE164Be(clean(record.tel));
		result.rows.push({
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
		} satisfies BeFacility);
		result.counters.kinds[kind] = (result.counters.kinds[kind] ?? 0) + 1;
		if (point) result.counters.withPoint++;
	});
	if (result.lines === 0)
		throw new Error("not Wallonia's establishments for older people: no record");
	return result;
}
