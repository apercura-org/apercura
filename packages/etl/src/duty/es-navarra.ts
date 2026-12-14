/**
 * Navarra's rota of pharmacies on duty: the Gobierno de Navarra's "Farmacias de guardia"
 * (datosabiertos.navarra.es, Departamento de Salud, CC BY 4.0), one CSV rewritten every day with
 * the current and the previous week: a row per pharmacy, date and period, with its hours
 * (`desde`, `hasta`, whole hours: `9` to `22`, `21` to `10` the next morning, `9` to `9` the next
 * day). The file is found through the dataset's CKAN description, never by a pinned URL.
 *
 * Columns read, by header: the date, the hours, the town (`localidad`), the address, the
 * pharmacy's regional code (`cod_Farmacia`, `F00739`) and its telephone. **Never read**: the
 * column `farmacia`, the pharmacist's name, whose column is not even mapped.
 *
 * Places: the regional code is the one of SITNA's list of pharmacies (the `es-navarra-farmacias`
 * list `etl:es` already reads, CC BY 4.0), which gives each pharmacy's municipality (`CMUNICIPIO`,
 * INE `31` + three digits): a town the rota names is often a council within a municipality
 * (`Mutilva / Mutiloa`, in Aranguren). Only the code and the municipality of the list are read.
 * A pharmacy the list does not hold is placed by its town's name. Matched to the pages by its
 * address in that municipality: the register's regional code is not kept on the pages.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ES_ID_SCHEME } from "@apercura/core";
import { spain } from "@apercura/core/country";
import {
	type DutyWindow,
	ES_DUTY_SOURCES,
	ES_DUTY_TIME_ZONE,
	startsInWindow,
} from "@apercura/core/duty";
import { ES_PHARMACY } from "@apercura/core/taxonomy";
import { downloadFile, fetchJson, inspectLocalFile, type SourceFile } from "../lib/files";
import { readDbf } from "../lib/shapefile";
import { readZipEntries } from "../lib/zip";
import { clean, columnsOf, csvRecords } from "../sources/cy/text";
import { ES_POINT_LISTS, esRegionalKey } from "../sources/es/points";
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

export const ES_NAVARRA_DUTY_ID = "es-navarra-guardias";

/** The dataset's description in the portal's CKAN API. */
export const DEFAULT_ES_NAVARRA_DUTY_PACKAGE_URL =
	"https://datosabiertos.navarra.es/api/3/action/package_show?id=farmacias-de-guardia";

/** The rota in `--source-dir` (fixtures, offline runs). */
export const ES_NAVARRA_DUTY_FILE = "navarra-guardias.csv";

/** SITNA's list of pharmacies, as `etl:es` names it. */
const PHARMACIES = ES_POINT_LISTS["es-navarra-farmacias"];

/** Files outside these sizes are broken (13 December 2026: 57 kB; the list: 52 kB). */
const FILE_BYTES = { min: 100, max: 10 * 1024 * 1024 };

/** The columns read, by header. The pharmacist's name (`farmacia`) is not one of them. */
const COLUMNS = {
	date: ["fecha"],
	from: ["desde"],
	until: ["hasta"],
	town: ["localidad"],
	street: ["direccion", "dirección"],
	code: ["cod_Farmacia", "cod_farmacia"],
	phone: ["telefono", "teléfono"],
} as const;

type Column = keyof typeof COLUMNS;

const LIST_KEY = "sitna";

type Ckan = { result?: { resources?: { format?: string; url?: string }[] } };

/** The rota's CSV file in the dataset's CKAN description, or null. */
export function esNavarraDutyUrl(ckan: Ckan): string | null {
	const csv = (ckan.result?.resources ?? []).find(
		(resource) => (resource.format ?? "").trim().toUpperCase() === "CSV" && resource.url,
	);
	return csv?.url ?? null;
}

/** The rows of the rota, the columns read only. Throws when it is not the rota. */
export function readEsNavarraDutyFile(data: Buffer): DutyRecord[] {
	const [header, ...rows] = csvRecords(data);
	if (!header) throw new Error("not the rota of pharmacies on duty: empty file");
	const columns = columnsOf(header.fields, COLUMNS, "rota of pharmacies on duty");
	const records: DutyRecord[] = [];
	for (const { lineNo, fields } of rows) {
		const read = Object.fromEntries(
			(Object.keys(COLUMNS) as Column[]).map((column) => [column, clean(fields[columns[column]])]),
		) as Record<Column, string>;
		if (!read.date && !read.code && !read.street) continue;
		records.push({ file: "navarra", lineNo, fields: read });
	}
	return records;
}

