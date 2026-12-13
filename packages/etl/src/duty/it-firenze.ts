/**
 * The city of Florence's pharmacies on duty: the Comune di Firenze's "Turni Farmacie" (Direzione
 * Servizi Sociali, on dati.toscana.it, CC BY 4.0), a daily extraction of the pharmacies of the
 * city open outside the normal hours or at night today, as GeoJSON points.
 *
 * Fields read, by name: the street (`VIA`), the house number (`NCIVICO`, Florence's red numbers
 * `79R`) and its suffix (`ESPONENTECIV`), the date (`DATA_VALIDITA`, `13-12-2026`) and the hours
 * (`ORARIO_TURNO`: `9.00/20.00`, or `H24`, all day). **Never read**: the name (`DENOMINAZIONE`),
 * which may be the pharmacist's, and the point. The extraction gives no telephone.
 *
 * It gives today only: it replaces today only (`replaces: "days"`). Every pharmacy is in the city
 * (ISTAT `048017`), matched to the ministry's by its address there.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type LocalDate, parseLocalDate } from "@apercura/core";
import { italy } from "@apercura/core/country";
import {
	type DutyWindow,
	IT_DUTY_SOURCES,
	IT_DUTY_TIME_ZONE,
	startsInWindow,
} from "@apercura/core/duty";
import { IT_PHARMACY } from "@apercura/core/taxonomy";
import { downloadFile, inspectLocalFile, type SourceFile } from "../lib/files";
import { itMatchText } from "../sources/it/regional";
import {
	itDutyAddress,
	itDutyName,
	itDutySlot,
	itDutyStreet,
	itDutyStreetKey,
	loadItDutyPlaces,
} from "./it";
import type { DutyFetch, DutyFetchOptions, DutyNormalized, DutyRecord, DutySource } from "./types";

export const IT_FIRENZE_DUTY_ID = "it-firenze-turni-farmacie";

/** The dataset's GeoJSON distribution (its CKAN description on dati.toscana.it names it). */
export const DEFAULT_IT_FIRENZE_DUTY_URL =
	"https://data.comune.fi.it/datastore/download.php?id=6414&type=99&format=url&file_format=geojson&file_id=23089";

/** The extraction in `--source-dir` (fixtures, offline runs). */
export const IT_FIRENZE_DUTY_FILE = "firenze-turni-farmacie.geojson";

/** The city: every pharmacy of the extraction is in it. */
const CITY = { code: "048017", name: "Firenze" } as const;

/** Extractions outside these sizes are broken (13 December 2026: 12 pharmacies, 4.5 kB). */
const FILE_BYTES = { min: 2, max: 5 * 1024 * 1024 };

/** The properties read. */
const FIELDS = {
	street: "VIA",
	number: "NCIVICO",
	suffix: "ESPONENTECIV",
	date: "DATA_VALIDITA",
	hours: "ORARIO_TURNO",
} as const;

/** The pharmacies of the extraction, the properties read only. Throws when it is not GeoJSON. */
export function readItFirenzeDutyFile(data: Buffer): DutyRecord[] {
	const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data)) as {
		type?: string;
		features?: { properties?: Record<string, unknown> | null }[];
	};
	if (parsed?.type !== "FeatureCollection" || !Array.isArray(parsed.features)) {
		throw new Error("not the extraction: no GeoJSON FeatureCollection");
	}
	return parsed.features.map((feature, index) => {
		const properties = feature.properties ?? {};
		if (index === 0 && !(FIELDS.street in properties && FIELDS.hours in properties)) {
			throw new Error("not the extraction: no property VIA or ORARIO_TURNO");
		}
		const fields = Object.fromEntries(
			Object.entries(FIELDS).map(([name, key]) => {
				const value = properties[key];
				return [
					name,
					typeof value === "string" || typeof value === "number"
						? String(value).replace(/\s+/g, " ").trim()
						: "",
				];
			}),
		);
		return { file: "firenze", lineNo: index + 1, fields };
	});
}

/** `13-12-2026` (or `13/12/2026`) as a local date, or null. */
export function itFirenzeDutyDate(value: string): LocalDate | null {
	const match = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(value.trim());
	if (!match?.[1] || !match[2] || !match[3]) return null;
	try {
		return parseLocalDate(
			`${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`,
		).toString();
	} catch {
		return null;
	}
}

const time = (text: string): number | null => {
	const match = /^(\d{1,2})(?:[.:](\d{2}))?$/.exec(text.trim());
	if (!match?.[1]) return null;
	const hours = Number(match[1]);
	const minutes = Number(match[2] ?? 0);
	if (hours > 24 || minutes > 59 || (hours === 24 && minutes > 0)) return null;
	return hours * 60 + minutes;
};

/**
 * The periods of `ORARIO_TURNO`, minutes after midnight: `H24`, the whole day; `9.00/20.00`, and
 * several such separated by `-` or `;`; an end at or before its start, the next day's. Null when
 * it says something else.
 */
