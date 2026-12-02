/**
 * The Icelandic Medicines Agency's (Lyfjastofnun) lists of the places it supervises, read from
 * the public API its pages are built from (`IS_API_URLS`), reused under the permission of its
 * legal disclaimer with the sources cited by their subpages ("Heimild: Lyfjastofnun"):
 * - `lyfjabudir`, every pharmacy ("Öll apótek og lyfsölur", island.is/s/lyfjastofnun/apotek), a
 *   JSON array with each pharmacy's branches (lyfjaútibú) in its `utibu` array, a branch in the
 *   class its `flokkur` names (`Lyfjaútibú A`, `B` or `C`);
 * - `laeknastodvar`, the medical centres (island.is/s/lyfjastofnun/laeknastodvar), a JSON array.
 *
 * Read: the name (`nafn`), the street (`gotuheiti1`, a branch's `gotuheiti`), the postcode
 * (`postnumer`), the post town (`poststod`, put in the nominative), the phone (`simi`, its first
 * number) and a branch's class. Never read: the pharmacist who holds the licence
 * (`lyfsoluleyfishafi`), the fax, the e-mail address (often a named person's), the company ID
 * numbers (`kennitala`, `rek_Kennitala`) and the operator's details (`rekstraradili`, `rek_*`).
 *
 * The lists number nothing, so a place's key is derived from its kind and its name
 * (`isPlaceKey`): a renamed place gets a new page, as the agency lists it anew.
 */
import { createHash } from "node:crypto";
import type { IsIdScheme } from "@apercura/core";
import { normalizeIsPostcode, toE164Is } from "@apercura/core";
import { isPostTownNominative } from "@apercura/core/country";
import { IS_MEDICAL_CENTRE, IS_PHARMACY, IS_PHARMACY_BRANCH } from "@apercura/core/taxonomy";
import {
	clean,
	emptyResult,
	type IsPlace,
	type IsSourceId,
	type ParseResult,
	quarantine,
	skip,
} from "./types";

/** The scheme of each kind of place. */
export const IS_SCHEME_OF: Readonly<Record<string, IsIdScheme>> = {
	[IS_PHARMACY]: "IS-APOTEK",
	[IS_PHARMACY_BRANCH]: "IS-UTIBU",
	[IS_MEDICAL_CENTRE]: "IS-LAEKNASTOD",
};

/** A name as its key is derived from: lowercase, without accents, spaces or punctuation. */
export function nameKey(name: string): string {
	return name
		.toLowerCase()
		.replace(/þ/g, "th")
		.replace(/ð/g, "d")
		.replace(/æ/g, "ae")
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[^a-z0-9]+/g, "");
}

/**
 * A place's key: ten hexadecimal digits of the SHA-256 of its kind and name, compared without
 * case, accents, spaces or punctuation (`Lyfja Hafnarstræti` and `LYFJA  Hafnarstræti` are one
 * pharmacy). A renamed place gets a new key.
 */
export function isPlaceKey(professionCode: string, name: string): string {
	return createHash("sha256")
		.update(`${professionCode}|${nameKey(name)}`)
		.digest("hex")
		.slice(0, 10);
}

/**
 * The name a page prints: the list's, spaces collapsed, a medical centre's company form left out
 * (`Corpus Medica ehf.` → `Corpus Medica`, `Læknastofur Akureyrar ehf` → `Læknastofur Akureyrar`).
 */
export function displayName(name: string, professionCode: string): string {
	const text = clean(name);
	if (professionCode !== IS_MEDICAL_CENTRE) return text;
	return text.replace(/,?\s+(?:ehf|hf|slf|sf|ses)\.?$/i, "").trim() || text;
}

type Entry = Record<string, unknown>;

/** The fields of an entry the import reads, or null when it has no name at all. */
function placeOf(
	result: ParseResult,
	entry: Entry,
	lineNo: number,
	professionCode: string,
	street: unknown,
	seen: Set<string>,
): IsPlace | null {
	const name = displayName(clean(entry.nafn), professionCode);
	const idScheme = IS_SCHEME_OF[professionCode];
	if (!name || !idScheme) {
		quarantine(result, lineNo, "name missing", `#${lineNo}`);
		return null;
	}
	const nationalId = isPlaceKey(professionCode, name);
	const postcode = normalizeIsPostcode(clean(entry.postnumer));
	if (!postcode) {
		quarantine(result, lineNo, "postcode", nationalId);
		return null;
	}
	const address = clean(street);
	const town = isPostTownNominative(clean(entry.poststod));
	if (!address || !town) {
		quarantine(result, lineNo, "address missing", nationalId);
		return null;
	}
	if (seen.has(`${idScheme}|${nationalId}`)) {
		skip(result, "duplicate");
		return null;
	}
	seen.add(`${idScheme}|${nationalId}`);
	result.counters.kinds[professionCode] = (result.counters.kinds[professionCode] ?? 0) + 1;
	return {
		lineNo,
		source: result.source,
		idScheme,
		nationalId,
		professionCode,
		name,
		street: address,
		postcode,
		town,
		phone: toE164Is(clean(entry.simi)),
	};
}

/** The JSON array of a list, or an error when it is not one (a changed API is a broken file). */
function entriesOf(text: string, source: IsSourceId): Entry[] {
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		throw new Error(`${source}: not JSON`);
	}
	if (!Array.isArray(data)) throw new Error(`${source}: not a JSON array`);
	if (
		data.length > 0 &&
		!data.every((entry) => entry && typeof entry === "object" && "nafn" in entry)
	) {
		throw new Error(`${source}: entries without a name field (nafn)`);
	}
	return data as Entry[];
}

/**
 * Parses the pharmacies' list: each pharmacy, then each of its branches. Throws when the text is
 * not the list's JSON array.
 */
export function parseIsPharmacies(text: string): ParseResult {
	const result = emptyResult("apotek");
	const seen = new Set<string>();
	let lineNo = 0;
	for (const entry of entriesOf(text, "apotek")) {
		lineNo++;
		result.lines++;
		const pharmacy = placeOf(result, entry, lineNo, IS_PHARMACY, entry.gotuheiti1, seen);
		if (pharmacy) result.rows.push(pharmacy);
		const branches = Array.isArray(entry.utibu) ? (entry.utibu as Entry[]) : [];
		for (const branch of branches) {
			lineNo++;
			result.lines++;
			if (!branch || typeof branch !== "object") {
				quarantine(result, lineNo, "branch is not an object", `#${lineNo}`);
				continue;
			}
			const kind = clean(branch.flokkur) || "(none)";
			result.counters.classes[kind] = (result.counters.classes[kind] ?? 0) + 1;
			const place = placeOf(
				result,
				branch,
				lineNo,
				IS_PHARMACY_BRANCH,
				branch.gotuheiti ?? branch.gotuheiti1,
				seen,
			);
			if (place) result.rows.push(place);
		}
	}
	return result;
}

/** Parses the medical centres' list. Throws when the text is not the list's JSON array. */
export function parseIsMedicalCentres(text: string): ParseResult {
	const result = emptyResult("laeknastodvar");
	const seen = new Set<string>();
	let lineNo = 0;
	for (const entry of entriesOf(text, "laeknastodvar")) {
		lineNo++;
		result.lines++;
		const place = placeOf(result, entry, lineNo, IS_MEDICAL_CENTRE, entry.gotuheiti1, seen);
		if (place) result.rows.push(place);
	}
	return result;
}

/** Parses a list by its source. */
export function parseIsList(source: IsSourceId, text: string): ParseResult {
	return source === "apotek" ? parseIsPharmacies(text) : parseIsMedicalCentres(text);
}
