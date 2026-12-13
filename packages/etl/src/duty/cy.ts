/**
 * Cyprus's rota of pharmacies on duty: the Pharmaceutical Services' "Κατάλογος Διημερευόντων
 * Φαρμακείων" (Ministry of Health, data.gov.cy, CC BY 4.0), one CSV per district (Nicosia,
 * Limassol, Larnaca, Paphos, Famagusta), each row a date and a pharmacy on duty that day. A new
 * rota covers six or seven months and is published ahead (`… 2026-2027 final.csv`: 1 October 2026
 * to 30 April 2027), under new file names: the files are found through the dataset's DCAT-AP
 * description, each by its district's title, never by a pinned URL.
 *
 * The files are UTF-8 with a byte order mark; dates are `dd/mm/yy` (`dd/mm/yyyy` in Paphos's);
 * an address may hold a line break; blank rows separate the months. Columns read, by header:
 * the date and its weekday (checked against each other, so a date read the wrong way round never
 * passes), the registration number (ΑΜ), the address, the municipality or community and the
 * pharmacy's telephone number. **Never read**: the pharmacist's surname and first name, the
 * additional address line (landmarks, at times people) and the house telephone number, personal
 * data whose columns are not even mapped.
 *
 * The rota gives no hours: each date's slot is the decree's (`cyDutySlot` in
 * `@apercura/core/duty`).
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isCyMobile, isoWeekday, parseLocalDate, toE164Cy } from "@apercura/core";
import { cyprus } from "@apercura/core/country";
import {
	CY_DUTY_TIME_ZONE,
	cyDutySlot,
	type DutyWindow,
	startsInWindow,
} from "@apercura/core/duty";
import { CY_PHARMACY } from "@apercura/core/taxonomy";
import { downloadFile, fetchJson, inspectLocalFile, type SourceFile } from "../lib/files";
import { pharmacyName } from "../sources/cy/pharmacies";
import {
	type CyPlaceIndex,
	districtCodeOf,
	loadCyPlaceIndex,
	placeFacility,
} from "../sources/cy/places";
import { clean, cleanStreet, columnsOf, csvRecords, nameKey } from "../sources/cy/text";
import type { DutyFetch, DutyNormalized, DutyRecord, DutySource } from "./types";

/** The dataset's description in DCAT-AP 2.0 JSON (its distributions and their files). */
export const DEFAULT_CY_DUTY_DCAT_URL = "https://www.data.gov.cy/el/dataset/817/dcat-ap-2.0/json";

/** The five districts' files: key, the distribution's title on data.gov.cy, the district. */
export const CY_DUTY_DISTRICTS = [
	{ key: "lefkosia", title: "Λευκωσία" },
	{ key: "lemesos", title: "Λεμεσός" },
	{ key: "larnaka", title: "Λάρνακα" },
	{ key: "pafos", title: "Πάφος" },
	{ key: "ammochostos", title: "Αμμόχωστος" },
] as const;

export type CyDutyDistrictKey = (typeof CY_DUTY_DISTRICTS)[number]["key"];

/** The file of a district in `--source-dir` (fixtures, offline runs). */
export const cyDutyFile = (key: string) => `diimereyonta-${key}.csv`;

/** Files outside these sizes are broken, not unusual (the 2026–2027 files: 72 to 280 kB). */
const FILE_BYTES = { min: 200, max: 20 * 1024 * 1024 };

/**
 * The columns read, by their English and Greek headers (the rota's header as published, typos
 * included: `Muniuciplity / Community`). The pharmacist's surname and name, the additional address
 * line and the house telephone number are deliberately absent: they are never read.
 */
const COLUMNS = {
	date: ["Date", "Ημερομηνία"],
	day: ["Day", "Ημέρα"],
	number: ["Reg. No.", "Reg. No", "AM", "ΑΜ", "Α.Μ.", "AM (Reg. No.)"],
	street: ["Address", "Διεύθυνση"],
	town: [
		"Muniuciplity / Community",
		"Municipality / Community",
		"Municipality/Community",
		"Δήμος / Κοινότητα",
		"Δήμος/Κοινότητα",
	],
	phone: ["Pharmacy Tel. No.", "Pharmacy Tel No", "Pharmacy Tel. No", "Τηλέφωνο Φαρμακείου"],
} as const;

