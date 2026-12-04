/**
 * ZZZS's workbook of the personal doctors' locations (`LokacijeZdrDelavcevOC.xlsx`, regenerated
 * every day at a stable address): one row per personal doctor, activity, contract and location of
 * the provider, with the location's address and phone. It names no doctor, but its doctor number
 * is the lists' `Šifra zdravnika`, so a list's row (doctor, provider, activity) finds the places
 * where that doctor actually works: a health station (zdravstvena postaja) rather than the health
 * centre's seat the lists give. No licence is stated with it; its re-use was requested from ZZZS
 * on 3 December 2026 (docs/data-requests/si.md). Pure parsing and matching here; the run fetches.
 */
import { isValidSiSourceId, toE164Si } from "@apercura/core";
import { siProfessionOfActivity } from "@apercura/core/taxonomy";
import { xlsxRows } from "../../lib/xlsx";
import { foldLabel } from "./names";
import { quarantine, type SiLocationRow, type SiLocationsResult, type SiRow, skip } from "./types";
import { codeOf, foldSl, sheetDate, splitPlace } from "./zzzs";

/** The workbook's address: stable, regenerated every day. */
export const ZZZS_LOCATIONS_URL = "https://api.zzzs.si/lokacijeOC/LokacijeZdrDelavcevOC.xlsx";

/** The headers the workbook must have (folded, their line breaks as spaces), by field. */
const HEADERS = {
	activityCode: "sifra zzzs dejavnosti",
	contractCode: "rizddz stevilka pogodbenega izvajalca",
	doctorCode: "rizddz stevilka izbranega osebnega zdravnika",
	providerCode: "rizddz stevilka izvajalca",
	locationNo: "rizddz stevilka lokacije izvajalca",
	street: "ulica in hisna stevilka lokacije",
	settlement: "naselje lokacije",
	place: "postna stevilka in naziv poste lokacije",
	phone: "telefonska stevilka",
} as const;

type Column = keyof typeof HEADERS;

/** The column of each field in a header row, or null when the row is not the header. */
function headerColumns(cells: readonly string[]): Record<Column, number> | null {
	const folded = cells.map((cell) => foldSl(cell));
	const columns: Partial<Record<Column, number>> = {};
	for (const [field, header] of Object.entries(HEADERS) as [Column, string][]) {
		const index = folded.indexOf(header);
		if (index < 0) return null;
		columns[field] = index;
	}
	return columns as Record<Column, number>;
}

/** A text cell without its runs of spaces, or null when empty. */
const text = (value: string) => value.replace(/\s+/g, " ").trim() || null;

/**
 * The first number of a phone cell, in E.164: the cell as a whole, else its first part that
 * reads, the workbook writing two numbers apart with spaces only (`01/70-50-162 01/70-50-100`,
 * `017886817    051300415`, `(01) 70-50-100 (01) 70-50-180`).
 */
