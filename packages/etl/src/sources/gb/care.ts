/**
 * The care registers of Scotland and Northern Ireland, and Scotland's NHS hospitals, all under the
 * Open Government Licence:
 *
 * - the Care Inspectorate's Datastore (Scotland, monthly CSV, linked from
 *   https://www.careinspectorate.scot/resources-data/data-and-statistics/datastore): its care home
 *   services for adults that are active and on its public list (`CareService` "Care Home Service",
 *   `Subtype` not "Children & Young People", `ServiceStatus` "Active", `PublicList` "Yes"). Read:
 *   `CSNumber`, `ServiceName`, `Address_line_1`–`4`, `Service_town`, `Service_Postcode`,
 *   `Service_Phone_Number`. Never read: `Manager_Name`, `Eforms_email_address`, `ServiceProvider`
 *   (it can be an individual);
 * - the RQIA's "RQIA Registered Services" (Northern Ireland, monthly XLSX on OpenDataNI): its
 *   nursing (NH) and residential (RC) care homes. Read: `Service Name` (the service number in
 *   brackets: `Abbey View Care Home (1044)`), `Address Line1`–`2`, `Town`, `Postcode`, `Phone`,
 *   `Service Type`. Never read: `Current Manager`, `Provider`;
 * - Public Health Scotland's "Current NHS Hospitals in Scotland" (CSV on opendata.nhs.scot):
 *   `HospitalCode`, `HospitalName`, `AddressLine1`–`4`, `Postcode`, `CouncilArea` (an ONS code).
 *
 * A name that names a person is shown under the home's address (`serviceDisplayName`), and a
 * mobile number is not kept.
 */
import { isValidGbSourceId, normalizeGbPostcode, toE164Gb } from "@apercura/core";
import { GB_CARE_HOME, GB_HOSPITAL } from "@apercura/core/taxonomy";
import { mapColumns } from "../../lib/text";
import { xlsxRows } from "../../lib/xlsx";
import { isMobileGb } from "./cqc";
import { PRACTICE_KIND_NAMES, serviceDisplayName, titleCaseGb, trailingBracket } from "./names";
import { SECURE_SETTING } from "./ods";
import {
	CROWN_DEPENDENCY,
	csvRecords,
	decodeText,
	emptyResult,
	field,
	type ParseResult,
	quarantine,
	skip,
} from "./types";

const CI_COLUMNS = {
	id: "CSNumber",
	service: "CareService",
	subtype: "Subtype",
	name: "ServiceName",
	address1: "Address_line_1",
	address2: "Address_line_2",
	address3: "Address_line_3",
	address4: "Address_line_4",
	town: "Service_town",
	postcode: "Service_Postcode",
	phone: "Service_Phone_Number",
	status: "ServiceStatus",
	publicList: "PublicList",
} as const;

