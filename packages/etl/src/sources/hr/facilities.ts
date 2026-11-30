/**
 * The health insurer's lists of the institutions and private practices it contracts (HZZO,
 * "Ugovoreni subjekti", under HZZO's Otvorena dozvola), beyond its lists of doctors:
 * - outpatient specialist care with addresses ("Ugovoreni sadržaji izvanbolničke
 *   specijalističko-konzilijarne zdravstvene zaštite s adresama"): a workbook of three sheets,
 *   the specialist activities (`izvanbolnički skzz`), the MR, CT and ultrasound units
 *   (`dijagnostika MR, CT, UZV`) and home physiotherapy (`fizikalna u kući`), one row per
 *   institution, location and activity;
 * - home nursing ("Popis ugovorenih zdravstvenih njega u RH"): one row per provider and
 *   municipality it serves, with the provider's seat, and a total row per provider;
 * - primary-care laboratories ("Popis ugovorenih laboratorija PZZ-a u RH"): one row per
 *   laboratory.
 *
 * A row names an institution or a private practice, never a doctor apart from it: a page is the
 * institution, keyed by its code in the list (`Šifra ustanove/privatne prakse`). Pure parsing
 * here; the run fetches, the batch (`../../merge-hr.ts`) groups the rows of one code into a page.
 *
 * What a page does not need is never read into a row: the ownership (Državno, Privatno), the
 * status of the premises, the number of contracted surgeries, nurses or physiotherapists, the
 * diagnostic procedures' codes and the lists' notes.
 */
import type { HrFacilityIdScheme } from "@apercura/core";
import {
	HR_HOME_NURSING,
	HR_HOME_PHYSIOTHERAPY,
	HR_LABORATORY,
	hrSpecialistKindOfType,
} from "@apercura/core/taxonomy";
import { xlsxRows, xlsxSheets } from "../../lib/xlsx";
import { codeOf } from "./hzzo";
import { foldLabel } from "./names";
import { type HrFacilitySourceId, type QuarantinedLine, quarantine, skip } from "./types";

/** Where an institution works, as its list writes it. */
export type HrFacilityLocation = {
	/** The settlement or town (`Osijek`, `GAREŠNICA`). */
	settlement: string | null;
	/** The town or municipality, when the list names it apart (`GRUBIŠNO POLJE`), else the settlement's. */
	municipality: string | null;
	/** The street and number in one cell, as the outpatient list writes it (`Drinska 8`). */
	line: string | null;
	/** The street and its number apart, as the nursing and laboratory lists write them. */
	street: string | null;
	number: string | null;
	/** The post office's code, when the list gives it (`43280`). */
	postcode: string | null;
};

export type HrFacilityRow = {
	source: HrFacilitySourceId;
	/** Row of the worksheet, from 1. */
	lineNo: number;
	/** The worksheet the row comes from. */
	sheet: string;
	idScheme: HrFacilityIdScheme;
	/** The institution's code in the list, nine digits, leading zeros kept. */
	nationalId: string;
	/** The institution's name as published, its spaces and quotes tidied. */
	name: string;
	professionCode: string;
	/** The insurer's office (`PU Bjelovar`, `Slavonski Brod`): the counties the institution is in. */
	office: string;
	locations: HrFacilityLocation[];
	/** The contracted activity (`Šifra djelatnosti`, `Djelatnost`), without the list's footnote marks. */
	activity: { code: string | null; label: string } | null;
	/** The town or municipality a home nursing provider serves, as the list writes it. */
	area: string | null;
};

export type HrFacilityParseResult = {
	source: HrFacilitySourceId;
	/** Data lines of the worksheets (rows naming an institution, or failing to). */
	lines: number;
	rows: HrFacilityRow[];
	quarantined: QuarantinedLine[];
	/** Lines left out on purpose, by reason (a provider's total, a note). */
	skipped: Record<string, number>;
};