/**
 * SITNA's list of pharmacies: each one's regional code and municipality (INE), nothing else of
 * its table decoded.
 */
export function readEsNavarraPharmacyTowns(archive: Buffer): DutyRecord[] {
	const dbf = readZipEntries(archive, (name) => /\.dbf$/i.test(name))[0];
	if (!dbf) throw new Error("not SITNA's list of pharmacies: no .dbf");
	const table = readDbf(dbf.data, {
		encoding: "windows-1252",
		only: ["IDFARMACIA", "CMUNICIPIO"],
	});
	for (const name of ["IDFARMACIA", "CMUNICIPIO"]) {
		if (!table.fields.some((field) => field.name === name)) {
			throw new Error(`not SITNA's list of pharmacies: no column ${name}`);
		}
	}
	return table.records.map((record, index) => ({
		file: LIST_KEY,
		lineNo: index + 1,
		fields: { code: record.IDFARMACIA ?? "", municipality: record.CMUNICIPIO ?? "" },
	}));
}

/**
 * Turns the rows into slots: a date, whole hours, a regional code, an address and a town, else
 * quarantined (the sample keeps the code). A pharmacy given twice for the same period is one
 * slot. Its municipality is SITNA's, by its code.
 */
export function normalizeEsNavarraDuty(
	fetched: Pick<DutyFetch, "records">,
	window: DutyWindow,
): DutyNormalized {
	const result: DutyNormalized = {
		lines: 0,
		slots: [],
		quarantined: [],
		skipped: {},
		counters: { mobilePhones: 0, invalidPhones: 0, placedByList: 0, placedByTown: 0 },
	};
	const count = (name: string) => {
		result.counters[name] = (result.counters[name] ?? 0) + 1;
	};
	const municipalityOf = new Map<string, string>();
	for (const record of fetched.records) {
		if (record.file !== LIST_KEY) continue;
		const code = esRegionalKey(record.fields.code ?? "");
		const number = (record.fields.municipality ?? "").trim();
		if (code && /^\d{1,3}$/.test(number)) municipalityOf.set(code, `31${number.padStart(3, "0")}`);
	}
	const seen = new Set<string>();
	for (const record of fetched.records) {
		if (record.file === LIST_KEY) continue;
		result.lines++;
		const field = (name: Column) => record.fields[name] ?? "";
		const code = esRegionalKey(field("code"));
		const quarantine = (reason: string) =>
			result.quarantined.push({
				file: record.file,
				lineNo: record.lineNo,
				reason,
				sample: code.slice(0, 16),
			});
		const date = esDutyDate(field("date"));
		if (!date) {
			quarantine("no date");
			continue;
		}
		if (!/^F\d{3,6}$/.test(code)) {
			quarantine("no pharmacy code");
			continue;
		}
		const street = esDutyStreet(field("street"));
		const town = field("town");
		if (!street || !town) {
			quarantine(street ? "no town" : "no address");
			continue;
		}
		const start = esDutyTime(field("from"));
		const end = esDutyTime(field("until"));
		const slot = start === null || end === null ? null : esDutySlot(date, start, end);
		if (!slot) {
			quarantine("no hours");
			continue;
		}
		if (!startsInWindow(slot, window)) {
			result.skipped["outside the window"] = (result.skipped["outside the window"] ?? 0) + 1;
			continue;
		}
		if (seen.has(`${code}|${slot.startsAt}`)) {
			result.skipped.duplicate = (result.skipped.duplicate ?? 0) + 1;
			continue;
		}
		seen.add(`${code}|${slot.startsAt}`);
		const { phone, left } = esDutyPhone(field("phone"));
		if (left === "mobile") count("mobilePhones");
		if (left === "invalid") count("invalidPhones");
		const placeCode = municipalityOf.get(code) ?? null;
		count(placeCode ? "placedByList" : "placedByTown");
		result.slots.push({
			...slot,
			file: record.file,
			lineNo: record.lineNo,
			sourceKey: code,
			officialId: null,
			name: esDutyName(street, town),
			street,
			town,
			district: null,
			placeCode,
			address: esDutyAddress(street, null, town),
			phone,
		});
	}
	return result;
}