export function locationPhone(raw: string): string | null {
	const whole = toE164Si(raw);
	if (whole) return whole;
	for (const part of raw.trim().split(/\s{2,}|\s+(?=\(0)|\s+(?=0\d\s*\/)/)) {
		const phone = toE164Si(part);
		if (phone) return phone;
	}
	return null;
}

/**
 * Parses the workbook: its date from the lines above the header, then one row per doctor,
 * activity, contract and location. A line of an activity no imported list has (a care home's
 * practice, `302002`) is skipped; a line with an unreadable doctor or provider number, or with
 * no address, is quarantined. A phone that is no plausible Slovenian number is dropped and
 * counted, the row kept. Throws when the file is not a workbook or has no header with the
 * workbook's columns.
 */
export async function parseZzzsLocations(archive: Buffer): Promise<SiLocationsResult> {
	const result: SiLocationsResult = {
		dataDate: null,
		lines: 0,
		rows: [],
		quarantined: [],
		skipped: {},
		unreadablePhones: 0,
	};
	let columns: Record<Column, number> | null = null;
	for await (const { rowNo, cells } of xlsxRows(archive)) {
		if (!columns) {
			columns = headerColumns(cells);
			if (!columns && !result.dataDate) {
				for (const cell of cells) {
					const date = sheetDate(cell);
					if (date) {
						result.dataDate = date;
						break;
					}
				}
			}
			continue;
		}
		const cell = (column: Column) => (cells[columns?.[column] ?? -1] ?? "").trim();
		if (cells.every((value) => value.trim() === "")) continue;
		result.lines++;
		const activityCode = codeOf(cell("activityCode")) ?? "";
		const contractCode = codeOf(cell("contractCode"));
		const doctorCode = codeOf(cell("doctorCode"));
		const providerCode = codeOf(cell("providerCode"));
		const locationNo = codeOf(cell("locationNo"));
		const codes = [
			activityCode,
			contractCode ?? "",
			doctorCode ?? "",
			providerCode ?? "",
			locationNo ?? "",
		];
		if (!siProfessionOfActivity(activityCode)) {
			skip(result, `activity ${activityCode || "none"}`);
			continue;
		}
		if (!doctorCode || !isValidSiSourceId(doctorCode)) {
			quarantine(result, rowNo, "doctor code", codes);
			continue;
		}
		if (!contractCode || contractCode === "0" || !providerCode || locationNo === null) {
			quarantine(result, rowNo, "provider code", codes);
			continue;
		}
		const { postcode, postOffice } = splitPlace(cell("place"));
		const street = text(cell("street"));
		if (!street || !postcode) {
			quarantine(result, rowNo, "address", codes);
			continue;
		}
		const rawPhone = cell("phone");
		const phone = rawPhone ? locationPhone(rawPhone) : null;
		if (rawPhone && !phone) result.unreadablePhones++;
		result.rows.push({
			lineNo: rowNo,
			activityCode,
			contractCode,
			doctorCode,
			providerCode,
			locationNo,
			street,
			settlement: text(cell("settlement")),
			postcode,
			postOffice,
			phone,
		});
	}
	if (!columns) throw new Error("no header row with the workbook's columns");
	return result;
}

/** Where a row of the lists is practised: an address, and the location's phone when known. */
export type SiPracticeAddress = {
	street: string | null;
	postcode: string | null;
	postOffice: string | null;
	/** The settlement the workbook names (`BOVEC`), a hint for the locator; null for the lists'. */
	settlement: string | null;
	phone: string | null;
	/** Whether the address is the workbook's (else the lists' provider seat). */
	fromLocations: boolean;
};

const addressKey = (street: string | null, postcode: string | null) =>
	`${foldLabel(street ?? "")}|${postcode ?? ""}`;

/**
 * The workbook's rows, indexed for the lists' rows. A row of the lists (doctor, provider,
 * activity) takes the workbook's locations of the same doctor and activity under the same
 * contract (`RIZDDZ številka pogodbenega izvajalca` is the lists' `Šifra izvajalca`), or, when
 * the provider's numbers differ, the location of the same doctor and activity at the very
 * address the list gives (its phone, then). A row the workbook does not know keeps the lists'
 * address.
 */
export class SiLocations {
	private readonly byContract = new Map<string, SiLocationRow[]>();
	private readonly byDoctor = new Map<string, SiLocationRow[]>();

	constructor(rows: readonly SiLocationRow[]) {
		for (const row of rows) {
			const contract = `${row.doctorCode}|${row.contractCode}|${row.activityCode}`;
			this.byContract.set(contract, [...(this.byContract.get(contract) ?? []), row]);
			const doctor = `${row.doctorCode}|${row.activityCode}`;
			this.byDoctor.set(doctor, [...(this.byDoctor.get(doctor) ?? []), row]);
		}
	}

	/** The workbook's rows of a list's row, each address once, in the workbook's order. */
	matches(
		row: Pick<SiRow, "nationalId" | "providerCode" | "activityCode" | "street" | "postcode">,
	) {
		const contract = this.byContract.get(
			`${row.nationalId}|${row.providerCode}|${row.activityCode}`,
		);
		const own = addressKey(row.street, row.postcode);
		const found =
			contract ??
			(this.byDoctor.get(`${row.nationalId}|${row.activityCode}`) ?? []).filter(
				(location) => addressKey(location.street, location.postcode) === own,
			);
		const seen = new Set<string>();
		return found.filter((location) => {
			const key = addressKey(location.street, location.postcode);
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		});
	}

	/**
	 * The addresses a list's row is practised at: the workbook's locations of that doctor and
	 * activity (several when the doctor works at several), else the list's own address.
	 */
	addressesOf(row: SiRow): SiPracticeAddress[] {
		const matches = this.matches(row);
		if (matches.length === 0) return [listAddress(row)];
		return matches.map((location) => ({
			street: location.street,
			postcode: location.postcode,
			postOffice: location.postOffice,
			settlement: location.settlement,
			phone: location.phone,
			fromLocations: true,
		}));
	}
}

/** The address a list gives for a row: the provider's seat, without a phone. */
export function listAddress(row: SiRow): SiPracticeAddress {
	return {
		street: row.street,
		postcode: row.postcode,
		postOffice: row.postOffice,
		settlement: null,
		phone: null,
		fromLocations: false,
	};
}