type Column = keyof typeof COLUMNS;

/** The weekdays as the rota writes them, ISO numbered (Monday 1). */
const WEEKDAYS: Readonly<Record<string, number>> = {
	[nameKey("Δευτέρα")]: 1,
	[nameKey("Τρίτη")]: 2,
	[nameKey("Τετάρτη")]: 3,
	[nameKey("Πέμπτη")]: 4,
	[nameKey("Παρασκευή")]: 5,
	[nameKey("Σάββατο")]: 6,
	[nameKey("Κυριακή")]: 7,
	monday: 1,
	tuesday: 2,
	wednesday: 3,
	thursday: 4,
	friday: 5,
	saturday: 6,
	sunday: 7,
};

/**
 * A rota's date: `dd/mm/yy` (20yy) or `dd/mm/yyyy`, or null when it is no date (`31/02/27`).
 */
export function parseCyDutyDate(value: string): ReturnType<typeof parseLocalDate> | null {
	const match = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(value.trim());
	if (!match?.[1] || !match[2] || !match[3]) return null;
	const year = match[3].length === 2 ? `20${match[3]}` : match[3];
	try {
		return parseLocalDate(`${year}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`);
	} catch {
		return null;
	}
}

type Dcat = {
	"dcat:Distribution"?: {
		"dct:title"?: string;
		"dct:format"?: { "dct:MediaTypeOrExtent"?: { "rdf:value"?: string } };
		"dcat:downloadURL"?: { "@rdf:resource"?: string };
	}[];
};

/**
 * The CSV file of each district, from the dataset's DCAT-AP description: the distribution whose
 * title is the district's name (the portal pads some with a space). A district without one is
 * missing.
 */
export function cyDutyUrls(dcat: Dcat): Partial<Record<CyDutyDistrictKey, string>> {
	const urls: Partial<Record<CyDutyDistrictKey, string>> = {};
	for (const distribution of dcat["dcat:Distribution"] ?? []) {
		const title = nameKey(distribution["dct:title"] ?? "");
		const format = (distribution["dct:format"]?.["dct:MediaTypeOrExtent"]?.["rdf:value"] ?? "")
			.trim()
			.toLowerCase();
		const url = distribution["dcat:downloadURL"]?.["@rdf:resource"];
		const district = CY_DUTY_DISTRICTS.find((entry) => nameKey(entry.title) === title);
		if (district && url && format === "csv" && !urls[district.key]) urls[district.key] = url;
	}
	return urls;
}

/**
 * The rows of one district's file, the columns read only. A row whose read columns are all empty
 * is a blank separator: left out, not counted. Throws when it is not the rota (a missing column).
 */
export function readCyDutyFile(key: string, data: Buffer): DutyRecord[] {
	const [header, ...rows] = csvRecords(data);
	if (!header) throw new Error("not the rota of pharmacies on duty: empty file");
	const columns = columnsOf(header.fields, COLUMNS, "rota of pharmacies on duty");
	const records: DutyRecord[] = [];
	for (const { lineNo, fields } of rows) {
		const read = Object.fromEntries(
			(Object.keys(COLUMNS) as Column[]).map((column) => [column, clean(fields[columns[column]])]),
		) as Record<Column, string>;
		if (!read.date && !read.number && !read.street) continue;
		records.push({ file: key, lineNo, fields: read });
	}
	return records;
}

const DISTRICT_OF: Readonly<Record<string, string>> = Object.fromEntries(
	CY_DUTY_DISTRICTS.map((entry) => [entry.key, entry.title]),
);

