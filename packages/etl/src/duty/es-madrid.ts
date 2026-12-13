/**
 * The city of Madrid's rota of pharmacies on duty: the Ayuntamiento de Madrid's "Farmacias de
 * guardia" (datos.madrid.es, CC BY 4.0; its source, the Colegio Oficial de Farmacéuticos de
 * Madrid), one CSV a year, every day of the year, updated every month. The files are found
 * through the dataset's CKAN description, each by the year its description names ("Farmacias de
 * guardia 2026"), never by a pinned URL: the year of today must be there, the next one is read
 * when the window reaches it and it is published.
 *
 * The files are UTF-8 with a byte order mark, `;`-separated, a row per pharmacy and date. Columns
 * read, by header: the municipality, the date, the pharmacy's number (the Comunidad de Madrid's
 * own: `FARMACIA_NRO_SOE` of its list of pharmacies), the address, the hours (`SERVICIO DIURNO
 * (09:30-23:00 H)`, `SERVICIO 24 HORAS (09:30-09:30 H DÍA SIGUIENTE)`) and the telephone. The
 * rota names no pharmacist; the city district (`Barrio`) is not read either.
 *
 * Matching: the rota's number is the Comunidad de Madrid's, whose list of pharmacies (the
 * `es-madrid-farmacias` list `etl:es` already reads, CC BY 4.0) gives each its national code in
 * the register (`CODIGO_NACIONAL_CCN`), the pages' key: only those two columns of the list are
 * read, never its holders' names.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ES_ID_SCHEME, parseLocalDate } from "@apercura/core";
import { spain } from "@apercura/core/country";
import {
	type DutyWindow,
	ES_DUTY_SOURCES,
	ES_DUTY_TIME_ZONE,
	startsInWindow,
} from "@apercura/core/duty";
import { ES_PHARMACY } from "@apercura/core/taxonomy";
import { downloadFile, fetchJson, inspectLocalFile, type SourceFile } from "../lib/files";
import { clean, columnsOf, csvRecords } from "../sources/cy/text";
import { titleCaseEs } from "../sources/es/names";
import { ES_POINT_LISTS } from "../sources/es/points";
import {
	esDutyAddress,
	esDutyDate,
	esDutyName,
	esDutyPhone,
	esDutySlot,
	esDutyStreet,
	esDutyStreetKey,
	esDutyTime,
	loadEsDutyPlaces,
	placeEsDutyTown,
} from "./es";
import type { DutyFetch, DutyFetchOptions, DutyNormalized, DutyRecord, DutySource } from "./types";

export const ES_MADRID_DUTY_ID = "es-madrid-guardias";

/** The dataset's description in the portal's CKAN API (its resources and their files). */
export const DEFAULT_ES_MADRID_DUTY_PACKAGE_URL =
	"https://datos.madrid.es/api/3/action/package_show?id=214440-0-farmacias-guardia";

/** The rota of a year in `--source-dir` (fixtures, offline runs). */
export const esMadridDutyFile = (year: number) => `madrid-guardias-${year}.csv`;

/** The Comunidad de Madrid's list of pharmacies, as `etl:es` names it. */
const PHARMACIES = ES_POINT_LISTS["es-madrid-farmacias"];

/** Files outside these sizes are broken (2026's rota: 3.0 MB; the list: 290 kB). */
const FILE_BYTES = { min: 200, max: 30 * 1024 * 1024 };

/** The columns read of the rota, by header. */
const COLUMNS = {
	town: ["Municipio"],
	date: ["Fecha"],
	number: ["Farmacia"],
	street: ["Dirección", "Direccion"],
	hours: ["Duración", "Duracion"],
	phone: ["Teléfono", "Telefono"],
} as const;

type Column = keyof typeof COLUMNS;

/** The columns read of the Comunidad's list: its number and the register's code, nothing else. */
const LIST_COLUMNS = {
	soe: ["FARMACIA_NRO_SOE"],
	ccn: ["CODIGO_NACIONAL_CCN"],
} as const;

/** The key of the list among the fetched records. */
const LIST_KEY = "comunidad";

type Ckan = {
	result?: {
		resources?: {
			format?: string;
			description?: string;
			url?: string;
			created?: string;
			last_modified?: string | null;
		}[];
	};
};

/**
 * The CSV file of each year, from the dataset's CKAN description: the resource in CSV whose
 * description names the year ("Farmacias de guardia 2026"); the latest when two do.
 */
