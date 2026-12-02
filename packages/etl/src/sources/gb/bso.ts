/**
 * The Business Services Organisation's lists for Northern Ireland (OpenDataNI, Open
 * Government Licence), quarterly CSVs with a header line:
 *
 * - GP Practice List Sizes, "GP Practice Reference File": `PracNo`, `PracticeName` (the
 *   partners' names, `Dr. EXAMPLE & PARTNERS`: never shown), `Address1` (the practice's own
 *   name), `Address2`, `Address3`, `Postcode`, `LCG` (the commissioning group);
 * - Dentist and Surgery List, "Dental Surgery List": `ADDRESS` (`NAME, STREET, TOWN`, the
 *   name optional), `POSTCODE`, `TELEPHONE_NO`, `LGD` (the local government district). It gives
 *   no number, so a surgery's key is derived from its address (`niDentalKey`). The companion
 *   "Dentist Contractor List" names the dentists: it is not imported;
 * - Ophthalmic Surgery List (opticians): `SURGERY_NAME`, `ADDRESS` (one line, the town last:
 *   `263 Shankill Rd Belfast`), `POSTCODE`, `TELEPHONE`, `LGD`; no number either, so a surgery's
 *   key is derived from its address, as a dental surgery's;
 * - Dispensing by Contractor, "Dispensed Items by GP and Pharmacy" (monthly): the pharmacies'
 *   own columns only (`parseBsoPharmacies`).
 *
 * Northern Irish postcodes cannot be located with open data (Code-Point Open covers Great
 * Britain; the ONS directory's Northern Irish part is licensed by Land & Property Services for
 * internal use only), so these practices are placed by town, from the OSNI gazetteer.
 */
import { createHash } from "node:crypto";
import { isValidGbSourceId, normalizeGbPostcode, toE164Gb } from "@apercura/core";
import {
	GB_DENTAL_PRACTICE,
	GB_GP_PRACTICE,
	GB_OPTICIAN,
	GB_PHARMACY,
} from "@apercura/core/taxonomy";
import { mapColumns } from "../../lib/text";
import { isMobileGb } from "./cqc";
import {
	type ContractorPharmacy,
	contractorBrand,
	contractorPharmacyNames,
	isPremisesName,
	namesAPerson,
	PRACTICE_KIND_NAMES,
	practiceDisplayName,
	serviceDisplayName,
	titleCaseGb,
} from "./names";
import { SECURE_SETTING } from "./ods";
import {
	csvRecords,
	decodeText,
	emptyResult,
	field,
	type GbPractice,
	type ParseResult,
	quarantine,
	skip,
} from "./types";

const GP_COLUMNS = {
	code: "PracNo",
	name: "PracticeName",
	address1: "Address1",
	address2: "Address2",
	address3: "Address3",
	postcode: "Postcode",
	lcg: "LCG",
} as const;

const DENTAL_COLUMNS = {
	address: "ADDRESS",
	postcode: "POSTCODE",
	phone: "TELEPHONE_NO",
	lgd: "LGD",
} as const;

/**
 * The key of a Northern Irish dental surgery: 10 hex digits of the SHA-256 of its address and
 * postcode, normalized (case, spaces and punctuation do not count). A surgery that moves gets
 * a new key and a new page, like a Salzburg doctor who changes names.
 */
export function niDentalKey(address: string, postcode: string): string {
	const normalized = `${address}|${postcode}`.toUpperCase().replace(/[^A-Z0-9|]/g, "");
	return createHash("sha256").update(normalized).digest("hex").slice(0, 10);
}

