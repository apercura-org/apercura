/**
 * RIVM's list of hospital locations (VZinfo.nl, "Ziekenhuislocaties 2026", published once a year
 * as a workbook, free to reuse with the credit "Bron: VZinfo.nl, RIVM"): its sheet
 * "Ziekenhuislocaties 2026" holds one row per location, with RIVM's location and organisation
 * numbers (`Locnr`, `Organisatienummer`), the location's and the organisation's names, its street,
 * number, postcode (written `4462 RA` or `4462RA`) and town, and its kind (`Type`): a general,
 * academic or children's hospital, or an outpatient clinic (buitenpolikliniek). The sheet
 * "Toelichting" explains the columns and gives the reference month ("Peildatum: maart 2026").
 *
 * A location is keyed by its location number. A general, academic or children's hospital is a
 * hospital; an outpatient clinic is a kind of its own, the hospital's clinic away from its main
 * sites. The organisation's name is not printed: the location's name says it.
 */
import { normalizeNlPostcode } from "@apercura/core";
import { NL_HOSPITAL, NL_OUTPATIENT_CLINIC } from "@apercura/core/taxonomy";
import { xlsxRows, xlsxSheets } from "../../lib/xlsx";
import { clean, columnsOf, houseNumberOf, townName } from "./text";
import {
	emptyResult,
	NL_HOSPITAL_TYPES,
	type NlHospitalType,
	type ParseResult,
	quarantine,
	skip,
} from "./types";

const COLUMNS = {
	number: ["Locnr"],
	name: ["Naam", "Naam ziekenhuislocatie"],
	street: ["Straat"],
	houseNumber: ["Nummer", "Huisnummer"],
	postcode: ["Postcode"],
	town: ["Plaats"],
	type: ["Type"],
} as const;

/** The sheet of the locations: its name starts with "Ziekenhuislocaties" (and the year). */
const LOCATIONS_SHEET = (name: string) => /^\s*ziekenhuis\s*locaties/i.test(name);

/** The reference month the explanation sheet gives ("Peildatum: maart 2026" → `2026-03`), if any. */
export function referenceMonth(text: string): string | null {
	const months = [
		"januari",
		"februari",
		"maart",
		"april",
		"mei",
		"juni",
		"juli",
		"augustus",
		"september",
		"oktober",
		"november",
		"december",
	];
	const match = /peildatum:?\s*([a-z]+)\s+(\d{4})/i.exec(text);
	const month = match ? months.indexOf((match[1] ?? "").toLowerCase()) : -1;
	return match && month >= 0 ? `${match[2]}-${String(month + 1).padStart(2, "0")}` : null;
}

/** The kind of a location as the list writes it (`Algemeen ziekenhuis`), or null for another. */
function hospitalTypeOf(value: string): NlHospitalType | null {
	const wanted = value.toLowerCase();
	return NL_HOSPITAL_TYPES.find((type) => type.toLowerCase() === wanted) ?? null;
}

/** Reads the workbook. Throws when it is not RIVM's list (no sheet, a missing column, no row). */
export async function parseHospitals(data: Buffer): Promise<ParseResult & { asOf: string | null }> {
	const result = emptyResult("ziekenhuizen");
	const sheets = xlsxSheets(data);
	if (!sheets.some((sheet) => LOCATIONS_SHEET(sheet.name))) {
		throw new Error("not RIVM's list of hospital locations: no sheet Ziekenhuislocaties");
	}
	let asOf: string | null = null;
	const explanation = sheets.find((sheet) => /toelichting/i.test(sheet.name));
	if (explanation) {
		for await (const { cells } of xlsxRows(data, explanation.name)) {
			asOf ??= referenceMonth(cells.join(" "));
		}
	}
	let columns: Record<keyof typeof COLUMNS, number> | null = null;
	const seen = new Set<string>();
	for await (const { rowNo, cells } of xlsxRows(data, LOCATIONS_SHEET)) {
		if (!columns) {
			if (!cells.some((cell) => clean(cell).toLowerCase() === "locnr")) continue;
			columns = columnsOf(cells, COLUMNS, "list of hospital locations");
			continue;
		}
		const read = (key: keyof typeof COLUMNS) => clean(cells[columns?.[key] ?? -1]);
		if (cells.every((cell) => !clean(cell))) continue;
		result.lines++;
		const number = read("number");
		if (!/^\d{6}$/.test(number)) {
			quarantine(result, rowNo, "no location number", number || String(rowNo));
			continue;
		}
		if (seen.has(number)) {
			skip(result, "duplicate");
			continue;
		}
		const type = hospitalTypeOf(read("type"));
		if (!type) {
			quarantine(result, rowNo, "unknown kind of location", number);
			continue;
		}
		const name = read("name");
		const postcode = normalizeNlPostcode(read("postcode"));
		const streetName = read("street");
		if (!name || !postcode || !streetName) {
			quarantine(result, rowNo, name ? "no address" : "no name", number);
			continue;
		}
		seen.add(number);
		const houseNumber = read("houseNumber");
		const street = clean(`${streetName} ${houseNumber}`);
		result.rows.push({
			source: "ziekenhuizen",
			lineNo: rowNo,
			idScheme: "NL-RIVM",
			nationalId: number,
			professionCode: type === "Buitenpolikliniek" ? NL_OUTPATIENT_CLINIC : NL_HOSPITAL,
			name,
			street,
			houseNumber: houseNumberOf(`${streetName.replace(/\d/g, "")} ${houseNumber}`),
			postcode,
			town: townName(read("town")),
			hospitalType: type,
		});
	}
	if (!columns) throw new Error("not RIVM's list of hospital locations: no header row");
	if (result.lines === 0) throw new Error("not RIVM's list of hospital locations: no row");
	return { ...result, asOf };
}
