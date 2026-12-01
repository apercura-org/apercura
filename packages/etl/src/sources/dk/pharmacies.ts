/**
 * The Danish Medicines Agency's list of the units that dispense prescriptions ("Liste over
 * receptekspederende enheder pr. 1. oktober 2026", Lægemiddelstyrelsen), an XLSX workbook linked
 * from its page on pharmacies (`DK_PHARMACIES_PAGE`), reused under the agency's permission to use
 * and quote its content with the agency named as the source ("Kilde: Lægemiddelstyrelsen").
 *
 * The page links one edition at a time, under a media address that changes with each one, so the
 * page is read for the link whose text starts "Liste over receptekspederende enheder"; the text
 * dates the edition ("pr. 1. oktober 2026" → `2026-10-01`).
 *
 * The workbook has one worksheet ("Rapport 1"): a header row (Apoteksnummer, Filialnummer,
 * Virksomhedsnavn, Adresselinje 1, Postnummer, By, Enhedsrolle Navn), read by name, then one row
 * per unit. Its role says what it is:
 * - `Apotek`, `Apotek-tillægsbevilling`: a pharmacy, under its licence or an additional licence
 *   another pharmacist holds (`DK_PHARMACY`);
 * - `Filial`, `Filial frivillig`, `Påbudt filial under tilskudsnedtrapning`: a branch a pharmacy
 *   runs elsewhere, which dispenses prescriptions too (`DK_PHARMACY_BRANCH`);
 * - `Internet-apotek`: an online-only pharmacy, with no counter: left out and counted.
 * A role the import does not know is quarantined, never guessed.
 *
 * Read: the numbers (the key), the name, the street, the postcode and the postal district, and
 * the role; nothing else is in the list. It names pharmacies, never the pharmacist who holds a
 * licence.
 */
import { dkPharmacyKey, normalizeDkPostcode } from "@apercura/core";
import { DK_PHARMACY, DK_PHARMACY_BRANCH } from "@apercura/core/taxonomy";
import { decodeXml, xlsxRows } from "../../lib/xlsx";
import { clean, emptyResult, type ParseResult, quarantine, skip } from "./types";

/** The text the list's link starts with on the agency's page. */
const LINK_TEXT = /^Liste over receptekspederende enheder\b/i;

const MONTHS: Readonly<Record<string, number>> = {
	januar: 1,
	februar: 2,
	marts: 3,
	april: 4,
	maj: 5,
	juni: 6,
	juli: 7,
	august: 8,
	september: 9,
	oktober: 10,
	november: 11,
	december: 12,
};

/**
 * The edition a link's text dates (`… pr. 1. oktober 2026.` → `2026-10-01`), or null when it
 * names no date.
 */