/** Whitespace collapsed, the quotes a cell is wrapped in dropped (`"Poliklinika X"` → `Poliklinika X`). */
export function tidy(value: string | undefined): string {
	const text = (value ?? "").replace(/\s+/g, " ").trim();
	return /^"[^"]*"$/.test(text) ? text.slice(1, -1).trim() : text;
}

/**
 * An activity's name without the list's footnote marks (`ortodoncija20` → `ortodoncija`,
 * `oralna kirurgija*` → `oralna kirurgija`, `ortodoncija/ ortodoncija18` → `ortodoncija`).
 */
export function activityLabel(value: string): string {
	const parts = tidy(value)
		.split("/")
		.map((part) =>
			part
				.trim()
				.replace(/[\d*]+$/, "")
				.trim(),
		)
		.filter(Boolean);
	const unique = [...new Set(parts.map((part) => part.toLocaleLowerCase("hr")))];
	return unique.length === 1 ? (parts[0] ?? "") : parts.join(" / ");
}

type Matcher = (label: string) => boolean;

const is =
	(...labels: string[]): Matcher =>
	(label) =>
		labels.includes(label);
const startsWith =
	(prefix: string): Matcher =>
	(label) =>
		label.startsWith(prefix);

/**
 * The columns of a header, when every one `required` names is found: a header of one row, or of
 * two (a heading over its sub-headings, `Adresa sjedišta` over `HPT broj`, `Naselje`…), each
 * column named by its sub-heading, else by its heading.
 */
function headerColumns<K extends string>(
	previous: readonly string[] | null,
	current: readonly string[],
	required: Readonly<Record<K, Matcher>>,
	optional: Readonly<Record<string, Matcher>> = {},
): (Record<K, number> & Record<string, number>) | null {
	const width = Math.max(current.length, previous?.length ?? 0);
	const labels = Array.from(
		{ length: width },
		(_, index) => foldLabel(current[index] ?? "") || foldLabel(previous?.[index] ?? ""),
	);
	const columns: Record<string, number> = {};
	for (const [key, match] of Object.entries(required) as [K, Matcher][]) {
		const index = labels.findIndex(match);
		if (index < 0) return null;
		columns[key] = index;
	}
	for (const [key, match] of Object.entries(optional)) {
		columns[key] = labels.findIndex(match);
	}
	return columns as Record<K, number> & Record<string, number>;
}

/** True for a row that only carries text in its first cell: a note under the table. */
const isNote = (cells: readonly string[]) =>
	cells.slice(1).every((cell) => cell.trim() === "") && (cells[0] ?? "").trim() !== "";

/**
 * The towns of a cell that names several (`Split, Makarska, Imotski`, `Pag i Novalja`,
 * `Trogir/Šolta`), without the part of town a town is followed by (`Split (Solin)` → `Split`).
 */
export function townsOf(value: string): string[] {
	return tidy(value)
		.replace(/\s*\([^)]*\)/g, "")
		.split(/\s*[,;/]\s*|\s+i\s+/)
		.map((town) => town.trim())
		.filter(Boolean);
}

/**
 * The street of an outpatient row, without the town it repeats at its end (`Nazorova ulica 23,
 * Pula` in Pula → `Nazorova ulica 23`).
 */
export function streetOfCell(value: string, town: string): string | null {
	let text = tidy(value).replace(/[,;]\s*$/, "");
	const comma = text.lastIndexOf(",");
	if (comma > 0 && foldLabel(text.slice(comma + 1)) === foldLabel(town)) {
		text = text.slice(0, comma).trim();
	}
	return text || null;
}

/**
 * The locations of an outpatient row. A row in one town is one location. A row naming several
 * towns (`Otočac, Senj`) is split when its address cell gives each town an address of its own
 * (`Vladimira Nazora 21, Otočac; Stara cesta 43, Senj`): every part separated by a semicolon ends
 * with one of the row's towns, and every town has its part. Any other row naming several towns
 * reads as null, and is quarantined: its addresses cannot be told apart.
 */