/** Parses the GP Practice Reference File. Throws when a column is missing. */
export function parseBsoGp(data: Buffer | string): ParseResult {
	const result = emptyResult("bso-gp");
	const text = typeof data === "string" ? data : decodeText(data);
	let columns: Record<keyof typeof GP_COLUMNS, number> | null = null;
	const seen = new Set<string>();
	for (const { lineNo, fields } of csvRecords(text)) {
		if (columns === null) {
			columns = mapColumns("bso-gp", fields, GP_COLUMNS);
			continue;
		}
		const get = (key: keyof typeof GP_COLUMNS) => field(fields[columns?.[key] ?? -1]);
		if (fields.every((value) => value.trim() === "")) continue;
		result.lines++;
		const code = (get("code") ?? "").replace(/^0+(?=\d)/, "");
		if (!isValidGbSourceId("GB-BSO-GP", code)) {
			quarantine(result, lineNo, "invalid practice number", fields);
			continue;
		}
		if (seen.has(code)) {
			skip(result, "duplicate code");
			continue;
		}
		seen.add(code);
		const postcode = normalizeGbPostcode(get("postcode"));
		if (!postcode) {
			quarantine(result, lineNo, "invalid postcode", fields);
			continue;
		}
		const lines = [get("address1"), get("address2"), get("address3")].filter(
			(line): line is string => line !== null,
		);
		// The last line is the town or a street: both are tried to place the practice, and the
		// commissioning group names Belfast for the city's practices.
		const town = lines.length > 1 ? (lines.at(-1) ?? null) : null;
		const { name, minimised } = practiceDisplayName(
			get("name"),
			lines,
			town,
			PRACTICE_KIND_NAMES[GB_GP_PRACTICE],
		);
		// The street: the lines that are neither the town nor the name shown.
		const streetLines = lines.filter((line) => !namesAPerson(line) && titleCaseGb(line) !== name);
		if (minimised) result.minimised++;
		const lcg = get("lcg");
		result.rows.push({
			source: "gb-bso-gp",
			lineNo,
			idScheme: "GB-BSO-GP",
			nationalId: code,
			professionCode: GB_GP_PRACTICE,
			name,
			minimised,
			siteKey: code,
			siteName: null,
			street: streetLines.length > 0 ? streetLines.map(titleCaseGb).join(", ") : null,
			town: town ? titleCaseGb(town) : null,
			// Every part of every line, the last line first, each line's parts in order: a village
			// before its post town (`Brookeborough, Enniskillen`, `Conlig, Newtownards`), so that it
			// is listed in the village; a county is no part (`Newcastle, Co Down`).
			localities: [
				...lines
					.filter((line) => !namesAPerson(line))
					.reverse()
					.flatMap((line) => line.split(","))
					.map((part) => part.trim())
					.filter(
						(part) => part && !/^co\.?\s/i.test(part) && part.toUpperCase() !== town?.toUpperCase(),
					)
					.map(titleCaseGb),
				...(lcg?.toUpperCase() === "BELFAST" ? ["Belfast"] : []),
			],
			postcode,
			phone: null,
			ladCode: null,
			ladName: null,
			main: true,
		});
	}
	if (columns === null) throw new Error("bso-gp: empty file");
	return result;
}

/** Parses the Dental Surgery List. Throws when a column is missing. */
export function parseBsoDental(data: Buffer | string): ParseResult {
	const result = emptyResult("bso-dent");
	const text = typeof data === "string" ? data : decodeText(data);
	let columns: Record<keyof typeof DENTAL_COLUMNS, number> | null = null;
	const seen = new Set<string>();
	for (const { lineNo, fields } of csvRecords(text)) {
		if (columns === null) {
			columns = mapColumns("bso-dent", fields, DENTAL_COLUMNS);
			continue;
		}
		const get = (key: keyof typeof DENTAL_COLUMNS) => field(fields[columns?.[key] ?? -1]);
		if (fields.every((value) => value.trim() === "")) continue;
		result.lines++;
		const address = get("address");
		const postcode = normalizeGbPostcode(get("postcode"));
		if (!address) {
			quarantine(result, lineNo, "no address", []);
			continue;
		}
		if (!postcode) {
			quarantine(result, lineNo, "invalid postcode", []);
			continue;
		}
		if (SECURE_SETTING.test(address)) {
			skip(result, "secure setting (prison, removal centre)");
			continue;
		}
		const key = niDentalKey(address, postcode);
		if (seen.has(key)) {
			skip(result, "duplicate address");
			continue;
		}
		seen.add(key);
		const parts = address
			.split(",")
			.map((part) => part.trim())
			.filter(Boolean);
		const town = parts.length > 1 ? (parts.at(-1) ?? null) : null;
		const rest = town ? parts.slice(0, -1) : parts;
		const premises = rest[0] && isPremisesName(rest[0]) ? rest[0] : null;
		const streetLines = premises ? rest.slice(1) : rest;
		const { name, minimised } = practiceDisplayName(
			premises,
			streetLines,
			town,
			PRACTICE_KIND_NAMES[GB_DENTAL_PRACTICE],
		);
		if (minimised) result.minimised++;
		result.rows.push({
			source: "gb-bso-dent",
			lineNo,
			idScheme: "GB-BSO-DENT",
			nationalId: key,
			professionCode: GB_DENTAL_PRACTICE,
			name,
			minimised,
			siteKey: key,
			siteName: null,
			street: streetLines.length > 0 ? streetLines.map(titleCaseGb).join(", ") : null,
			town: town ? titleCaseGb(town) : null,
			localities: streetLines.slice(1).reverse().map(titleCaseGb),
			postcode,
			phone: toE164Gb(get("phone")),
			ladCode: null,
			ladName: get("lgd") ? titleCaseGb(get("lgd")) : null,
			main: true,
		});
	}
	if (columns === null) throw new Error("bso-dent: empty file");
	return result;
}

