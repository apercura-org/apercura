/**
 * The city of Zaragoza's rota of pharmacies on duty: the Ayuntamiento de Zaragoza's API of its
 * electronic office (`/sede/servicio/farmacia.json?tipo=guardia&fecha=dd-mm-yyyy`, documented at
 * https://www.zaragoza.es/docs-api_sede/), which answers, for any date, the pharmacies on duty that
 * day with their hours, without a key. Reused under the city's general conditions of reuse (its
 * legal notice: commercial and non-commercial reuse, the source cited as "Origen de los datos:
 * Ayuntamiento de Zaragoza", the meaning of the information never altered).
 *
 * One request per day of the window, asking for four fields only (`fl=id,calle,telefonos,guardia`):
 * the city's id of the pharmacy, its address, its telephone and the duty (its date and hours:
 * `Abiertas de 9:15 h. a 9:15 h. del día siguiente`, `Abiertas de 9:15 h. a 13:45 h. y de 17:00
 * h. a 21:30 h. noche`, and on Saturdays the pharmacies open in the morning beside those on duty,
 * `de 9:30 a 13:30 horas (en Junio de 9:15 a 13:45 horas)`). **Never asked for**: the title, which
 * names some pharmacies after their pharmacist, its e-mail, web site and descriptions.
 *
 * A day's answer replaces that day's slots only (`replaces: "days"`): the days it gives. Every
 * pharmacy is in the city (INE `50297`), matched to the pages by its address there.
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
import { downloadFile, inspectLocalFile, type SourceFile } from "../lib/files";
import {
	esDutyAddress,
	esDutyDate,
	esDutyHoursText,
	esDutyName,
	esDutyPhone,
	esDutySlot,
	esDutyStreet,
	esDutyStreetKey,
	loadEsDutyPlaces,
} from "./es";
import type { DutyFetch, DutyFetchOptions, DutyNormalized, DutyRecord, DutySource } from "./types";

export const ES_ZARAGOZA_DUTY_ID = "es-zaragoza-guardias";

/** The API's list of pharmacies; `tipo`, `fecha` and the fields asked for are added. */
export const DEFAULT_ES_ZARAGOZA_DUTY_URL = "https://www.zaragoza.es/sede/servicio/farmacia.json";

/** The city: every pharmacy of the rota is in it. */
const CITY = { code: "50297", name: "Zaragoza" } as const;

/** A day's answer in `--source-dir` (fixtures, offline runs): `zaragoza-guardias-2026-12-14.json`. */
export const esZaragozaDutyFile = (day: string) => `zaragoza-guardias-${day}.json`;

/** The URL of a day's answer: the four fields read, at most 500 pharmacies (73 on a Saturday). */
export function esZaragozaDutyUrl(base: string, day: string): string {
	const date = parseLocalDate(day);
	const fecha = `${String(date.day).padStart(2, "0")}-${String(date.month).padStart(2, "0")}-${date.year}`;
	return `${base}?tipo=guardia&fecha=${fecha}&rows=500&fl=id,calle,telefonos,guardia`;
}

/** The days of a window, in order. */
export function windowDays(window: DutyWindow): string[] {
	const days: string[] = [];
	for (let day = parseLocalDate(window.firstDay); day.toString() <= window.lastDay; ) {
		days.push(day.toString());
		day = day.add({ days: 1 });
	}
	return days;
}

type Answer = {
	totalCount?: number;
	result?: {
		id?: number | string;
		calle?: string;
		telefonos?: string;
		guardia?: { fecha?: string; horario?: string };
	}[];
};

/**
 * The pharmacies of a day's answer, the fields read only. Throws when it is not the API's answer,
 * or when it holds more pharmacies than it gave (a page left out).
 */
export function readEsZaragozaDutyAnswer(day: string, data: Buffer): DutyRecord[] {
	const answer = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data)) as Answer;
	if (!answer || typeof answer !== "object" || typeof answer.totalCount !== "number") {
		throw new Error("not the API's answer: no totalCount");
	}
	const rows = answer.result ?? [];
	if (rows.length < answer.totalCount) {
		throw new Error(`${rows.length} pharmacies of ${answer.totalCount}: a page is missing`);
	}
	return rows.map((row, index) => ({
		file: day,
		lineNo: index + 1,
		fields: {
			id: String(row.id ?? "").trim(),
			street: (row.calle ?? "").replace(/\s+/g, " ").trim(),
			phone: (row.telefonos ?? "").trim(),
			date: (row.guardia?.fecha ?? "").trim(),
			hours: (row.guardia?.horario ?? "").trim(),
		},
	}));
}

/**
 * Turns the pharmacies of each day into slots: the duty's date (the day asked for), its periods,
 * the city's id and an address, else quarantined (the sample keeps the id). Each period is a slot.
 */
