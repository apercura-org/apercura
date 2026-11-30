/**
 * The health insurer's lists of the doctors it contracts in primary care (Hrvatski zavod za
 * zdravstveno osiguranje, "Popis doktora ugovorenih u djelatnosti …", under HZZO's Otvorena
 * dozvola). The insurer's page of contracted providers links about thirty workbooks, at addresses
 * that change with every edition (`web_opca_102026.xlsx`); a run reads the page once, then
 * downloads the four that name doctors (family medicine, pre-school children, women's health,
 * dentistry) and the three that name institutions (`./facilities.ts`). Pure parsing here; the run
 * fetches.
 *
 * What a page does not need is never read into a row: the status of the premises (DZ, zakup,
 * vlastiti prostor), the ownership (Javno, Privatno) and the number of insured persons.
 */
import { isValidHrSourceId } from "@apercura/core";
import { HZZO_LISTS_PAGE } from "@apercura/core/country";
import { decodeXml, xlsxRows } from "../../lib/xlsx";
import { foldLabel } from "./names";
import {
	type HrDoctorSourceId,
	type HrParseResult,
	type HrRow,
	type HrSourceId,
	quarantine,
	skip,
} from "./types";

export { HZZO_LISTS_PAGE };

/** Which list a link of the page is, by the text before it; null for the lists the run does not read. */
export function listOfTitle(title: string): HrSourceId | null {
	const text = foldLabel(title);
	if (text.startsWith("ugovoreni sadrzaji izvanbolnicke specijalisticko konzilijarne")) {
		return text.includes("s adresama") ? "skzz" : null;
	}
	if (text.startsWith("popis ugovorenih zdravstvenih njega")) return "njega";
	if (text.startsWith("popis ugovorenih ljekarni")) return "ljekarne";
	if (text.startsWith("adresar bolnica")) return "bolnice";
	if (
		text.startsWith("popis ugovorene laboratorijske dijagnostike") ||
		text.startsWith("popis ugovorenih laboratorija")
	) {
		return "lab";
	}
	if (!text.startsWith("popis doktora ugovorenih")) return null;
	if (text.includes("obiteljske medicine")) return "opca";
	if (text.includes("predskolske djece")) return "ped";
	if (text.includes("zastite zena")) return "gin";
	if (text.includes("dentalne")) return "dent";
	return null;
}

/**
 * The workbook of each list linked from the page, as absolute addresses. The page writes each
 * list as its title followed by a link whose text is the format (`… opće obiteljske medicine
 * (<a href="…xlsx">.xls</a>)`, in an item of a list): the title is the text between the start
 * of its item (or the previous link) and the link. A list the page does not link is absent (the
 * run leaves it out and says so); throws when a list is linked twice: the page changed and the
 * run must not guess.
 */
export function listLinks(
	html: string,
	base = HZZO_LISTS_PAGE,
): Partial<Record<HrSourceId, string>> {
	const found: Partial<Record<HrSourceId, string>> = {};
	let previousEnd = 0;
	for (const match of html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>[\s\S]*?<\/a>/gi)) {
		const before = html.slice(previousEnd, match.index);
		previousEnd = (match.index ?? 0) + match[0].length;
		const href = decodeXml(match[1] ?? "");
		if (!/\.xlsx?$/i.test(href)) continue;
		const item = before.split(/<(?:li|p|br|td|th|h\d|div|tr)\b[^>]*>/i).at(-1) ?? "";
		const title = decodeXml(item.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
		const list = listOfTitle(title);
		if (!list) continue;
		if (found[list]) throw new Error(`the page links the ${list} list twice`);
		found[list] = new URL(href, base).toString();
	}
	return found;
}

/** The month a workbook's address names (`web_opca_102026.xlsx` → `2026-10`), or null. */
export function editionOfUrl(url: string): string | null {
	const match = /_(0[1-9]|1[0-2])(20\d\d)\.xlsx?$/i.exec(url);
	return match ? `${match[2]}-${match[1]}` : null;
}

/** A code cell as the workbooks store it (`0185671`, `185671.0`), as `length` digits, or null. */
export function codeOf(value: string | undefined, length: number): string | null {
	const match = /^(\d+)(?:\.0+)?$/.exec((value ?? "").trim());
	if (!match?.[1] || match[1].length > length) return null;
	return match[1].padStart(length, "0");
}

/** The words of each list's activity (`Naziv djelat.`), folded: a row of another activity is skipped. */
const ACTIVITY_WORDS: Readonly<Record<HrDoctorSourceId, string>> = {
	opca: "obiteljska medicina",
	ped: "predskolske djece",
	gin: "zastita zena",
	dent: "dentalna",
};

