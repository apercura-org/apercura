/**
 * What Spain's rotas of pharmacies on duty share (`./es-madrid.ts`, `./es-navarra.ts`,
 * `./es-castellon.ts`, `./es-zaragoza.ts`): their streets, read as the register's pages write
 * theirs; their towns, placed in the IGN's municipalities; their telephone numbers; their hours.
 *
 * Every rota gives its own hours, read from the data (never a rule of thumb); none gives a
 * pharmacist's name the import reads: a column or a field that holds one is never mapped.
 */
import { type LocalDate, parseLocalDate, toE164Es } from "@apercura/core";
import { spain } from "@apercura/core/country";
import {
	type DutySlot,
	dutyKindOf,
	ES_DUTY_TIME_ZONE,
	localDutySlot,
	MAX_DUTY_HOURS,
} from "@apercura/core/duty";
import type { Sql } from "../lib/db";
import { fold, repairMojibake, streetWords } from "../sources/es/cartociudad";
import { municipalityKey } from "../sources/es/locate";
import { titleCaseEs } from "../sources/es/names";

/**
 * Types of way the rotas abbreviate and the register's lists do not (`Pl Santiago`, `PS
 * EXTREMADURA`, `Bº Iriartea`): dropped from a street's words with the others (`streetWords`).
 */
const ROTA_WAY_WORDS = new Set([
	"PL",
	"PZ",
	"PS",
	"PSO",
	"AVD",
	"AVDA",
	"BO",
	"TRAV",
	"TRV",
	"PJE",
	"GL",
	"URB",
	"PG",
	"POL",
	"CR",
	"CRTA",
	"RDA",
	"CM",
	"CMO",
]);

/**
 * The key a rota's street and a page's address are compared by: the words that name the street
 * (no type of way, abbreviated or not, no particle), in order, then the house number, the first
 * one after the comma (`CL BLANCA DE CASTILLA,  11` and `Calle de Blanca de Castilla, 11` give
 * `BLANCA CASTILLA|11`; `Avda. Salvador Allende, 5-7` and `Avenida Salvador Allende, 5` meet;
 * `Calle SAN LUIS, Nº 2 BAJO A 6-7` gives `LUIS SAN|2` like `Calle San Luis, 2`). Empty without
 * a number (`S/N`): such an address is never compared.
 */
export function esDutyStreetKey(street: string): string {
	const text = repairMojibake(street);
	const comma = text.indexOf(",");
	let head = comma >= 0 ? text.slice(0, comma) : text;
	// `Nº 5`, `N 5`, `num. 5`, `5-7`, `19 . Próx. …`: the first number right after the comma.
	let number =
		comma >= 0
			? (/^(?:N|NO|NUM|NUMERO)?\s*(\d+)/.exec(fold(text.slice(comma + 1)))?.[1] ?? null)
			: null;
	if (number === null) {
		// No number after a comma (`AV GENERAL 1`, `Avenida Puente del Pilar 31, local 6`, `Osa
		// Mayor 14`, `Avenida Alcalde Sainz de Varanda nº 26`): the words before the first number.
		const words = fold(head).split(" ");
		const at = words.findIndex((word, index) => index > 0 && /^\d+$/.test(word));
		if (at < 0) return "";
		head = words
			.slice(0, at)
			.filter((word, index, all) => !(index === all.length - 1 && /^(?:N|NO|NUM)$/.test(word)))
			.join(" ");
		number = words[at] ?? null;
	}
	if (!number) return "";
	const words = [...streetWords(head)].filter((word) => !ROTA_WAY_WORDS.has(word));
	if (words.length === 0) return "";
	return `${words.sort().join(" ")}|${Number(number)}`;
}

/** Types of way a rota abbreviates at the start of a street, spelled out for the pages. */
const WAY_PREFIXES: readonly [RegExp, string][] = [
	[/^(?:CL|C\/|C\.|CALLE)\.?\s+/i, "Calle "],
	[/^(?:AV|AVD|AVDA|AVENIDA)\.?\s+/i, "Avenida "],
	[/^(?:PS|PSO|PASEO|Pº)\.?\s+/i, "Paseo "],
	[/^(?:PZ|PZA|PL|PLAZA)\.?\s+/i, "Plaza "],
	[/^(?:CTRA|CARRETERA)\.?\s+/i, "Carretera "],
	[/^(?:GTA|GLORIETA)\.?\s+/i, "Glorieta "],
	[/^(?:RDA|RONDA)\.?\s+/i, "Ronda "],
	[/^(?:TRAV|TRVA|TRAVESIA|TRAVESÍA)\.?\s+/i, "Travesía "],
	[/^(?:Bº|BO|BARRIO)\.?\s+/i, "Barrio "],
];

/**
 * A rota's street as a page prints it: spaces collapsed, an abbreviated type of way spelled out
 * (`CL BLANCA DE CASTILLA,  11` → `Calle Blanca de Castilla, 11`), capitals title-cased as the
 * register's names are (`titleCaseEs`). Null when empty.
 */