const OPTICIAN_COLUMNS = {
	name: "SURGERY_NAME",
	address: "ADDRESS",
	postcode: "POSTCODE",
	phone: "TELEPHONE",
	lgd: "LGD",
} as const;

/**
 * Words that end the street part of a one-line address (`263 Shankill Rd Belfast`,
 * `Unit 50 Kennedy Centre 564 Falls Road Belfast`): what follows the last one is the locality.
 */
const STREET_END =
	/^(?:RD|ROAD|ST|STREET|AVE|AVENUE|LANE|LN|DR|DRIVE|PL|PLACE|SQ|SQUARE|TCE|TERRACE|CRES|CRESCENT|WAY|CENTRE|CENTER|PARK|GDNS|GARDENS|ROW|WALK|HILL|CLOSE|MALL|PARADE|COURT|CT|QUAY|ARCADE|PRECINCT|BUILDING|HOUSE|BRAE|GREEN|DIAMOND|SHOPPING)$/i;

/**
 * A one-line address split into its street and its locality (`263 Shankill Rd Belfast` ->
 * `263 Shankill Rd`, `Belfast`; `13 Windsor Ave Lurgan Craigavon` -> `13 Windsor Ave`, `Lurgan
 * Craigavon`): the words after the last street word, else the last word.
 */
export function splitOneLineAddress(address: string): { street: string; locality: string | null } {
	const words = address.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
	let end = -1;
	for (let index = 0; index < words.length - 1; index++) {
		if (STREET_END.test((words[index] ?? "").replace(/[.,]$/, ""))) end = index;
	}
	if (end < 0) end = words.length - 2;
	if (end < 0 || /\d/.test(words.slice(end + 1).join(" "))) {
		return { street: words.join(" "), locality: null };
	}
	return {
		street: words.slice(0, end + 1).join(" "),
		locality: words.slice(end + 1).join(" ") || null,
	};
}

/**
 * Parses the BSO's Ophthalmic Surgery List: Northern Ireland's opticians. It gives no number, so a
 * surgery's key is derived from its address (`niDentalKey`). A surgery outside Northern Ireland (a
 * domiciliary service's head office in England) is left out, and so is a name that names a person
 * (`Wilson, Kenneth`), shown under its address instead.
 */