type Columns = {
	office: number;
	institutionCode: number;
	institutionName: number;
	activity: number;
	doctorCode: number;
	lastName: number;
	firstName: number;
	settlement: number;
	street: number;
	number: number;
	municipality: number;
};

/**
 * The columns of the two header rows (`Naziv PU`, `DZ / Koncesionari`, `Naziv djelat.`,
 * `DOKTOR`, then `Šifra`, `Naziv`, `Šifra`, `Prezime`, `Ime`, `Naselje`, `Ulica`, `Br.`, `Grad/
 * općina/ …`), or null when they are not the list's.
 */
function headerColumns(top: readonly string[], sub: readonly string[]): Columns | null {
	const upper = top.map((cell) => foldLabel(cell));
	const lower = sub.map((cell) => foldLabel(cell));
	const office = upper.indexOf("naziv pu");
	const activity = upper.findIndex((cell) => cell.startsWith("naziv djelat"));
	const lastName = lower.indexOf("prezime");
	const firstName = lower.indexOf("ime");
	const institutionCode = lower.indexOf("sifra");
	const institutionName = lower.indexOf("naziv");
	const settlement = lower.indexOf("naselje");
	const street = lower.indexOf("ulica");
	const number = lower.indexOf("br");
	const municipality = lower.findIndex((cell) => cell.startsWith("grad opcina"));
	const columns = {
		office,
		institutionCode,
		institutionName,
		activity,
		doctorCode: lastName - 1,
		lastName,
		firstName,
		settlement,
		street,
		number,
		municipality,
	};
	if (Object.values(columns).some((index) => index < 0)) return null;
	if (lower[lastName - 1] !== "sifra" || lastName - 1 === institutionCode) return null;
	return columns;
}

/**
 * Parses one list's workbook: the two header rows, then one row per doctor and practice. Empty
 * lines are left out; a line whose given name is empty names a team, not a doctor (`OPĆA
 * MEDICINA17 DZ BJELOVARSKO-BILOGORSKE ŽUP.`), and is skipped; a line with an unreadable code is
 * quarantined. Throws when the file is not a workbook or has no header with the list's columns.
 */
export async function parseHzzoList(
	source: HrDoctorSourceId,
	archive: Buffer,
): Promise<HrParseResult> {
	const result: HrParseResult = { source, lines: 0, rows: [], quarantined: [], skipped: {} };
	let columns: Columns | null = null;
	let previous: string[] | null = null;
	for await (const { rowNo, cells } of xlsxRows(archive)) {
		if (!columns) {
			if (previous) columns = headerColumns(previous, cells);
			previous = cells;
			continue;
		}
		if (cells.every((value) => value.trim() === "")) continue;
		const cell = (column: keyof Columns) => (cells[columns?.[column] ?? -1] ?? "").trim();
		result.lines++;
		const institutionCode = codeOf(cell("institutionCode"), 9);
		const doctorCode = codeOf(cell("doctorCode"), 7);
		const codes = [institutionCode ?? "", doctorCode ?? ""];
		if (!foldLabel(cell("activity")).includes(ACTIVITY_WORDS[source])) {
			skip(result, "another activity");
			continue;
		}
		if (!institutionCode || /^0+$/.test(institutionCode)) {
			quarantine(result, rowNo, "institution code", codes);
			continue;
		}
		if (!doctorCode || !isValidHrSourceId(doctorCode)) {
			quarantine(result, rowNo, "doctor code", codes);
			continue;
		}
		const firstName = cell("firstName").replace(/\s+/g, " ");
		const lastName = cell("lastName").replace(/\s+/g, " ");
		if (!/\p{L}/u.test(firstName)) {
			skip(result, "team without a named doctor");
			continue;
		}
		if (!/\p{L}/u.test(lastName) || /\d/.test(`${firstName}${lastName}`)) {
			quarantine(result, rowNo, "doctor name", codes);
			continue;
		}
		const institutionName = cell("institutionName").replace(/\s+/g, " ");
		if (!institutionName) {
			quarantine(result, rowNo, "institution name", codes);
			continue;
		}
		const text = (column: keyof Columns) => cell(column).replace(/\s+/g, " ") || null;
		const settlement = text("settlement");
		const municipality = text("municipality");
		if (!settlement && !municipality) {
			quarantine(result, rowNo, "address", codes);
			continue;
		}
		const row: HrRow = {
			source,
			lineNo: rowNo,
			nationalId: doctorCode,
			lastNameSource: lastName,
			firstNameSource: firstName,
			office: cell("office"),
			institutionCode,
			institutionName,
			settlement,
			street: text("street"),
			number: text("number"),
			municipality,
		};
		result.rows.push(row);
	}
	if (!columns) throw new Error("no header rows with the list's columns");
	return result;
}