export function normalizeEsZaragozaDuty(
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
		const field = (name: string) => record.fields[name] ?? "";
		const id = field("id");
		const quarantine = (reason: string) =>
			result.quarantined.push({
				file: record.file,
				lineNo: record.lineNo,
				reason,
				sample: id.slice(0, 16),
			});
		const date = esDutyDate(field("date"));
		if (!date || date !== record.file) {
			quarantine(date ? "not the day asked for" : "no date");
			continue;
		}
		if (!/^\d{1,9}$/.test(id)) {
			quarantine("no pharmacy id");
			continue;
		}
		const street = esDutyStreet(field("street"));
		if (!street) {
			quarantine("no address");
			continue;
		}
		const periods = esDutyHoursText(field("hours"), date);
		const slots = periods.map((period) => esDutySlot(date, period.start, period.end));
		if (slots.length === 0 || slots.some((slot) => slot === null)) {
			quarantine("no hours");
			continue;
		}
		const { phone, left } = esDutyPhone(field("phone"));
		if (left === "mobile") count("mobilePhones");
		if (left === "invalid") count("invalidPhones");
		for (const slot of slots) {
			if (!slot) continue;
			if (!startsInWindow(slot, window)) {
				result.skipped["outside the window"] = (result.skipped["outside the window"] ?? 0) + 1;
				continue;
			}
			if (seen.has(`${id}|${slot.startsAt}`)) {
				result.skipped.duplicate = (result.skipped.duplicate ?? 0) + 1;
				continue;
			}
			seen.add(`${id}|${slot.startsAt}`);
			result.slots.push({
				...slot,
				file: record.file,
				lineNo: record.lineNo,
				sourceKey: id,
				officialId: null,
				name: esDutyName(street, CITY.name),
				street,
				town: CITY.name,
				district: null,
				placeCode: CITY.code,
				address: esDutyAddress(street, null, CITY.name),
				phone,
			});
		}
	}
	return result;
}

/** Files outside these sizes are broken (a day: 1 to 25 kB). */
const FILE_BYTES = { min: 2, max: 2 * 1024 * 1024 };

/**
 * Fetches (or reads, with `sourceDir`) each day's answer. Online, a day that cannot be fetched or
 * read is an error; offline, a day without a file is left out (the fixtures give a few).
 */
async function fetchEsZaragozaDuty(
	window: DutyWindow,
	options: DutyFetchOptions,
): Promise<DutyFetch> {
	const fetched: DutyFetch = { files: [], records: [], errors: {} };
	if (!options.sourceDir && options.offline) {
		throw new Error("--offline needs --source-dir (no network)");
	}
	const base = options.env.ETL_DUTY_ES_ZARAGOZA_URL || DEFAULT_ES_ZARAGOZA_DUTY_URL;
	for (const day of windowDays(window)) {
		let stage = "fetch";
		try {
			let file: SourceFile | null;
			if (options.sourceDir) {
				file = await inspectLocalFile(
					day,
					join(options.sourceDir, esZaragozaDutyFile(day)),
					true,
				).catch((error: NodeJS.ErrnoException) => {
					if (error.code === "ENOENT") return null;
					throw error;
				});
				if (!file) continue;
			} else {
				file = await downloadFile({
					key: day,
					url: esZaragozaDutyUrl(base, day),
					path: join(options.workDir, esZaragozaDutyFile(day)),
					text: true,
				});
			}
			if (file.bytes < FILE_BYTES.min || file.bytes > FILE_BYTES.max) {
				throw new Error(`${file.bytes} bytes, outside ${FILE_BYTES.min}–${FILE_BYTES.max}`);
			}
			if (file.utf8Valid === false) throw new Error("invalid UTF-8 byte sequence");
			stage = "parse";
			const records = readEsZaragozaDutyAnswer(day, await readFile(file.path));
			fetched.files.push(file);
			fetched.records.push(...records);
		} catch (error) {
			fetched.errors[day] = `${stage}: ${error instanceof Error ? error.message : String(error)}`;
			options.log(`${day}: ${fetched.errors[day]}`);
		}
	}
	options.log(`zaragoza: ${fetched.files.length} days, ${fetched.records.length} pharmacies`);
	return fetched;
}

const PROVINCE = ES_DUTY_SOURCES[ES_ZARAGOZA_DUTY_ID];

/** The city of Zaragoza's rota of pharmacies on duty. */
export const esZaragozaDutySource: DutySource = {
	id: ES_ZARAGOZA_DUTY_ID,
	runSource: `duty-${ES_ZARAGOZA_DUTY_ID}`,
	country: "ES",
	timeZone: ES_DUTY_TIME_ZONE,
	licence:
		spain.registries.find((registry) => registry.id === ES_ZARAGOZA_DUTY_ID)?.licence ??
		"Reutilización autorizada",
	idScheme: ES_ID_SCHEME,
	professionCodes: [ES_PHARMACY],
	addressKey: esDutyStreetKey,
	replaces: "days",
	fetch: (window, options) => fetchEsZaragozaDuty(window, options),
	normalize: (fetched, window) => normalizeEsZaragozaDuty(fetched, window),
	async placeResolver(sql) {
		const index = await loadEsDutyPlaces(sql, [PROVINCE]);
		return (slot) => (slot.placeCode ? (index.byCode.get(slot.placeCode)?.id ?? null) : null);
	},
};
