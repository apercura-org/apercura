/**
 * The Care Quality Commission's care directory (England), the weekly CSV of
 * https://www.cqc.org.uk/about-us/transparency/using-cqc-data, under the Open Government Licence
 * ("If you use our data, you should also acknowledge on your site or service that you are using
 * CQC information"). Four preamble lines (`CQC Locations data`, `This data was produced on …`),
 * then a header: `Name`, `Also known as`, `Address` (`14 Elms Road,Morecambe`), `Postcode`,
 * `Phone number`, `Service's website (if available)`, `Service types` (`|`-separated), `Date of
 * latest check`, `Specialisms/services`, `Provider name`, `Local authority`, `Region`, `Location
 * URL`, `CQC Location ID (for office use only)` (`1-10801453805`, or an NHS trust site's ODS
 * code), `CQC Provider ID (for office use only)`.
 *
 * Read: the locations whose service types make them a place patients and residents go to, one
 * kind each, the most specific first (`CQC_KINDS`): hospices, hospitals (mental health hospitals
 * included), urgent care centres, care homes (residential and nursing homes), dental practices.
 * Home care agencies, supported living, GP practices (NHS England's list covers the NHS ones),
 * ambulances, clinics and screening services are left out.
 *
 * Personal data: `Provider name` can be an individual and is never read; nor is the "care
 * directory with filters", which names registered managers. A location named after a person
 * (`Mrs A and Mr R Brooks - 5 Everton Road`) is shown under its address (`serviceDisplayName`),
 * and a mobile number, which a sole trader's can be, is not kept: landlines only.
 *
 * A dental practice NHS England's list already has a page for (one at the same postcode) is not
 * given a second one: the merge drops it, and gives the NHS page its phone (`buildGbBatch`).
 */
import { isValidGbSourceId, normalizeGbPostcode, toE164Gb } from "@apercura/core";
import {
	GB_CARE_HOME,
	GB_DENTAL_PRACTICE,
	GB_HOSPICE,
	GB_HOSPITAL,
	GB_URGENT_CARE,
} from "@apercura/core/taxonomy";
import { mapColumns } from "../../lib/text";
import { PRACTICE_KIND_NAMES, serviceDisplayName, titleCaseGb } from "./names";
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

const COLUMNS = {
	name: "Name",
	address: "Address",
	postcode: "Postcode",
	phone: "Phone number",
	services: "Service types",
	region: "Region",
	id: "CQC Location ID (for office use only)",
} as const;

/**
 * The kind of a location, from its service types, the most specific first: a hospice that is also
 * a care home is a hospice, a hospital with an urgent care centre a hospital.
 */
export const CQC_KINDS: readonly (readonly [string, string])[] = [
	["Hospice", GB_HOSPICE],
	["Hospital", GB_HOSPITAL],
	["Hospitals - Mental health/capacity", GB_HOSPITAL],
	["Urgent care centres", GB_URGENT_CARE],
	["Nursing homes", GB_CARE_HOME],
	["Residential homes", GB_CARE_HOME],
	["Dentist", GB_DENTAL_PRACTICE],
];

/** The kind of a CQC location from its `|`-separated service types, or null. */
export function cqcKind(services: string | null | undefined): string | null {
	const types = new Set((services ?? "").split("|").map((type) => type.trim()));
	return CQC_KINDS.find(([type]) => types.has(type))?.[1] ?? null;
}

/** A UK mobile number (`+447…`), which a sole trader's can be: not kept from these lists. */
export const isMobileGb = (e164: string | null) => !!e164 && e164.startsWith("+447");

/**
 * A CQC location's phone number in E.164. Since its file of 2 December 2026, the directory writes
 * its numbers as numbers, without the leading zero: `1244350500` for 01244 350500, in 52,297 of
 * its 52,406 phones. A UK national number never starts with 1 to 9 without that zero, so nine or
 * ten such digits get it back. Otherwise every CQC phone would be lost (#364).
 */
export function cqcPhone(raw: string | null | undefined): string | null {
	const value = raw?.trim() ?? "";
	return toE164Gb(/^[1-9]\d{8,9}$/.test(value) ? `0${value}` : value);
}

/** The site source of a CQC location's page. */
export const CQC_SITE_SOURCE = "gb-cqc";

/** Parses the CQC care directory. Throws when the header or a column is missing. */
export function parseCqc(data: Buffer | string): ParseResult {
	const result = emptyResult("cqc");
	const text = typeof data === "string" ? data : decodeText(data);
	let columns: Record<keyof typeof COLUMNS, number> | null = null;
	const seen = new Set<string>();
	for (const { lineNo, fields } of csvRecords(text)) {
		if (columns === null) {
			// The preamble's lines come first: the header is the line that starts with `Name`.
			if ((fields[0] ?? "").trim() !== COLUMNS.name) continue;
			columns = mapColumns("cqc", fields, COLUMNS);
			continue;
		}
		const get = (key: keyof typeof COLUMNS) => field(fields[columns?.[key] ?? -1]);
		if (fields.every((value) => value.trim() === "")) continue;
		result.lines++;
		const professionCode = cqcKind(get("services"));
		if (!professionCode) {
			skip(result, "not a place of care listed (home care, supported living, GP…)");
			continue;
		}
		const id = (get("id") ?? "").toUpperCase().replace(/^1-/, "");
		if (!isValidGbSourceId("GB-CQC", id)) {
			quarantine(result, lineNo, "invalid CQC location ID", []);
			continue;
		}
		if (seen.has(id)) {
			skip(result, "duplicate location");
			continue;
		}
		seen.add(id);
		const published = get("name");
		if (SECURE_SETTING.test(published ?? "")) {
			skip(result, "secure setting (prison, removal centre)");
			continue;
		}
		if ((get("region") ?? "").toLowerCase() === "wales") {
			skip(result, "in Wales (Care Inspectorate Wales's homes come through ODS)");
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
		// `14 Elms Road,Morecambe`: the street lines, then the post town.
		const parts = (get("address") ?? "")
			.split(",")
			.map((part) => part.replace(/\s+/g, " ").trim())
			.filter(Boolean);
		const town = parts.length > 1 ? (parts.at(-1) ?? null) : null;
		const lines = town ? parts.slice(0, -1) : parts;
		const { name, minimised } = serviceDisplayName(
			published,
			lines,
			town,
			PRACTICE_KIND_NAMES[professionCode] ?? "",
		);
		if (minimised) result.minimised++;
		const phone = cqcPhone(get("phone"));
		result.rows.push({
			source: CQC_SITE_SOURCE,
			lineNo,
			idScheme: "GB-CQC",
			nationalId: id,
			professionCode,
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
	if (columns === null) throw new Error("cqc: no header line");
	return result;
}
