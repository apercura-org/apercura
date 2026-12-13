/**
 * The province of Castellón's rota of pharmacies on duty: the Diputación de Castellón's
 * "Ubicación y disponibilidad de las farmacias de guardia en la provincia de Castellón"
 * (datosabiertos.dipcas.es, an Opendatasoft portal; CC BY 4.0 in the dataset's metadata; "datos
 * facilitados por el Ilustre Colegio Oficial de Farmacéuticos de Castellón (ICOFCS)"), refreshed
 * every morning with the day's duty only: a record per pharmacy, its hours in a sentence
 * (`13/12/2026 De 9 a 9 del día siguiente`, `13/12/2026 De 9 mañana a 22:00 h.`). Read through
 * the portal's export API in JSON, which needs no key.
 *
 * Fields read: the hours (`horario`, whose date is the duty's), the address, the town
 * (`poblacion`), the postcode and the telephone. **Never read**: `farmacia`, the pharmacist's
 * name, and `horariofin`, a countdown written at export time; neither is mapped.
 *
 * A day at a time: a run replaces the slots of the day it reads (`replaces: "days"`), so the
 * previous day's, which may run until this morning, stay. The rota gives no code: a pharmacy's key
 * is its town and address, matched to the pages by its address in the municipality its town
 * names (`placeEsDutyTown`, and the rota's own names of a few: `ES_CASTELLON_DUTY_TOWNS`).
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ES_ID_SCHEME, normalizeEsPostcode } from "@apercura/core";
import { spain } from "@apercura/core/country";
import {
	type DutyWindow,
	ES_DUTY_SOURCES,
	ES_DUTY_TIME_ZONE,
	startsInWindow,
} from "@apercura/core/duty";
import { ES_PHARMACY } from "@apercura/core/taxonomy";
import { downloadFile, inspectLocalFile, type SourceFile } from "../lib/files";
import { fold } from "../sources/es/cartociudad";
import {
	esDutyAddress,
	esDutyDate,
	esDutyHoursText,
	esDutyName,
	esDutyPhone,
	esDutySlot,
	esDutyStreet,
	esDutyStreetKey,
	esTownKeys,
	loadEsDutyPlaces,
	placeEsDutyTown,
} from "./es";
import type { DutyFetch, DutyFetchOptions, DutyNormalized, DutyRecord, DutySource } from "./types";

export const ES_CASTELLON_DUTY_ID = "es-castellon-guardias";

/** The dataset's export in JSON (an array of records), from the portal's explore API. */
export const DEFAULT_ES_CASTELLON_DUTY_URL =
	"https://datosabiertos.dipcas.es/api/explore/v2.1/catalog/datasets/ubicacion-y-disponibilidad-de-las-farmacias-de-guardia-en-la-provincia-de-castel/exports/json";

/** The export in `--source-dir` (fixtures, offline runs). */
export const ES_CASTELLON_DUTY_FILE = "castellon-guardias.json";

/** Exports outside these sizes are broken (13 December 2026: 36 records, 13 kB). */
const FILE_BYTES = { min: 2, max: 5 * 1024 * 1024 };

/** The fields read. The pharmacist's name (`farmacia`) and `horariofin` are not among them. */
const FIELDS = ["horario", "direccion", "poblacion", "codpostal", "telefono"] as const;

type Field = (typeof FIELDS)[number];

/** The records of the export, the fields read only. Throws when it is not the rota's export. */
export function readEsCastellonDutyFile(data: Buffer): DutyRecord[] {
	const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data));
	if (!Array.isArray(parsed)) throw new Error("not the rota's export: no array of records");
	const records: DutyRecord[] = [];
	parsed.forEach((item, index) => {
		if (!item || typeof item !== "object") return;
		const row = item as Record<string, unknown>;
		if (index === 0 && !("horario" in row && "direccion" in row && "poblacion" in row)) {
			throw new Error("not the rota's export: no field horario, direccion or poblacion");
		}
		const fields = Object.fromEntries(
			FIELDS.map((name) => {
				const value = row[name];
				return [
					name,
					typeof value === "string" || typeof value === "number"
						? String(value).replace(/\s+/g, " ").trim()
						: "",
				];
			}),
		) as Record<Field, string>;
		records.push({ file: "castellon", lineNo: index + 1, fields });
	});
	return records;
}

/**
 * Towns the rota writes that are no municipality's name, by `esTownKeys`: the capital by its
 * short Castilian name, the beach districts of two municipalities (their `Grao`), and a
 * municipality the IGN names in Valencian only. Read on the rota of 13 December 2026; a town
 * known nowhere stays unplaced, never guessed.
 */
export const ES_CASTELLON_DUTY_TOWNS: Readonly<Record<string, string>> = {
	// Castelló de la Plana/Castellón de la Plana, and its Grau.
	CASTELLON: "12040",
	"GRAO DE CASTELLON": "12040",
	// Moncofa's Grau.
	"GRAO DE MONCOFA": "12077",
	// Vilafamés.
	VILLAFAMES: "12128",
};

/**
 * Turns the records into slots: a sentence of hours with its date and at least one period, an
 * address and a town, else quarantined (the sample keeps the town). Each period is a slot.
 */
