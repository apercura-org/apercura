/**
 * Friuli Venezia Giulia's pharmacies on duty: the region's "Farmacie" (Direzione Centrale Salute,
 * Politiche Sociali e Disabilità, on dati.friuliveneziagiulia.it, IODL 2.0), every pharmacy of the
 * region with its opening periods of today and tomorrow, each `normale` (its own hours) or `turno`
 * (on duty). Read through the portal's API (Socrata, `resource/jbxd-m6xe.json`), without a key.
 *
 * Fields read, by name: the region's id of the pharmacy, its municipality's ISTAT code and name,
 * its address, its telephone, and each period (`orari_<n>_da`, `orari_<n>_a`, `orari_<n>_tipo`):
 * local times, a day's end written `23:59`. **Never read**: the sign (`insegna`) and the company
 * name (`ragionesociale`), which name pharmacies after their pharmacists, the health authority and
 * the coordinates.
 *
 * Only the `turno` periods are slots; a period ending at `23:59` ends at midnight, where the next
 * one, from `00:00`, carries it on (one slot). The answer gives two days: it replaces those days
 * only (`replaces: "days"`). The region's id is not the ministry's code: a pharmacy is matched to
 * its page by its address in its municipality.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseLocalDate } from "@apercura/core";
import { italy } from "@apercura/core/country";
import {
	type DutyWindow,
	dutyKindOf,
	IT_DUTY_SOURCES,
	IT_DUTY_TIME_ZONE,
	localDutySlot,
	startsInWindow,
} from "@apercura/core/duty";
import { IT_PHARMACY } from "@apercura/core/taxonomy";
import { downloadFile, inspectLocalFile, type SourceFile } from "../lib/files";
import {
	itDutyAddress,
	itDutyName,
	itDutyPhone,
	itDutyStreet,
	itDutyStreetKey,
	loadItDutyPlaces,
} from "./it";
import type { DutyFetch, DutyFetchOptions, DutyNormalized, DutyRecord, DutySource } from "./types";

export const IT_FVG_DUTY_ID = "it-fvg-farmacie-turno";

/** The API's rows: every pharmacy of the region (417 on 13 December 2026), in one page. */
export const IT_FVG_DUTY_LIMIT = 5000;

export const DEFAULT_IT_FVG_DUTY_URL = `https://www.dati.friuliveneziagiulia.it/resource/jbxd-m6xe.json?$limit=${IT_FVG_DUTY_LIMIT}&$order=id`;

/** The answer in `--source-dir` (fixtures, offline runs). */
export const IT_FVG_DUTY_FILE = "fvg-farmacie.json";

/** Answers outside these sizes are broken (13 December 2026: 417 rows, 226 kB). */
const FILE_BYTES = { min: 2, max: 20 * 1024 * 1024 };

const PERIOD = /^orari_(\d{1,2})_(da|a|tipo)$/;

/**
 * The rows of the answer, the fields read only. Throws when it is not the API's answer, or when it
 * holds as many rows as the page could (a page left out).
 */
export function readItFvgDutyAnswer(data: Buffer): DutyRecord[] {
	const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data));
	if (!Array.isArray(parsed)) throw new Error("not the API's answer: no array of rows");
	if (parsed.length >= IT_FVG_DUTY_LIMIT) {
		throw new Error(`${parsed.length} rows, the page's limit: a page is missing`);
	}
	const records: DutyRecord[] = [];
	parsed.forEach((item, index) => {
		if (!item || typeof item !== "object") return;
		const row = item as Record<string, unknown>;
		if (index === 0 && !("id" in row && "idcomune" in row && "indirizzo" in row)) {
			throw new Error("not the region's pharmacies: no field id, idcomune or indirizzo");
		}
		const text = (value: unknown) =>
			typeof value === "string" || typeof value === "number"
				? String(value).replace(/\s+/g, " ").trim()
				: "";
		const fields: Record<string, string> = {
			id: text(row.id),
			municipality: text(row.idcomune),
			town: text(row.comune),
			street: text(row.indirizzo),
			phone: text(row.telefono),
		};
		for (const [key, value] of Object.entries(row)) {
			if (PERIOD.test(key)) fields[key] = text(value);
		}
		records.push({ file: "fvg", lineNo: index + 1, fields });
	});
	return records;
}

/** `2026-12-14T19:30:00.000`: its local date and minutes after midnight, or null. */
export function itFvgDutyTime(value: string): { date: string; minutes: number } | null {
	const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(value.trim());
	if (!match?.[1]) return null;
	const hours = Number(match[2]);
	const minutes = Number(match[3]);
	if (hours > 23 || minutes > 59) return null;
	try {
		parseLocalDate(match[1]);
	} catch {
		return null;
	}
	return { date: match[1], minutes: hours * 60 + minutes };
}

const daysBetween = (from: string, to: string) =>
	Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/**
 * A pharmacy's periods on duty, in order, those that follow each other made one (`19:30` to
 * `23:59`, then `00:00` to `08:30`: one night), each as its local start date and minutes after that
 * date's midnight. Null when a period on duty cannot be read.
 */