/** The care homes of the Care Inspectorate's datastore, for adults, open and listed publicly. */
export function parseCareInspectorate(data: Buffer | string): ParseResult {
	const result = emptyResult("ci-care");
	const text = typeof data === "string" ? data : decodeText(data);
	let columns: Record<keyof typeof CI_COLUMNS, number> | null = null;
	const seen = new Set<string>();
	for (const { lineNo, fields } of csvRecords(text)) {
		if (columns === null) {
			columns = mapColumns("ci-care", fields, CI_COLUMNS);
			continue;
		}
		const get = (key: keyof typeof CI_COLUMNS) => field(fields[columns?.[key] ?? -1]);
		if (fields.every((value) => value.trim() === "")) continue;
		result.lines++;
		if (get("service") !== "Care Home Service") {
			skip(result, "not a care home service");
			continue;
		}
		// Children's homes: their addresses are not published, to keep the children safe.
		if (/^children/i.test(get("subtype") ?? "")) {
			skip(result, "children and young people's care home");
			continue;
		}
		if (get("status") !== "Active") {
			skip(result, "not active");
			continue;
		}
		if (get("publicList") !== "Yes") {
			skip(result, "not on the Care Inspectorate's public list");
			continue;
		}
		const id = (get("id") ?? "").toUpperCase();
		if (!isValidGbSourceId("GB-CI", id)) {
			quarantine(result, lineNo, "invalid service number", []);
			continue;
		}
		if (seen.has(id)) {
			skip(result, "duplicate service");
			continue;
		}
		seen.add(id);
		const postcode = normalizeGbPostcode(get("postcode"));
		if (!postcode) {
			quarantine(result, lineNo, "invalid postcode", [id]);
			continue;
		}
		const lines = (["address1", "address2", "address3", "address4"] as const)
			.map(get)
			.filter((line): line is string => line !== null);
		const town = get("town");
		const { name, minimised } = serviceDisplayName(
			get("name"),
			lines,
			town,
			PRACTICE_KIND_NAMES[GB_CARE_HOME] ?? "",
		);
		if (minimised) result.minimised++;
		const phone = toE164Gb(get("phone"));
		result.rows.push({
			source: "gb-ci",
			lineNo,
			idScheme: "GB-CI",
			nationalId: id,
			professionCode: GB_CARE_HOME,
			name,
			minimised,
			siteKey: id,
			siteName: null,
			street: lines.length > 0 ? lines.map(titleCaseGb).join(", ") : null,
			town: town ? titleCaseGb(town) : null,
			localities: lines.slice(1).reverse().map(titleCaseGb),
			postcode,
			phone: isMobileGb(phone) ? null : phone,
			ladCode: null,
			ladName: null,
			main: true,
		});
	}
	if (columns === null) throw new Error("ci-care: empty file");
	return result;
}

const RQIA_COLUMNS = {
	name: "Service Name",
	address1: "Address Line1",
	address2: "Address Line2",
	town: "Town",
	postcode: "Postcode",
	phone: "Phone",
	type: "Service Type",
} as const;

/** The RQIA's kinds of service that are care homes (nursing and residential). */
const RQIA_CARE_HOMES = /^(?:Nursing \(NH\)|Residential \(RC\))$/;

/** The care homes of the RQIA's register (an XLSX workbook, its first sheet). */
export async function parseRqia(data: Buffer): Promise<ParseResult> {
	const result = emptyResult("rqia");
	let columns: Record<keyof typeof RQIA_COLUMNS, number> | null = null;
	const seen = new Set<string>();
	const homes = new Set<string>();
	for await (const { rowNo, cells } of xlsxRows(data)) {
		if (columns === null) {
			columns = mapColumns("rqia", cells, RQIA_COLUMNS);
			continue;
		}
		const get = (key: keyof typeof RQIA_COLUMNS) => field(cells[columns?.[key] ?? -1]);
		if (cells.every((value) => value.trim() === "")) continue;
		result.lines++;
		if (!RQIA_CARE_HOMES.test(get("type") ?? "")) {
			skip(result, "not a care home (agency, day care, independent hospital or clinic)");
			continue;
		}
		// The service's number closes its name, in brackets (`Abbey View Care Home (1044)`).
		const published = get("name") ?? "";
		const bracket = trailingBracket(published);
		const id = bracket?.inner.trim() ?? "";
		if (!bracket || !isValidGbSourceId("GB-RQIA", id)) {
			quarantine(result, rowNo, "no service number", []);
			continue;
		}
		if (seen.has(id)) {
			skip(result, "duplicate service");
			continue;
		}
		seen.add(id);
		const postcode = normalizeGbPostcode(get("postcode"));
		if (!postcode) {
			quarantine(result, rowNo, "invalid postcode", [id]);
			continue;
		}
		const lines = (["address1", "address2"] as const)
			.map(get)
			.filter((line): line is string => line !== null);
		const town = get("town");
		const { name, minimised } = serviceDisplayName(
			published.slice(0, bracket.index),
			lines,
			town,
			PRACTICE_KIND_NAMES[GB_CARE_HOME] ?? "",
		);
		// A home registered for nursing and for residential care: one page, the first service's.
		const home = `${name.toUpperCase()}|${postcode}`;
		if (homes.has(home)) {
			skip(result, "same home registered twice (nursing and residential)");
			continue;
		}
		homes.add(home);
		if (minimised) result.minimised++;
		const phone = toE164Gb(get("phone"));
		result.rows.push({
			source: "gb-rqia",
			lineNo: rowNo,
			idScheme: "GB-RQIA",
			nationalId: id,
			professionCode: GB_CARE_HOME,
			name,
			minimised,
			siteKey: id,
			siteName: null,
			street: lines.length > 0 ? lines.map(titleCaseGb).join(", ") : null,
			town: town ? titleCaseGb(town) : null,
			localities: lines.slice(1).map(titleCaseGb),
			postcode,
			phone: isMobileGb(phone) ? null : phone,
			ladCode: null,
			ladName: null,
			main: true,
		});
	}
	if (columns === null) throw new Error("rqia: empty workbook");
	return result;
}