export function normalizeEsCastellonDuty(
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
	const count = (name: string) => {
		result.counters[name] = (result.counters[name] ?? 0) + 1;
	};
	const seen = new Set<string>();
	for (const record of fetched.records) {
		result.lines++;
		const field = (name: Field) => record.fields[name] ?? "";
		const town = field("poblacion");
		const quarantine = (reason: string) =>
			result.quarantined.push({
				file: record.file,
				lineNo: record.lineNo,
				reason,
				sample: fold(town).slice(0, 16),
			});
		const hours = field("horario");
		const date = esDutyDate(/^(\d{1,2}\/\d{1,2}\/\d{4})/.exec(hours)?.[1] ?? "");
		if (!date) {
			quarantine("no date");
			continue;
		}
		const street = esDutyStreet(field("direccion"));
		if (!street || !town) {
			quarantine(street ? "no town" : "no address");
			continue;
		}
		const periods = esDutyHoursText(hours, date);
		const slots = periods.map((period) => esDutySlot(date, period.start, period.end));
		if (slots.length === 0 || slots.some((slot) => slot === null)) {
			quarantine("no hours");
			continue;
		}
		const key = `${esTownKeys(town)[0] ?? ""}|${esDutyStreetKey(street) || fold(street)}`.slice(
			0,
			120,
		);
		const { phone, left } = esDutyPhone(field("telefono"));
		if (left === "mobile") count("mobilePhones");
		if (left === "invalid") count("invalidPhones");
		const postcode = normalizeEsPostcode(field("codpostal"));
		for (const slot of slots) {
			if (!slot) continue;
			if (!startsInWindow(slot, window)) {
				result.skipped["outside the window"] = (result.skipped["outside the window"] ?? 0) + 1;
				continue;
			}
			if (seen.has(`${key}|${slot.startsAt}`)) {
				result.skipped.duplicate = (result.skipped.duplicate ?? 0) + 1;
				continue;
			}
			seen.add(`${key}|${slot.startsAt}`);
			result.slots.push({
				...slot,
				file: record.file,
				lineNo: record.lineNo,
				sourceKey: key,
				officialId: null,
				name: esDutyName(street, town),
				street,
				town,
				district: null,
				address: esDutyAddress(street, postcode, town),
				phone,
			});
		}
	}
	return result;
}

/** Fetches (or reads, with `sourceDir`) the day's export; failing is an error. */
async function fetchEsCastellonDuty(options: DutyFetchOptions): Promise<DutyFetch> {
	const fetched: DutyFetch = { files: [], records: [], errors: {} };
	let stage = "fetch";
	try {
		let file: SourceFile;
		if (options.sourceDir) {
			file = await inspectLocalFile(
				"castellon",
				join(options.sourceDir, ES_CASTELLON_DUTY_FILE),
				true,
			);
		} else {
			if (options.offline) throw new Error("--offline needs --source-dir (no network)");
			file = await downloadFile({
				key: "castellon",
				url: options.env.ETL_DUTY_ES_CASTELLON_URL || DEFAULT_ES_CASTELLON_DUTY_URL,
				path: join(options.workDir, ES_CASTELLON_DUTY_FILE),
				text: true,
			});
		}
		if (file.bytes < FILE_BYTES.min || file.bytes > FILE_BYTES.max) {
			throw new Error(`${file.bytes} bytes, outside ${FILE_BYTES.min}–${FILE_BYTES.max}`);
		}
		if (file.utf8Valid === false) throw new Error("invalid UTF-8 byte sequence");
		stage = "parse";
		const records = readEsCastellonDutyFile(await readFile(file.path));
		fetched.files.push(file);
		fetched.records.push(...records);
		options.log(
			`castellon: ${file.bytes} bytes, ${records.length} records, sha256 ${file.sha256.slice(0, 12)}`,
		);
	} catch (error) {
		fetched.errors.castellon = `${stage}: ${error instanceof Error ? error.message : String(error)}`;
		options.log(`castellon: ${fetched.errors.castellon}`);
	}
	return fetched;
}

const PROVINCE = ES_DUTY_SOURCES[ES_CASTELLON_DUTY_ID];

/** The province of Castellón's rota of pharmacies on duty. */
export const esCastellonDutySource: DutySource = {
	id: ES_CASTELLON_DUTY_ID,
	runSource: `duty-${ES_CASTELLON_DUTY_ID}`,
	country: "ES",
	timeZone: ES_DUTY_TIME_ZONE,
	licence:
		spain.registries.find((registry) => registry.id === ES_CASTELLON_DUTY_ID)?.licence ??
		"CC BY 4.0",
	idScheme: ES_ID_SCHEME,
	professionCodes: [ES_PHARMACY],
	addressKey: esDutyStreetKey,
	replaces: "days",
	fetch: (_window, options) => fetchEsCastellonDuty(options),
	normalize: (fetched, window) => normalizeEsCastellonDuty(fetched, window),
	async placeResolver(sql) {
		const index = await loadEsDutyPlaces(sql, [PROVINCE]);
		return (slot) => placeEsDutyTown(slot.town, PROVINCE, index, ES_CASTELLON_DUTY_TOWNS);
	},
};