export function itFvgDutyPeriods(
	fields: Readonly<Record<string, string>>,
): { date: string; start: number; end: number }[] | null {
	const periods: { date: string; start: number; end: number }[] = [];
	const numbers = new Set<number>();
	for (const key of Object.keys(fields)) {
		const match = PERIOD.exec(key);
		if (match?.[1]) numbers.add(Number(match[1]));
	}
	for (const n of [...numbers].sort((a, b) => a - b)) {
		if ((fields[`orari_${n}_tipo`] ?? "").toLowerCase() !== "turno") continue;
		const from = itFvgDutyTime(fields[`orari_${n}_da`] ?? "");
		const to = itFvgDutyTime(fields[`orari_${n}_a`] ?? "");
		if (!from || !to) return null;
		// A day's end, written 23:59: midnight.
		const toMinutes = to.minutes === 23 * 60 + 59 ? 24 * 60 : to.minutes;
		const end = daysBetween(from.date, to.date) * 24 * 60 + toMinutes;
		if (end <= from.minutes) return null;
		periods.push({ date: from.date, start: from.minutes, end });
	}
	periods.sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
	const merged: { date: string; start: number; end: number }[] = [];
	for (const period of periods) {
		const last = merged.at(-1);
		if (last) {
			const offset = daysBetween(last.date, period.date) * 24 * 60;
			const start = offset + period.start;
			const end = offset + period.end;
			if (start === last.end && end <= 48 * 60) {
				last.end = end;
				continue;
			}
		}
		merged.push({ ...period });
	}
	return merged;
}

/**
 * Turns the rows into slots: a pharmacy's periods on duty, its region's id, its municipality's code
 * and its address, else quarantined (the sample keeps the id). A pharmacy without a period on duty
 * is no slot.
 */
export function normalizeItFvgDuty(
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
	const skip = (reason: string) => {
		result.skipped[reason] = (result.skipped[reason] ?? 0) + 1;
	};
	for (const record of fetched.records) {
		result.lines++;
		const field = (name: string) => record.fields[name] ?? "";
		const id = field("id");
		const quarantine = (reason: string) =>
			result.quarantined.push({
				file: record.file,
				lineNo: record.lineNo,
				reason,
				sample: id.slice(0, 16),
			});
		const periods = itFvgDutyPeriods(record.fields);
		if (periods === null) {
			quarantine("no hours");
			continue;
		}
		if (periods.length === 0) {
			skip("not on duty");
			continue;
		}
		if (!/^\d{1,9}$/.test(id)) {
			quarantine("no pharmacy id");
			continue;
		}
		const municipality = field("municipality");
		const street = itDutyStreet(field("street"));
		const town = field("town");
		if (!/^\d{4,6}$/.test(municipality) || !town) {
			quarantine("no town");
			continue;
		}
		if (!street) {
			quarantine("no address");
			continue;
		}
		const { phone, left } = itDutyPhone(field("phone"));
		if (left === "mobile") count("mobilePhones");
		if (left === "invalid") count("invalidPhones");
		for (const period of periods) {
			const slot = localDutySlot(
				period.date,
				period.start,
				period.end,
				dutyKindOf(period.date, period.end),
				IT_DUTY_TIME_ZONE,
			);
			if (!startsInWindow(slot, window)) {
				skip("outside the window");
				continue;
			}
			result.slots.push({
				...slot,
				file: record.file,
				lineNo: record.lineNo,
				sourceKey: id,
				officialId: null,
				name: itDutyName(street, town),
				street,
				town,
				district: null,
				placeCode: municipality.padStart(6, "0"),
				address: itDutyAddress(street, town),
				phone,
			});
		}
	}
	return result;
}

/** Fetches (or reads, with `sourceDir`) the region's pharmacies; failing is an error. */
async function fetchItFvgDuty(options: DutyFetchOptions): Promise<DutyFetch> {
	const fetched: DutyFetch = { files: [], records: [], errors: {} };
	let stage = "fetch";
	try {
		let file: SourceFile;
		if (options.sourceDir) {
			file = await inspectLocalFile("fvg", join(options.sourceDir, IT_FVG_DUTY_FILE), true);
		} else {
			if (options.offline) throw new Error("--offline needs --source-dir (no network)");
			file = await downloadFile({
				key: "fvg",
				url: options.env.ETL_DUTY_IT_FVG_URL || DEFAULT_IT_FVG_DUTY_URL,
				path: join(options.workDir, IT_FVG_DUTY_FILE),
				text: true,
			});
		}
		if (file.bytes < FILE_BYTES.min || file.bytes > FILE_BYTES.max) {
			throw new Error(`${file.bytes} bytes, outside ${FILE_BYTES.min}–${FILE_BYTES.max}`);
		}
		if (file.utf8Valid === false) throw new Error("invalid UTF-8 byte sequence");
		stage = "parse";
		const records = readItFvgDutyAnswer(await readFile(file.path));
		fetched.files.push(file);
		fetched.records.push(...records);
		options.log(
			`fvg: ${file.bytes} bytes, ${records.length} rows, sha256 ${file.sha256.slice(0, 12)}`,
		);
	} catch (error) {
		fetched.errors.fvg = `${stage}: ${error instanceof Error ? error.message : String(error)}`;
		options.log(`fvg: ${fetched.errors.fvg}`);
	}
	return fetched;
}

/** Friuli Venezia Giulia's pharmacies on duty. */
export const itFvgDutySource: DutySource = {
	id: IT_FVG_DUTY_ID,
	runSource: `duty-${IT_FVG_DUTY_ID}`,
	country: "IT",
	timeZone: IT_DUTY_TIME_ZONE,
	licence:
		italy.registries.find((registry) => registry.id === IT_FVG_DUTY_ID)?.licence ?? "IODL 2.0",
	idScheme: "IT-FARM",
	professionCodes: [IT_PHARMACY],
	addressKey: itDutyStreetKey,
	replaces: "days",
	fetch: (_window, options) => fetchItFvgDuty(options),
	normalize: (fetched, window) => normalizeItFvgDuty(fetched, window),
	async placeResolver(sql) {
		const places = await loadItDutyPlaces(sql, IT_DUTY_SOURCES[IT_FVG_DUTY_ID]);
		return (slot) => (slot.placeCode ? (places.get(slot.placeCode) ?? null) : null);
	},
};