/**
 * Turns the rows into slots: a date and its weekday that agree, a registration number, an address
 * and a town, else quarantined (the sample keeps the number only, never a name). A row twice
 * (same number, same date) is one slot. The pharmacy's telephone is kept when it is a Cypriot
 * fixed line; a mobile number, more often a person's, is not.
 */
export function normalizeCyDuty(
	fetched: Pick<DutyFetch, "records">,
	window: DutyWindow,
): DutyNormalized {
	const result: DutyNormalized = {
		lines: 0,
		slots: [],
		quarantined: [],
		skipped: {},
		counters: { mobilePhones: 0, invalidPhones: 0 },
	};
	const skip = (reason: string) => {
		result.skipped[reason] = (result.skipped[reason] ?? 0) + 1;
	};
	const seen = new Set<string>();
	for (const record of fetched.records) {
		result.lines++;
		const field = (name: Column) => record.fields[name] ?? "";
		const number = field("number");
		const quarantine = (reason: string) =>
			result.quarantined.push({
				file: record.file,
				lineNo: record.lineNo,
				reason,
				sample: number.slice(0, 16),
			});
		const date = parseCyDutyDate(field("date"));
		if (!date) {
			quarantine("no date");
			continue;
		}
		const weekday = WEEKDAYS[nameKey(field("day"))];
		if (weekday !== undefined && weekday !== isoWeekday(date)) {
			quarantine("weekday does not match the date");
			continue;
		}
		if (!/^[1-9]\d{0,5}$/.test(number)) {
			quarantine("no registration number");
			continue;
		}
		const town = field("town");
		const street = cleanStreet(field("street"), [town]);
		if (!street || !town) {
			quarantine(street ? "no town" : "no address");
			continue;
		}
		const slot = cyDutySlot(date);
		if (!startsInWindow(slot, window)) {
			skip("outside the window");
			continue;
		}
		const key = `${number}|${slot.startsAt}`;
		if (seen.has(key)) {
			skip("duplicate");
			continue;
		}
		seen.add(key);
		const rawPhone = field("phone");
		let phone = toE164Cy(rawPhone);
		if (rawPhone && !phone)
			result.counters.invalidPhones = (result.counters.invalidPhones ?? 0) + 1;
		if (phone && isCyMobile(phone)) {
			result.counters.mobilePhones = (result.counters.mobilePhones ?? 0) + 1;
			phone = null;
		}
		result.slots.push({
			...slot,
			file: record.file,
			lineNo: record.lineNo,
			sourceKey: number,
			officialId: number,
			name: pharmacyName(street, town),
			street,
			town,
			district: DISTRICT_OF[record.file] ?? null,
			address: cyprus.address.lines({ street, postcode: null, city: town }).join(", "),
			phone,
		});
	}
	return result;
}

/** Fetches (or reads, with `sourceDir`) the five districts' files; a failing one is an error. */
async function fetchCyDuty(options: Parameters<DutySource["fetch"]>[1]): Promise<DutyFetch> {
	const fetched: DutyFetch = { files: [], records: [], errors: {} };
	let urls: Partial<Record<CyDutyDistrictKey, string>> = {};
	if (!options.sourceDir) {
		if (options.offline) throw new Error("--offline needs --source-dir (no network)");
		const dcatUrl = options.env.ETL_DUTY_CY_DCAT_URL || DEFAULT_CY_DUTY_DCAT_URL;
		urls = cyDutyUrls(await fetchJson<Dcat>(dcatUrl));
	}
	for (const { key } of CY_DUTY_DISTRICTS) {
		// The stage `directory.import_run_status()` reports a file left out at.
		let stage = "fetch";
		try {
			let file: SourceFile;
			if (options.sourceDir) {
				file = await inspectLocalFile(key, join(options.sourceDir, cyDutyFile(key)), true);
			} else {
				const url = urls[key];
				if (!url) throw new Error("no CSV distribution of this district in the dataset");
				file = await downloadFile({
					key,
					url,
					path: join(options.workDir, cyDutyFile(key)),
					text: true,
				});
			}
			if (file.bytes < FILE_BYTES.min || file.bytes > FILE_BYTES.max) {
				throw new Error(`${file.bytes} bytes, outside ${FILE_BYTES.min}–${FILE_BYTES.max}`);
			}
			if (file.utf8Valid === false) throw new Error("invalid UTF-8 byte sequence");
			stage = "parse";
			const records = readCyDutyFile(key, await readFile(file.path));
			fetched.files.push(file);
			fetched.records.push(...records);
			options.log(
				`${key}: ${file.bytes} bytes, ${records.length} rows, sha256 ${file.sha256.slice(0, 12)}`,
			);
		} catch (error) {
			fetched.errors[key] = `${stage}: ${error instanceof Error ? error.message : String(error)}`;
			options.log(`${key}: ${fetched.errors[key]}`);
		}
	}
	return fetched;
}