export function esDutyStreet(raw: string): string | null {
	let text = repairMojibake(raw).replace(/\s+/g, " ").replace(/\s+,/g, ",").trim();
	if (!text) return null;
	for (const [pattern, way] of WAY_PREFIXES) {
		if (pattern.test(text)) {
			const rest = text.replace(pattern, "");
			text = `${way}${rest === rest.toLocaleUpperCase("es") ? titleCaseEs(rest) : rest}`;
			return text.replace(/^(\S+ )(\p{Lu})(\p{Ll}*) /u, (whole, way, first, others) =>
				["De", "Del", "La", "Las", "Los", "El"].includes(`${first}${others}`)
					? `${way}${first.toLocaleLowerCase("es")}${others} `
					: whole,
			);
		}
	}
	return text === text.toLocaleUpperCase("es") ? titleCaseEs(text) : text;
}

/** A pharmacy a rota names, named after where it is (never after a pharmacist). */
export function esDutyName(street: string, town: string): string {
	return `Farmacia ${[street.replace(/,\s*/g, " "), town].filter(Boolean).join(", ")}`;
}

/** A rota's address as a page prints it: the street, then the postcode and the town. */
export function esDutyAddress(street: string, postcode: string | null, town: string): string {
	return spain.address.lines({ street, postcode, city: town }).join(", ");
}

/**
 * The pharmacy's telephone number as a rota gives it, E.164, and what was left out: a mobile
 * number (6 or 7), more often a person's than a pharmacy's line, is not kept, nor one that is no
 * Spanish number. Of two numbers, the first.
 */
export function esDutyPhone(raw: string): {
	phone: string | null;
	left: "mobile" | "invalid" | null;
} {
	const text = raw.trim();
	if (!text) return { phone: null, left: null };
	// Two lines (`976000001 / 976000002`, `976000001-976000002`): the first.
	const [first = text] = text.split(/\s*[/;,]\s*|(?<=\d{9})\s*-\s*(?=\d)/);
	const phone = toE164Es(text) ?? toE164Es(first);
	if (!phone) return { phone: null, left: "invalid" };
	if (/^\+34[67]/.test(phone)) return { phone: null, left: "mobile" };
	return { phone, left: null };
}

/** `9`, `9:30`, `09.30`, `21:00 h` as minutes after midnight, or null. */
export function esDutyTime(text: string): number | null {
	const match = /^(\d{1,2})(?:[:.h](\d{2}))?$/.exec(text.trim());
	if (!match?.[1]) return null;
	const hours = Number(match[1]);
	const minutes = Number(match[2] ?? 0);
	if (hours > 24 || minutes > 59 || (hours === 24 && minutes > 0)) return null;
	return hours * 60 + minutes;
}

/**
 * The slot of a local date from a rota's start and end times (minutes after midnight): an end at
 * or before the start is the next day's (`21` to `9`, `9:30` to `9:30`: 24 hours). Its kind
 * follows the day and the hours (`dutyKindOf`). Null when it would run longer than any duty does.
 */
export function esDutySlot(date: LocalDate, start: number, end: number): DutySlot | null {
	if (start < 0 || start >= 24 * 60 || end > 48 * 60) return null;
	const until = end <= start ? end + 24 * 60 : end;
	if (until - start > MAX_DUTY_HOURS * 60) return null;
	return localDutySlot(date, start, until, dutyKindOf(date, until), ES_DUTY_TIME_ZONE);
}

const MONTHS: Readonly<Record<string, number>> = {
	ENERO: 1,
	FEBRERO: 2,
	MARZO: 3,
	ABRIL: 4,
	MAYO: 5,
	JUNIO: 6,
	JULIO: 7,
	AGOSTO: 8,
	SEPTIEMBRE: 9,
	SETIEMBRE: 9,
	OCTUBRE: 10,
	NOVIEMBRE: 11,
	DICIEMBRE: 12,
};

/** `de 9:15 h. a 13:45 h.`, `De 9 mañana a 22:00 h.`, `De 21:00 h a 9:00 h. del día siguiente`. */
const SPAN =
	/\bde\s+(\d{1,2}(?:[:.]\d{2})?)\s*(?:h\b\.?|horas\b|de la mañana\b|mañana\b)?\s*a\s+(\d{1,2}(?:[:.]\d{2})?)\s*(?:h\b\.?|horas\b)?\s*(?:de la noche|noche)?\s*(?:\.\s*)?(del?\s+d[ií]a\s+siguiente)?/giu;

/**
 * The periods a rota's sentence of hours gives on `date`, minutes after midnight (an end the next
 * day past 1440): every `de … a …` it holds (`Abiertas de 9:15 h. a 13:45 h. y de 17:00 h. a
 * 21:30 h. noche`: two), an end the next day when it says so or when it is not after the start
 * (`de 9 a 9 del día siguiente`: 24 hours). A period in brackets for a month (`(en Junio de 9:15
 * a 13:45 horas)`) replaces the others in that month and is left out in the others. Empty when it
 * gives none.
 */