export function outpatientLocations(
	townCell: string,
	streetCell: string | null,
): HrFacilityLocation[] | null {
	const towns = townsOf(townCell);
	const location = (town: string, line: string | null): HrFacilityLocation => ({
		settlement: town,
		municipality: town,
		line,
		street: null,
		number: null,
		postcode: null,
	});
	if (towns.length === 0) return null;
	if (towns.length === 1) {
		const town = towns[0] ?? "";
		return [location(town, streetCell === null ? null : streetOfCell(streetCell, town))];
	}
	// No street column (home physiotherapy): the towns the provider works in, without an address.
	if (streetCell === null) return towns.map((town) => location(town, null));
	const parts = tidy(streetCell)
		.split(";")
		.map((part) => part.trim())
		.filter(Boolean);
	if (parts.length !== towns.length) return null;
	const byTown = new Map(towns.map((town) => [foldLabel(town), town]));
	const found = new Map<string, HrFacilityLocation>();
	for (const part of parts) {
		const comma = part.lastIndexOf(",");
		const town = comma > 0 ? byTown.get(foldLabel(part.slice(comma + 1))) : undefined;
		if (!town || found.has(foldLabel(town))) return null;
		const line = part.slice(0, comma).trim();
		if (!line) return null;
		found.set(foldLabel(town), location(town, line));
	}
	return found.size === towns.length ? [...found.values()] : null;
}

/** A code cell as nine digits (`000103586`, `387538755 `), or null when it is not one. */
const institutionCodeOf = (value: string | undefined) => {
	const code = codeOf(value, 9);
	return code && !/^0+$/.test(code) ? code : null;
};

const OUTPATIENT_COLUMNS = {
	office: is("podrucni ured"),
	type: is("tip"),
	code: startsWith("sifra ustanove"),
	name: startsWith("ustanova"),
	town: is("lokacija rada"),
	activityCode: is("sifra djelatnosti"),
	activity: is("djelatnost"),
};

/**
 * Parses the workbook of outpatient specialist care: every sheet whose header has the list's
 * columns. A sheet with the code of a location and no street is home physiotherapy (a provider
 * per town it works in, `HR-HZZO-FIZIO`); the others are outpatient specialist care
 * (`HR-HZZO-SKZZ`), whose kind is the row's type (`pol`, `ppv`, `dz`…). Notes under a table are
 * skipped; a row without a readable code, type, name, activity or location is quarantined.
 * Throws when no sheet has the list's columns.
 */