export function itFirenzeDutyHours(text: string): { start: number; end: number }[] | null {
	const value = text.trim().toUpperCase();
	if (/^H\s?24$/.test(value)) return [{ start: 0, end: 24 * 60 }];
	const periods: { start: number; end: number }[] = [];
	for (const part of value.split(/\s*[-;]\s*/)) {
		const [from = "", to = "", ...rest] = part.split("/");
		const start = time(from);
		const end = time(to);
		if (rest.length > 0 || start === null || end === null || start >= 24 * 60) return null;
		periods.push({ start, end: end <= start ? end + 24 * 60 : end });
	}
	return periods.length > 0 ? periods : null;
}

/**
 * Turns the pharmacies into slots: a date, hours it can read and an address, else quarantined (the
 * sample keeps the street). Each period is a slot.
 */
export function normalizeItFirenzeDuty(
	fetched: Pick<DutyFetch, "records">,
	window: DutyWindow,
): DutyNormalized {
	const result: DutyNormalized = {
		lines: 0,
		slots: [],
		quarantined: [],
		skipped: {},
		counters: {},
	};
	const seen = new Set<string>();
	for (const record of fetched.records) {
		result.lines++;
		const field = (name: keyof typeof FIELDS) => record.fields[name] ?? "";
		const number = [field("number"), field("suffix")].filter(Boolean).join("/");
		const street = itDutyStreet([field("street"), number].filter(Boolean).join(" "));
		const quarantine = (reason: string) =>
			result.quarantined.push({
				file: record.file,
				lineNo: record.lineNo,
				reason,
				sample: itMatchText(field("street")).slice(0, 16),
			});
		const date = itFirenzeDutyDate(field("date"));
		if (!date) {
			quarantine("no date");
			continue;
		}
		if (!street) {
			quarantine("no address");
			continue;
		}
		const periods = itFirenzeDutyHours(field("hours"));
		const slots = (periods ?? []).map((period) => itDutySlot(date, period.start, period.end));
		if (slots.length === 0 || slots.some((slot) => slot === null)) {
			quarantine("no hours");
			continue;
		}
		const key = (itDutyStreetKey(street) || itMatchText(street)).slice(0, 120);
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
				name: itDutyName(street, CITY.name),
				street,
				town: CITY.name,
				district: null,
				placeCode: CITY.code,
				address: itDutyAddress(street, CITY.name),
				phone: null,
			});
		}
	}
	return result;
}

/** Fetches (or reads, with `sourceDir`) the day's extraction; failing is an error. */
async function fetchItFirenzeDuty(options: DutyFetchOptions): Promise<DutyFetch> {
	const fetched: DutyFetch = { files: [], records: [], errors: {} };
	let stage = "fetch";
	try {
		let file: SourceFile;
		if (options.sourceDir) {
			file = await inspectLocalFile("firenze", join(options.sourceDir, IT_FIRENZE_DUTY_FILE), true);
		} else {
			if (options.offline) throw new Error("--offline needs --source-dir (no network)");
			file = await downloadFile({
				key: "firenze",
				url: options.env.ETL_DUTY_IT_FIRENZE_URL || DEFAULT_IT_FIRENZE_DUTY_URL,
				path: join(options.workDir, IT_FIRENZE_DUTY_FILE),
				text: true,
			});
		}
		if (file.bytes < FILE_BYTES.min || file.bytes > FILE_BYTES.max) {
			throw new Error(`${file.bytes} bytes, outside ${FILE_BYTES.min}–${FILE_BYTES.max}`);
		}
		if (file.utf8Valid === false) throw new Error("invalid UTF-8 byte sequence");
		stage = "parse";
		const records = readItFirenzeDutyFile(await readFile(file.path));
		fetched.files.push(file);
		fetched.records.push(...records);
		options.log(
			`firenze: ${file.bytes} bytes, ${records.length} pharmacies, sha256 ${file.sha256.slice(0, 12)}`,
		);
	} catch (error) {
		fetched.errors.firenze = `${stage}: ${error instanceof Error ? error.message : String(error)}`;
		options.log(`firenze: ${fetched.errors.firenze}`);
	}
	return fetched;
}

/** The city of Florence's pharmacies on duty. */
export const itFirenzeDutySource: DutySource = {
	id: IT_FIRENZE_DUTY_ID,
	runSource: `duty-${IT_FIRENZE_DUTY_ID}`,
	country: "IT",
	timeZone: IT_DUTY_TIME_ZONE,
	licence:
		italy.registries.find((registry) => registry.id === IT_FIRENZE_DUTY_ID)?.licence ?? "CC BY 4.0",
	idScheme: "IT-FARM",
	professionCodes: [IT_PHARMACY],
	addressKey: itDutyStreetKey,
	replaces: "days",
	fetch: (_window, options) => fetchItFirenzeDuty(options),
	normalize: (fetched, window) => normalizeItFirenzeDuty(fetched, window),
	async placeResolver(sql) {
		const places = await loadItDutyPlaces(sql, IT_DUTY_SOURCES[IT_FIRENZE_DUTY_ID]);
		return (slot) => (slot.placeCode ? (places.get(slot.placeCode) ?? null) : null);
	},
};