async function readChecked(file: SourceFile, text: boolean, read: (data: Buffer) => DutyRecord[]) {
	if (file.bytes < FILE_BYTES.min || file.bytes > FILE_BYTES.max) {
		throw new Error(`${file.bytes} bytes, outside ${FILE_BYTES.min}–${FILE_BYTES.max}`);
	}
	if (text && file.utf8Valid === false) throw new Error("invalid UTF-8 byte sequence");
	return read(await readFile(file.path));
}

/** Fetches (or reads, with `sourceDir`) the rota and SITNA's list; either failing is an error. */
async function fetchEsNavarraDuty(options: DutyFetchOptions): Promise<DutyFetch> {
	const fetched: DutyFetch = { files: [], records: [], errors: {} };
	let rotaUrl: string | null = null;
	if (!options.sourceDir) {
		if (options.offline) throw new Error("--offline needs --source-dir (no network)");
		try {
			rotaUrl = esNavarraDutyUrl(
				await fetchJson<Ckan>(
					options.env.ETL_DUTY_ES_NAVARRA_PACKAGE_URL || DEFAULT_ES_NAVARRA_DUTY_PACKAGE_URL,
				),
			);
		} catch (error) {
			fetched.errors.package = `fetch: ${error instanceof Error ? error.message : String(error)}`;
			return fetched;
		}
	}
	const steps = [
		{ key: "navarra", name: ES_NAVARRA_DUTY_FILE, text: true, url: rotaUrl },
		{
			key: LIST_KEY,
			name: PHARMACIES.file,
			text: false,
			url: options.env.ETL_ES_POINTS_ES_NAVARRA_FARMACIAS_URL || PHARMACIES.url,
		},
	];
	for (const step of steps) {
		let stage = "fetch";
		try {
			let file: SourceFile;
			if (options.sourceDir) {
				file = await inspectLocalFile(step.key, join(options.sourceDir, step.name), step.text);
			} else {
				if (!step.url) throw new Error("no CSV in the dataset");
				file = await downloadFile({
					key: step.key,
					url: step.url,
					path: join(options.workDir, step.name),
					text: step.text,
				});
			}
			stage = "parse";
			const records = await readChecked(file, step.text, (data) =>
				step.key === LIST_KEY ? readEsNavarraPharmacyTowns(data) : readEsNavarraDutyFile(data),
			);
			fetched.files.push(file);
			fetched.records.push(...records);
			options.log(
				`${step.key}: ${file.bytes} bytes, ${records.length} rows, sha256 ${file.sha256.slice(0, 12)}`,
			);
		} catch (error) {
			fetched.errors[step.key] =
				`${stage}: ${error instanceof Error ? error.message : String(error)}`;
			options.log(`${step.key}: ${fetched.errors[step.key]}`);
		}
	}
	return fetched;
}

const PROVINCE = ES_DUTY_SOURCES[ES_NAVARRA_DUTY_ID];

/**
 * Towns the rota writes that are no municipality, for a pharmacy SITNA's list does not hold, by
 * `esTownKeys`: councils within a municipality (INE's nomenclature of population units). Read on
 * the rota of 7 to 20 December 2026; a town known nowhere stays unplaced, never guessed.
 */
export const ES_NAVARRA_DUTY_TOWNS: Readonly<Record<string, string>> = {
	// Mutilva (Mutiloa), a council of the Valle de Aranguren.
	"MUTILVA MUTILOA": "31023",
	MUTILVA: "31023",
	MUTILOA: "31023",
};

/** Navarra's rota of pharmacies on duty. */
export const esNavarraDutySource: DutySource = {
	id: ES_NAVARRA_DUTY_ID,
	runSource: `duty-${ES_NAVARRA_DUTY_ID}`,
	country: "ES",
	timeZone: ES_DUTY_TIME_ZONE,
	licence:
		spain.registries.find((registry) => registry.id === ES_NAVARRA_DUTY_ID)?.licence ?? "CC BY 4.0",
	idScheme: ES_ID_SCHEME,
	professionCodes: [ES_PHARMACY],
	addressKey: esDutyStreetKey,
	replaces: "days",
	fetch: (_window, options) => fetchEsNavarraDuty(options),
	normalize: (fetched, window) => normalizeEsNavarraDuty(fetched, window),
	async placeResolver(sql) {
		const index = await loadEsDutyPlaces(sql, [PROVINCE]);
		return (slot) => {
			const listed = slot.placeCode ? index.byCode.get(slot.placeCode) : undefined;
			return listed
				? listed.id
				: placeEsDutyTown(slot.town, PROVINCE, index, ES_NAVARRA_DUTY_TOWNS);
		};
	},
};