export async function parseOutpatientWorkbook(archive: Buffer): Promise<HrFacilityParseResult> {
	const result: HrFacilityParseResult = {
		source: "skzz",
		lines: 0,
		rows: [],
		quarantined: [],
		skipped: {},
	};
	let sheets = 0;
	for (const sheet of xlsxSheets(archive)) {
		let columns: ReturnType<typeof headerColumns<keyof typeof OUTPATIENT_COLUMNS>> = null;
		let previous: string[] | null = null;
		let physiotherapy = false;
		for await (const { rowNo, cells } of xlsxRows(archive, sheet.name)) {
			if (!columns) {
				columns = headerColumns(previous, cells, OUTPATIENT_COLUMNS, {
					street: startsWith("ulica"),
					location: is("sifra lokacije"),
				});
				if (columns) {
					sheets++;
					physiotherapy = (columns.street ?? -1) < 0 && (columns.location ?? -1) >= 0;
				}
				previous = cells;
				continue;
			}
			if (cells.every((value) => value.trim() === "")) continue;
			if (isNote(cells)) {
				skip(result, "note");
				continue;
			}
			const cell = (index: number | undefined) => tidy(cells[index ?? -1]);
			result.lines++;
			const code = institutionCodeOf(cells[columns.code]);
			const codes = [code ?? ""];
			if (!code) {
				quarantine(result, rowNo, "institution code", codes);
				continue;
			}
			const professionCode = physiotherapy
				? HR_HOME_PHYSIOTHERAPY
				: hrSpecialistKindOfType(cell(columns.type));
			if (!professionCode) {
				quarantine(result, rowNo, "type", codes);
				continue;
			}
			const name = cell(columns.name);
			if (!/\p{L}/u.test(name)) {
				quarantine(result, rowNo, "institution name", codes);
				continue;
			}
			const activityCode = codeOf(cell(columns.activityCode), 7);
			const label = activityLabel(cells[columns.activity] ?? "");
			if (!label) {
				quarantine(result, rowNo, "activity", codes);
				continue;
			}
			const locations = outpatientLocations(
				cells[columns.town] ?? "",
				physiotherapy || (columns.street ?? -1) < 0 ? null : (cells[columns.street ?? -1] ?? ""),
			);
			if (!locations) {
				quarantine(
					result,
					rowNo,
					townsOf(cells[columns.town] ?? "").length > 1 ? "several locations" : "location",
					codes,
				);
				continue;
			}
			result.rows.push({
				source: "skzz",
				lineNo: rowNo,
				sheet: sheet.name,
				idScheme: physiotherapy ? "HR-HZZO-FIZIO" : "HR-HZZO-SKZZ",
				nationalId: code,
				name,
				professionCode,
				office: cell(columns.office),
				locations,
				activity: { code: activityCode, label },
				area: null,
			});
		}
	}
	if (sheets === 0) throw new Error("no sheet with the list's columns");
	return result;
}

const NURSING_COLUMNS = {
	office: startsWith("podrucni ured"),
	code: startsWith("sifra ustanove"),
	name: startsWith("naziv ustanove"),
	postcode: is("hpt broj"),
	post: is("hpt naziv"),
	settlement: is("naselje"),
	street: is("ulica"),
	number: is("kucni broj"),
	area: startsWith("opcina grad"),
};

/**
 * Parses the list of contracted home nursing: one row per provider and municipality it serves,
 * with the provider's seat; a provider's total (`… UKUPNO`) and the list's total are skipped. A
 * row without a readable code, name or seat is quarantined. Throws when the file has no header
 * with the list's columns.
 */
export async function parseNursingList(archive: Buffer): Promise<HrFacilityParseResult> {
	const result: HrFacilityParseResult = {
		source: "njega",
		lines: 0,
		rows: [],
		quarantined: [],
		skipped: {},
	};
	let columns: ReturnType<typeof headerColumns<keyof typeof NURSING_COLUMNS>> = null;
	let previous: string[] | null = null;
	for await (const { rowNo, cells } of xlsxRows(archive)) {
		if (!columns) {
			columns = headerColumns(previous, cells, NURSING_COLUMNS);
			previous = cells;
			continue;
		}
		if (cells.every((value) => value.trim() === "")) continue;
		const cell = (index: number) => tidy(cells[index]);
		const name = cell(columns.name);
		if (/ukupno$/.test(foldLabel(name))) {
			skip(result, "total");
			continue;
		}
		result.lines++;
		const code = institutionCodeOf(cells[columns.code]);
		const codes = [code ?? ""];
		if (!code) {
			quarantine(result, rowNo, "institution code", codes);
			continue;
		}
		if (!/\p{L}/u.test(name)) {
			quarantine(result, rowNo, "institution name", codes);
			continue;
		}
		const settlement = cell(columns.settlement) || null;
		const post = cell(columns.post) || null;
		if (!settlement && !post) {
			quarantine(result, rowNo, "address", codes);
			continue;
		}
		const postcode = /^[1-5]\d{4}$/.test(cell(columns.postcode)) ? cell(columns.postcode) : null;
		result.rows.push({
			source: "njega",
			lineNo: rowNo,
			sheet: "",
			idScheme: "HR-HZZO-NJEGA",
			nationalId: code,
			name,
			professionCode: HR_HOME_NURSING,
			office: cell(columns.office),
			locations: [
				{
					settlement: settlement ?? post,
					// The post office's town: the seat's municipality more often than not.
					municipality: post ?? settlement,
					line: null,
					street: cell(columns.street) || null,
					number: cell(columns.number) || null,
					postcode,
				},
			],
			activity: null,
			area: cell(columns.area) || null,
		});
	}
	if (!columns) throw new Error("no header rows with the list's columns");
	return result;
}