const HOSPITAL_COLUMNS = {
	id: "HospitalCode",
	name: "HospitalName",
	address1: "AddressLine1",
	address2: "AddressLine2",
	address3: "AddressLine3",
	address4: "AddressLine4",
	postcode: "Postcode",
	council: "CouncilArea",
} as const;

/** Public Health Scotland's current NHS hospitals. */
export function parsePhsHospitals(data: Buffer | string): ParseResult {
	const result = emptyResult("phs-hosp");
	const text = typeof data === "string" ? data : decodeText(data);
	let columns: Record<keyof typeof HOSPITAL_COLUMNS, number> | null = null;
	const seen = new Set<string>();
	for (const { lineNo, fields } of csvRecords(text)) {
		if (columns === null) {
			columns = mapColumns("phs-hosp", fields, HOSPITAL_COLUMNS);
			continue;
		}
		const get = (key: keyof typeof HOSPITAL_COLUMNS) => field(fields[columns?.[key] ?? -1]);
		if (fields.every((value) => value.trim() === "")) continue;
		result.lines++;
		const id = (get("id") ?? "").toUpperCase();
		if (!isValidGbSourceId("GB-PHS-HOSP", id)) {
			quarantine(result, lineNo, "invalid hospital code", [id]);
			continue;
		}
		if (seen.has(id)) {
			skip(result, "duplicate hospital");
			continue;
		}
		seen.add(id);
		const published = get("name");
		if (SECURE_SETTING.test(published ?? "")) {
			skip(result, "secure setting (prison, removal centre)");
			continue;
		}
		const postcode = normalizeGbPostcode(get("postcode"));
		if (!postcode) {
			quarantine(result, lineNo, "invalid postcode", [id]);
			continue;
		}
		if (CROWN_DEPENDENCY.test(postcode)) {
			skip(result, "outside the UK (Crown Dependencies)");
			continue;
		}
		// `Kilwinning Road, Irvine`, `Lamlash, Isle of Arran`, `Kilmarnock Road, Kilmarnock, ,
		// Ayrshire`: the street or the village, then the town, then the island or the county.
		const lines = (["address1", "address2", "address3", "address4"] as const)
			.map(get)
			.filter((line): line is string => line !== null);
		const town = lines.length > 1 ? (lines[1] ?? null) : null;
		const street = lines[0] ?? null;
		const { name, minimised } = serviceDisplayName(
			published,
			street ? [street] : [],
			town,
			PRACTICE_KIND_NAMES[GB_HOSPITAL] ?? "",
		);
		if (minimised) result.minimised++;
		const council = get("council");
		result.rows.push({
			source: "gb-phs-hosp",
			lineNo,
			idScheme: "GB-PHS-HOSP",
			nationalId: id,
			professionCode: GB_HOSPITAL,
			name,
			minimised,
			siteKey: id,
			siteName: null,
			street: street ? titleCaseGb(street) : null,
			town: town ? titleCaseGb(town) : null,
			localities: [...lines.slice(2), ...(street ? [street] : [])].map(titleCaseGb),
			postcode,
			phone: null,
			ladCode: council && /^S12\d{6}$/.test(council) ? council : null,
			ladName: null,
			main: true,
		});
	}
	if (columns === null) throw new Error("phs-hosp: empty file");
	return result;
}