export function esMadridDutyUrls(ckan: Ckan): Map<number, string> {
	const found = new Map<number, { url: string; at: string }>();
	for (const resource of ckan.result?.resources ?? []) {
		if ((resource.format ?? "").trim().toUpperCase() !== "CSV" || !resource.url) continue;
		const match = /farmacias\s+de\s+guardia\s+(\d{4})\s*$/i.exec(resource.description ?? "");
		if (!match?.[1]) continue;
		const year = Number(match[1]);
		const at = resource.last_modified ?? resource.created ?? "";
		const known = found.get(year);
		if (!known || at > known.at) found.set(year, { url: resource.url, at });
	}
	return new Map([...found].map(([year, { url }]) => [year, url]));
}

/** The years a window's days fall in, and the year of its today (which must be published). */
export function esMadridDutyYears(window: DutyWindow): { years: number[]; today: number } {
	const first = parseLocalDate(window.firstDay);
	const last = parseLocalDate(window.lastDay);
	const years = first.year === last.year ? [first.year] : [first.year, last.year];
	return { years, today: first.add({ days: 1 }).year };
}

/** The rows of a year's rota, the columns read only. Throws when it is not the rota. */
export function readEsMadridDutyFile(key: string, data: Buffer): DutyRecord[] {
	const [header, ...rows] = csvRecords(data, ";");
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

/**
 * The Comunidad de Madrid's list of pharmacies: its number and the register's national code of
 * each, and nothing else (its holders' names are never read).
 */
export function readEsMadridPharmacyCodes(data: Buffer): DutyRecord[] {
	const [header, ...rows] = csvRecords(data, ";");
	if (!header) throw new Error("not the list of pharmacies: empty file");
	const columns = columnsOf(header.fields, LIST_COLUMNS, "list of pharmacies");
	return rows.map(({ lineNo, fields }) => ({
		file: LIST_KEY,
		lineNo,
		fields: { soe: clean(fields[columns.soe]), ccn: clean(fields[columns.ccn]) },
	}));
}

/** `SERVICIO DIURNO (09:30-23:00 H)`: the start and end, minutes after midnight, or null. */
export function esMadridDutyHours(text: string): { start: number; end: number } | null {
	const match = /\(\s*(\d{1,2}[:.]\d{2})\s*-\s*(\d{1,2}[:.]\d{2})\s*H\b/i.exec(text);
	const start = match?.[1] ? esDutyTime(match[1]) : null;
	const end = match?.[2] ? esDutyTime(match[2]) : null;
	return start === null || end === null ? null : { start, end };
}

/**
 * Turns the rows into slots: a date, a pharmacy number, an address and hours the rota writes as
 * it always does, else quarantined (the sample keeps the number). A pharmacy twice the same day
 * at the same hour is one slot. Its national code comes from the Comunidad's list; a number the
 * list does not hold is matched by its address.
 */
export function normalizeEsMadridDuty(
	fetched: Pick<DutyFetch, "records">,
	window: DutyWindow,
): DutyNormalized {
	const result: DutyNormalized = {
		lines: 0,
		slots: [],
		quarantined: [],
		skipped: {},
		counters: { mobilePhones: 0, invalidPhones: 0, withCode: 0, withoutCode: 0 },
	};
	const count = (name: string) => {
		result.counters[name] = (result.counters[name] ?? 0) + 1;
	};
	const ccnOf = new Map<string, string>();
	for (const record of fetched.records) {
		if (record.file !== LIST_KEY) continue;
		const soe = record.fields.soe ?? "";
		const ccn = record.fields.ccn ?? "";
		if (/^\d{1,5}$/.test(soe) && /^\d{10}$/.test(ccn)) ccnOf.set(String(Number(soe)), ccn);
	}
	const seen = new Set<string>();
	for (const record of fetched.records) {
		if (record.file === LIST_KEY) continue;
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
		const date = esDutyDate(field("date"));
		if (!date) {
			quarantine("no date");
			continue;
		}
		if (!/^\d{1,5}$/.test(number)) {
			quarantine("no pharmacy number");
			continue;
		}
		const street = esDutyStreet(field("street"));
		const town = titleCaseEs(field("town"));
		if (!street || !town) {
			quarantine(street ? "no town" : "no address");
			continue;
		}
		const hours = esMadridDutyHours(field("hours"));
		const slot = hours ? esDutySlot(date, hours.start, hours.end) : null;
		if (!slot) {
			quarantine("no hours");
			continue;
		}
		if (!startsInWindow(slot, window)) {
			result.skipped["outside the window"] = (result.skipped["outside the window"] ?? 0) + 1;
			continue;
		}
		const key = String(Number(number));
		if (seen.has(`${key}|${slot.startsAt}`)) {
			result.skipped.duplicate = (result.skipped.duplicate ?? 0) + 1;
			continue;
		}
		seen.add(`${key}|${slot.startsAt}`);
		const { phone, left } = esDutyPhone(field("phone"));
		if (left === "mobile") count("mobilePhones");
		if (left === "invalid") count("invalidPhones");
		const ccn = ccnOf.get(key) ?? null;
		count(ccn ? "withCode" : "withoutCode");
		result.slots.push({
			...slot,
			file: record.file,
			lineNo: record.lineNo,
			sourceKey: key,
			officialId: ccn,
			name: esDutyName(street, town),
			street,
			town,
			district: null,
			address: esDutyAddress(street, null, town),
			phone,
		});
	}
	return result;
}

/** Checks a file's size and encoding, then reads it. */
async function readChecked(file: SourceFile, read: (data: Buffer) => DutyRecord[]) {
	if (file.bytes < FILE_BYTES.min || file.bytes > FILE_BYTES.max) {
		throw new Error(`${file.bytes} bytes, outside ${FILE_BYTES.min}–${FILE_BYTES.max}`);
	}
	if (file.utf8Valid === false) throw new Error("invalid UTF-8 byte sequence");
	return read(await readFile(file.path));
}

/**
 * Fetches (or reads, with `sourceDir`) the rota of each year of the window and the Comunidad's
 * list. Today's year missing, a file that cannot be read, or the list: an error. The next year's
 * rota, not yet published, is no error.
 */
async function fetchEsMadridDuty(
	window: DutyWindow,
	options: DutyFetchOptions,
): Promise<DutyFetch> {
	const fetched: DutyFetch = { files: [], records: [], errors: {} };
	const { years, today } = esMadridDutyYears(window);
	let urls = new Map<number, string>();
	if (!options.sourceDir) {
		if (options.offline) throw new Error("--offline needs --source-dir (no network)");
		try {
			urls = esMadridDutyUrls(
				await fetchJson<Ckan>(
					options.env.ETL_DUTY_ES_MADRID_PACKAGE_URL || DEFAULT_ES_MADRID_DUTY_PACKAGE_URL,
				),
			);
		} catch (error) {
			fetched.errors.package = `fetch: ${error instanceof Error ? error.message : String(error)}`;
			return fetched;
		}
	}
	const steps: { key: string; year: number | null }[] = [
		...years.map((year) => ({ key: `madrid-${year}`, year })),
		{ key: LIST_KEY, year: null },
	];
	for (const { key, year } of steps) {
		let stage = "fetch";
		try {
			let file: SourceFile | null = null;
			const name = year === null ? PHARMACIES.file : esMadridDutyFile(year);
			if (options.sourceDir) {
				const path = join(options.sourceDir, name);
				file = await inspectLocalFile(key, path, true).catch((error: NodeJS.ErrnoException) => {
					if (error.code === "ENOENT" && year !== null && year !== today) return null;
					throw error;
				});
			} else {
				const url =
					year === null
						? options.env.ETL_ES_POINTS_ES_MADRID_FARMACIAS_URL || PHARMACIES.url
						: urls.get(year);
				if (!url && year !== null && year !== today) {
					options.log(`${key}: not published yet`);
					continue;
				}
				if (!url) throw new Error(`no CSV of ${year} in the dataset`);
				file = await downloadFile({ key, url, path: join(options.workDir, name), text: true });
			}
			if (!file) continue;
			stage = "parse";
			const records = await readChecked(file, (data) =>
				year === null ? readEsMadridPharmacyCodes(data) : readEsMadridDutyFile(key, data),
			);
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

const PROVINCE = ES_DUTY_SOURCES[ES_MADRID_DUTY_ID];

/** The city of Madrid's rota of pharmacies on duty. */
export const esMadridDutySource: DutySource = {
	id: ES_MADRID_DUTY_ID,
	runSource: `duty-${ES_MADRID_DUTY_ID}`,
	country: "ES",
	timeZone: ES_DUTY_TIME_ZONE,
	licence:
		spain.registries.find((registry) => registry.id === ES_MADRID_DUTY_ID)?.licence ?? "CC BY 4.0",
	idScheme: ES_ID_SCHEME,
	professionCodes: [ES_PHARMACY],
	addressKey: esDutyStreetKey,
	fetch: (window, options) => fetchEsMadridDuty(window, options),
	normalize: (fetched, window) => normalizeEsMadridDuty(fetched, window),
	async placeResolver(sql) {
		const index = await loadEsDutyPlaces(sql, [PROVINCE]);
		return (slot) => placeEsDutyTown(slot.town, PROVINCE, index);
	},
};