/** Cyprus's rota of pharmacies on duty. */
export const cyDutySource: DutySource = {
	id: "cy-diimereyonta",
	runSource: "duty-cy-diimereyonta",
	country: "CY",
	timeZone: CY_DUTY_TIME_ZONE,
	licence:
		cyprus.registries.find((registry) => registry.id === "cy-diimereyonta")?.licence ??
		"Creative Commons Attribution 4.0 International (CC BY 4.0)",
	idScheme: "CY-FARM",
	professionCodes: [CY_PHARMACY],
	fetch: (_window, options) => fetchCyDuty(options),
	normalize: (fetched, window) => normalizeCyDuty(fetched, window),
	async placeResolver(sql) {
		const index = await loadCyPlaceIndex(sql);
		return (slot) => placeCyDutyTown(slot.town, slot.district, index);
	},
};

/**
 * The census qualifies a name two districts share with its district's genitive (`Σωτήρα
 * Αμμοχώστου`, `Έγκωμη Λευκωσίας`); the rota writes the bare name.
 */
const DISTRICT_GENITIVES: Readonly<Record<string, string>> = {
	Λευκωσία: "Λευκωσίας",
	Λεμεσός: "Λεμεσού",
	Λάρνακα: "Λάρνακας",
	Πάφος: "Πάφου",
	Αμμόχωστος: "Αμμοχώστου",
};

/**
 * Towns the rota writes that are no census name, by district: quarters of the municipality of
 * Nicosia (`1000`), and Ορόκλινη, the census's Βορόκληνη (Ορόκληνη) (`4102`). Read on the
 * 2026–2027 rota; a town known nowhere stays unplaced, never guessed (`Πολεμίδια`: Κάτω or Πάνω).
 */
const DUTY_TOWN_ALIASES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
	Λευκωσία: {
		[nameKey("Παλλουριώτισσα")]: "1000",
		[nameKey("Άγιος Ανδρέας")]: "1000",
	},
	Λάρνακα: { [nameKey("Ορόκλινη")]: "4102" },
};

/**
 * The municipality or community of a rota's town in its district (`placeFacility`, no postcode),
 * else a town the rota spells its own way, else the census name that is the town and its
 * district's genitive, exactly. Null when none fits.
 */
export function placeCyDutyTown(
	town: string | null,
	district: string | null,
	index: CyPlaceIndex,
): number | null {
	const placed = placeFacility({ postcode: null, town, district, point: null }, index);
	if (placed) return placed.place.id;
	if (!town || !district) return null;
	const aliased = DUTY_TOWN_ALIASES[district]?.[nameKey(town)];
	const alias = aliased ? index.byCode.get(aliased) : undefined;
	if (alias) return alias.id;
	const genitive = DISTRICT_GENITIVES[district];
	const code = districtCodeOf(district);
	if (!genitive || !code) return null;
	// That name exactly: `Πολεμίδια Λεμεσού` names no place, and is never read as Λεμεσός.
	const qualified = nameKey(`${town} ${genitive}`);
	const named = (index.byDistrict.get(code) ?? []).filter(
		(place) => nameKey(place.name) === qualified,
	);
	return named.length === 1 && named[0] ? named[0].id : null;
}