export function parseBsoOpticians(data: Buffer | string): ParseResult {
	const result = emptyResult("bso-opt");
	const text = typeof data === "string" ? data : decodeText(data);
	let columns: Record<keyof typeof OPTICIAN_COLUMNS, number> | null = null;
	const seen = new Set<string>();
	for (const { lineNo, fields } of csvRecords(text)) {
		if (columns === null) {
			columns = mapColumns("bso-opt", fields, OPTICIAN_COLUMNS);
			continue;
		}
		const get = (key: keyof typeof OPTICIAN_COLUMNS) => field(fields[columns?.[key] ?? -1]);
		if (fields.every((value) => value.trim() === "")) continue;
		result.lines++;
		const address = get("address");
		const postcode = normalizeGbPostcode(get("postcode"));
		if (!address) {
			quarantine(result, lineNo, "no address", []);
			continue;
		}
		if (!postcode) {
			quarantine(result, lineNo, "invalid postcode", []);
			continue;
		}
		if (!postcode.startsWith("BT")) {
			skip(result, "outside Northern Ireland");
			continue;
		}
		const key = niDentalKey(address, postcode);
		if (seen.has(key)) {
			skip(result, "duplicate address");
			continue;
		}
		seen.add(key);
		const { street, locality } = splitOneLineAddress(address);
		const localityWords = (locality ?? "").split(" ").filter(Boolean);
		const { name, minimised } = serviceDisplayName(
			get("name"),
			[street],
			locality,
			PRACTICE_KIND_NAMES[GB_OPTICIAN] ?? "",
			{ strict: true },
		);
		if (minimised) result.minimised++;
		const phone = toE164Gb(get("phone"));
		result.rows.push({
			source: "gb-bso-opt",
			lineNo,
			idScheme: "GB-BSO-OPT",
			nationalId: key,
			professionCode: GB_OPTICIAN,
			name,
			minimised,
			siteKey: key,
			siteName: null,
			street: titleCaseGb(street),
			town: locality ? titleCaseGb(locality) : null,
			// A village before its post town (`Lurgan Craigavon`: Lurgan), each word, then each pair.
			localities: [
				...localityWords,
				...localityWords.slice(0, -1).map((word, index) => `${word} ${localityWords[index + 1]}`),
			].map(titleCaseGb),
			postcode,
			phone: isMobileGb(phone) ? null : phone,
			ladCode: null,
			ladName: get("lgd") ? titleCaseGb(get("lgd")) : null,
			main: true,
		});
	}
	if (columns === null) throw new Error("bso-opt: empty file");
	return result;
}

const PHARMACY_COLUMNS = {
	code: "Chemist",
	name: "Contractor Name",
	address1: "Contractor Address Line 1",
	address2: "Contractor Address Line 2",
	address3: "Contractor Address Line 3",
	address4: "Contractor Address Line 4",
	postcode: "Contractor Postcode",
} as const;

/** A county line or part (`CO DOWN`, `Co. Antrim`): no locality. */
const COUNTY = /^CO\.? [A-Z]/i;

/** A dispensing doctor in the contractors (`DR S MCDONNELL`): a GP practice, not a pharmacy. */
const DISPENSING_DOCTOR = /^DR\.? /i;

/**
 * The name a Northern Irish pharmacy trades under, from its contractor's: the trading name after
 * `T/A` (`H & AM MCGRATH T/A VILLAGE PHARMACY`), else the name after the company's (`N&R GORDON
 * LTD GORDONS CHEMISTS`), else the contractor's, as `contractorBrand` reads it; the first that is
 * a pharmacy's trading name.
 */
export function niPharmacyTradingName(contractor: string): string {
	const text = contractor.replace(/\s+/g, " ").trim();
	const tradingAs = /\bT\/A\b/i.exec(text);
	const candidates = tradingAs
		? [text.slice(tradingAs.index + tradingAs[0].length).trim(), text.slice(0, tradingAs.index)]
		: [text];
	const names = candidates.flatMap((candidate) => [
		afterCompanyName(candidate.trim()),
		candidate.trim(),
	]);
	return names.find((name) => name && contractorBrand(name) !== "Pharmacy") ?? text;
}

/** The words after a company's name and legal form (`N&R GORDON LTD GORDONS CHEMISTS`), or "". */
function afterCompanyName(text: string): string {
	const words = text.split(" ");
	const index = words.findIndex(
		(word, position) => position < words.length - 1 && /^(?:LTD|LIMITED)\.?$/i.test(word),
	);
	return index < 0 ? "" : words.slice(index + 1).join(" ");
}

/**
 * Parses the BSO's "Dispensed Items by GP and Pharmacy" of a month: one line per GP practice and
 * pharmacy, of which only the pharmacy's columns are read (`Chemist`, `Contractor Name`,
 * `Contractor Address Line 1`–`4`, `Contractor Postcode`); the GP practice's columns name its
 * partners and are never read. One pharmacy per contractor number. It lists the pharmacies that
 * dispensed GP prescriptions that month, which is nearly every one; a dispensing doctor
 * (`DR …`) is left out.
 */