export function editionOfTitle(title: string): string | null {
	const match = /\bpr\.?\s*(\d{1,2})\.?\s+([a-zæøå]+)\s+(\d{4})/i.exec(clean(title));
	if (!match) return null;
	const day = Number(match[1]);
	const month = MONTHS[(match[2] ?? "").toLowerCase()];
	const year = Number(match[3]);
	if (!month || day < 1 || day > 31 || year < 2000) return null;
	return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * The list's address and edition on the agency's page: the first link whose text starts "Liste
 * over receptekspederende enheder" (its media address resolved against the page's), or null
 * when the page links none.
 */
export function listLink(
	html: string,
	pageUrl: string,
): { url: string; title: string; edition: string | null } | null {
	for (const match of html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
		const title = clean(decodeXml((match[2] ?? "").replace(/<[^>]*>/g, " ")));
		if (!LINK_TEXT.test(title)) continue;
		// The site's media links start `~/media/…`, the site's root (Sitecore's notation).
		const href = decodeXml(match[1] ?? "")
			.trim()
			.replace(/^~\//, "/");
		if (!href) continue;
		return { url: new URL(href, pageUrl).toString(), title, edition: editionOfTitle(title) };
	}
	return null;
}

/** The kind of a unit by its role (`Enhedsrolle Navn`), or `online`, or null when unknown. */
export function kindOfRole(role: string): string | "online" | null {
	const text = clean(role).toLowerCase();
	if (text === "apotek" || text === "apotek-tillægsbevilling") return DK_PHARMACY;
	if (/^(?:påbudt )?filial\b/.test(text)) return DK_PHARMACY_BRANCH;
	if (text === "internet-apotek" || text === "internetapotek") return "online";
	return null;
}

/** The header names the import reads, by the column's key. */
const HEADERS = {
	pharmacy: /^apoteksnummer\b/i,
	branch: /^filialnummer\b/i,
	name: /^virksomhedsnavn$/i,
	street: /^adresselinje 1$/i,
	postcode: /^postnummer$/i,
	town: /^by$/i,
	role: /^enhedsrolle navn$/i,
} as const;

type Columns = Record<keyof typeof HEADERS, number>;

/** The columns of a header row, or null when it is not the list's header. */
function columnsOf(cells: readonly string[]): Columns | null {
	const columns: Partial<Columns> = {};
	for (const [index, cell] of cells.entries()) {
		const text = clean(cell);
		for (const [key, pattern] of Object.entries(HEADERS) as [keyof Columns, RegExp][]) {
			if (columns[key] === undefined && pattern.test(text)) columns[key] = index;
		}
	}
	return Object.keys(HEADERS).every((key) => columns[key as keyof Columns] !== undefined)
		? (columns as Columns)
		: null;
}

/** Numbers as the workbook stores them (`3`, `3.0`). */
const number = (value: string) => clean(value).replace(/\.0+$/, "");

/**
 * Parses the workbook. Throws when it is not a spreadsheet or has no header row with the columns
 * read (a changed layout is a broken file, not unusual rows).
 */
export async function parseDkList(data: Buffer): Promise<ParseResult> {
	const result = emptyResult();
	let columns: Columns | null = null;
	const seen = new Set<string>();
	for await (const { rowNo, cells } of xlsxRows(data)) {
		if (!columns) {
			columns = columnsOf(cells);
			if (!columns && rowNo > 20) break;
			continue;
		}
		if (cells.every((cell) => !clean(cell))) continue;
		result.lines++;
		const cell = (key: keyof Columns) => clean(cells[columns?.[key] ?? -1]);
		const pharmacy = number(cell("pharmacy"));
		const branch = number(cell("branch"));
		const sample = `${pharmacy}|${branch}`;
		const role = cell("role");
		result.counters.roles[role || "(none)"] = (result.counters.roles[role || "(none)"] ?? 0) + 1;
		const kind = kindOfRole(role);
		if (kind === "online") {
			skip(result, "online");
			continue;
		}
		if (!kind) {
			quarantine(result, rowNo, "unknown role", sample);
			continue;
		}
		const nationalId = dkPharmacyKey(pharmacy, branch);
		if (!nationalId) {
			quarantine(result, rowNo, "numbers", sample);
			continue;
		}
		// A pharmacy has no branch number, a branch has one: anything else is a broken row.
		if ((kind === DK_PHARMACY_BRANCH) !== nationalId.includes("f")) {
			quarantine(result, rowNo, "role and numbers disagree", sample);
			continue;
		}
		const postcode = normalizeDkPostcode(number(cell("postcode")));
		if (!postcode) {
			quarantine(result, rowNo, "postcode", sample);
			continue;
		}
		const name = cell("name");
		const street = cell("street");
		const town = cell("town");
		if (!name || !street || !town) {
			quarantine(result, rowNo, "name or address missing", sample);
			continue;
		}
		if (seen.has(nationalId)) {
			skip(result, "duplicate");
			continue;
		}
		seen.add(nationalId);
		result.rows.push({
			lineNo: rowNo,
			nationalId,
			professionCode: kind,
			name,
			street,
			postcode,
			town,
		});
		result.counters.kinds[kind] = (result.counters.kinds[kind] ?? 0) + 1;
	}
	if (!columns) throw new Error("not the list of receptekspederende enheder: no header row");
	return result;
}