export function esDutyHoursText(text: string, date: LocalDate): { start: number; end: number }[] {
	const month = parseLocalDate(date).month;
	const normal = text.replace(/_x000d_/gi, " ").replace(/\s+/g, " ");
	let chosen = normal;
	for (const bracket of normal.matchAll(/\(\s*en\s+([\p{L}]+)([^)]*)\)/giu)) {
		chosen = chosen.replace(bracket[0], " ");
		const named = MONTHS[fold(bracket[1] ?? "")];
		if (named === month) chosen = bracket[2] ?? "";
	}
	const periods: { start: number; end: number }[] = [];
	for (const match of chosen.matchAll(SPAN)) {
		const start = match[1] ? esDutyTime(match[1]) : null;
		const end = match[2] ? esDutyTime(match[2]) : null;
		if (start === null || end === null || start >= 24 * 60) continue;
		periods.push({ start, end: match[3] || end <= start ? end + 24 * 60 : end });
	}
	return periods;
}

/** `dd/mm/yyyy` (or `dd-mm-yyyy`, `yyyy-mm-dd…`) as a local date, or null when it is none. */
export function esDutyDate(value: string): LocalDate | null {
	const text = value.trim();
	const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
	const ymd = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(text);
	const [year, month, day] = dmy
		? [dmy[3], dmy[2], dmy[1]]
		: ymd
			? [ymd[1], ymd[2], ymd[3]]
			: [null, null, null];
	if (!year || !month || !day) return null;
	try {
		return parseLocalDate(`${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`).toString();
	} catch {
		return null;
	}
}

/** A municipality of the provinces a rota covers. */
export type EsDutyPlace = { id: number; code: string; name: string; province: string };

export type EsDutyPlaceIndex = {
	byCode: ReadonlyMap<string, EsDutyPlace>;
	/** By province, then by each key of its names (the whole name, and each of a pair). */
	byName: ReadonlyMap<string, ReadonlyMap<string, readonly EsDutyPlace[]>>;
};

/**
 * The keys a municipality's name is known by: the whole name and each name of a bilingual pair
 * (`Pamplona/Iruña`, `Pamplona / Iruña`: `PAMPLONA IRUNA`, `PAMPLONA`, `IRUNA`), without accents,
 * articles or a bracketed article (`Alcora (l')`, `l'Alcora`: `ALCORA`).
 */
export function esTownKeys(name: string): string[] {
	const text = name.replace(/\(\s*(?:el|la|los|las|l'|els|les)\s*\)/giu, "").trim();
	const keys = [text, ...text.split("/")].map((part) => municipalityKey(part.trim()));
	return [...new Set(keys.filter(Boolean))];
}

export function buildEsDutyPlaceIndex(places: readonly EsDutyPlace[]): EsDutyPlaceIndex {
	const byCode = new Map<string, EsDutyPlace>();
	const byName = new Map<string, Map<string, EsDutyPlace[]>>();
	for (const place of places) {
		byCode.set(place.code, place);
		const names = byName.get(place.province) ?? new Map<string, EsDutyPlace[]>();
		for (const key of esTownKeys(place.name)) {
			const list = names.get(key) ?? [];
			if (!list.includes(place)) list.push(place);
			names.set(key, list);
		}
		byName.set(place.province, names);
	}
	return { byCode, byName };
}

/** The municipalities of the provinces (INE codes) a rota covers. */
export async function loadEsDutyPlaces(
	sql: Sql,
	provinces: readonly string[],
): Promise<EsDutyPlaceIndex> {
	const places = await sql<EsDutyPlace[]>`
		SELECT id, code, name, department_code AS province
		FROM directory.places
		WHERE country = 'ES' AND kind = 'commune' AND removed_at IS NULL
			AND department_code = ANY (${[...provinces]}::text[])
	`;
	return buildEsDutyPlaceIndex(places);
}

/**
 * The municipality a rota's town names in its province: a town the rota writes its own way
 * (`aliases`, by any of `esTownKeys`: a council or a district of a municipality, a Castilian name
 * the IGN writes in Valencian), else the one municipality whose name, or one name of whose pair,
 * is the town's, or one of its pair's. Null when none or several fit: never a guess.
 */
export function placeEsDutyTown(
	town: string | null,
	province: string,
	index: EsDutyPlaceIndex,
	aliases: Readonly<Record<string, string>> = {},
): number | null {
	if (!town) return null;
	const keys = esTownKeys(town);
	const aliased = keys.map((key) => aliases[key]).find(Boolean);
	if (aliased) return index.byCode.get(aliased)?.id ?? null;
	const names = index.byName.get(province);
	if (!names) return null;
	const found = new Set<EsDutyPlace>();
	for (const key of keys) for (const place of names.get(key) ?? []) found.add(place);
	const [only] = [...found];
	return found.size === 1 && only ? only.id : null;
}