export function parseBsoPharmacies(data: Buffer | string): ParseResult {
	const result = emptyResult("bso-pharm");
	const text = typeof data === "string" ? data : decodeText(data);
	let columns: Record<keyof typeof PHARMACY_COLUMNS, number> | null = null;
	const seen = new Set<string>();
	const pharmacies: (ContractorPharmacy & { row: GbPractice })[] = [];
	for (const { lineNo, fields } of csvRecords(text)) {
		if (columns === null) {
			columns = mapColumns("bso-pharm", fields, PHARMACY_COLUMNS);
			continue;
		}
		const get = (key: keyof typeof PHARMACY_COLUMNS) => {
			const value = field(fields[columns?.[key] ?? -1]);
			return value === "-" ? null : value;
		};
		if (fields.every((value) => value.trim() === "")) continue;
		const code = (get("code") ?? "").replace(/^0+(?=\d)/, "");
		if (seen.has(code)) continue;
		seen.add(code);
		// Counted per pharmacy: the file has one line per GP practice it dispensed for.
		result.lines++;
		if (!isValidGbSourceId("GB-BSO-PHARM", code)) {
			quarantine(result, lineNo, "invalid contractor number", []);
			continue;
		}
		const contractor = get("name") ?? "";
		if (DISPENSING_DOCTOR.test(contractor)) {
			skip(result, "dispensing doctor (a GP practice)");
			continue;
		}
		const postcode = normalizeGbPostcode(get("postcode"));
		if (!postcode) {
			quarantine(result, lineNo, "invalid postcode", [code]);
			continue;
		}
		const parts = (["address1", "address2", "address3", "address4"] as const)
			.map(get)
			.flatMap((line) => (line ?? "").split(","))
			.map((part) => part.replace(/\s+/g, " ").trim())
			.filter((part) => part && part !== "-" && !COUNTY.test(part));
		const town = parts.length > 1 ? (parts.at(-1) ?? null) : null;
		let lines = town ? parts.slice(0, -1) : parts;
		let tradingName = niPharmacyTradingName(contractor);
		// A company's name is no trading name, but the first address line can be the pharmacy's
		// (`FOUR WINDS PHARMACY, 71 NEWTON PARK`).
		if (contractorBrand(tradingName) === "Pharmacy" && lines.length > 1) {
			const premises = lines[0] ?? "";
			if (contractorBrand(premises) !== "Pharmacy") {
				tradingName = premises;
				lines = lines.slice(1);
			}
		}
		const localities = lines.slice(1);
		const minimised = namesAPerson(contractor) && !/\bT\/A\b/i.test(contractor);
		if (minimised) result.minimised++;
		const row: GbPractice = {
			source: "gb-bso-pharm",
			lineNo,
			idScheme: "GB-BSO-PHARM",
			nationalId: code,
			professionCode: GB_PHARMACY,
			name: "",
			minimised,
			siteKey: code,
			siteName: null,
			street: lines.length > 0 ? lines.map(titleCaseGb).join(", ") : null,
			town: town ? titleCaseGb(town) : null,
			localities: [...localities].reverse().map(titleCaseGb),
			postcode,
			phone: null,
			ladCode: null,
			ladName: null,
			main: true,
		};
		result.rows.push(row);
		pharmacies.push({
			row,
			contractor: tradingName,
			lines,
			localities,
			town,
		});
	}
	if (columns === null) throw new Error("bso-pharm: empty file");
	// Named as Scotland's pharmacies are: the trading name, and the place that tells apart the
	// pharmacies of the same name (`Alliance Pharmacy, Bangor`); a company's or a person's name
	// never shows (`Pharmacy, Comber`).
	contractorPharmacyNames(pharmacies).forEach((name, index) => {
		const entry = pharmacies[index];
		if (entry) entry.row.name = name || PRACTICE_KIND_NAMES[GB_PHARMACY] || "Pharmacy";
	});
	return result;
}