const LABORATORY_COLUMNS = {
	office: startsWith("podrucni ured"),
	code: startsWith("sifra ustanove"),
	name: startsWith("naziv ustanove"),
	settlement: is("naselje"),
	municipality: is("opcina"),
	street: is("ulica"),
	number: is("kucni broj"),
};

/**
 * Parses the list of contracted primary-care laboratories: one row per laboratory, at its
 * address. A row without a readable code, name or address is quarantined. Throws when the file
 * has no header with the list's columns.
 */
export async function parseLaboratoryList(archive: Buffer): Promise<HrFacilityParseResult> {
	const result: HrFacilityParseResult = {
		source: "lab",
		lines: 0,
		rows: [],
		quarantined: [],
		skipped: {},
	};
	let columns: ReturnType<typeof headerColumns<keyof typeof LABORATORY_COLUMNS>> = null;
	let previous: string[] | null = null;
	for await (const { rowNo, cells } of xlsxRows(archive)) {
		if (!columns) {
			columns = headerColumns(previous, cells, LABORATORY_COLUMNS);
			previous = cells;
			continue;
		}
		if (cells.every((value) => value.trim() === "")) continue;
		if (isNote(cells)) {
			skip(result, "note");
			continue;
		}
		const cell = (index: number) => tidy(cells[index]);
		result.lines++;
		const code = institutionCodeOf(cells[columns.code]);
		const codes = [code ?? ""];
		if (!code) {
			quarantine(result, rowNo, "institution code", codes);
			continue;
		}
		const name = cell(columns.name);
		if (!/\p{L}/u.test(name)) {
			quarantine(result, rowNo, "institution name", codes);
			continue;
		}
		const settlement = cell(columns.settlement) || null;
		const municipality = cell(columns.municipality) || null;
		if (!settlement && !municipality) {
			quarantine(result, rowNo, "address", codes);
			continue;
		}
		result.rows.push({
			source: "lab",
			lineNo: rowNo,
			sheet: "",
			idScheme: "HR-HZZO-LAB",
			nationalId: code,
			name,
			professionCode: HR_LABORATORY,
			office: cell(columns.office),
			locations: [
				{
					settlement,
					municipality,
					line: null,
					street: cell(columns.street) || null,
					number: cell(columns.number) || null,
					postcode: null,
				},
			],
			activity: null,
			area: null,
		});
	}
	if (!columns) throw new Error("no header rows with the list's columns");
	return result;
}

/** The schemes each list's pages are keyed by (the outpatient workbook's home physiotherapy apart). */
export const HR_FACILITY_SCHEMES_OF: Readonly<
	Record<HrFacilitySourceId, readonly HrFacilityIdScheme[]>
> = {
	skzz: ["HR-HZZO-SKZZ", "HR-HZZO-FIZIO"],
	njega: ["HR-HZZO-NJEGA"],
	lab: ["HR-HZZO-LAB"],
};

/** The parser of each list of institutions. */
export const HR_FACILITY_PARSERS: Readonly<
	Record<HrFacilitySourceId, (archive: Buffer) => Promise<HrFacilityParseResult>>
> = {
	skzz: parseOutpatientWorkbook,
	njega: parseNursingList,
	lab: parseLaboratoryList,
};
