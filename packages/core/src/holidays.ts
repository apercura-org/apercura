/**
 * Public holidays, computed: no list to keep up to date, no network. France only for now, the
 * market whose owners state their hours most: elsewhere no day is a holiday, so nothing is guessed.
 *
 * France (Code du travail, L3133-1): eleven days everywhere, three of them moving with Easter
 * (Easter Monday, Ascension, Whit Monday); Good Friday and 26 December in Alsace-Moselle
 * (L3134-13: Moselle, Bas-Rhin, Haut-Rhin); and the commemoration of the abolition of slavery in
 * the overseas departments, each on its own day (decree 83-1003 as amended): Guadeloupe 27 May,
 * Martinique 22 May, Guyane 10 June, La Réunion 20 December, Mayotte 27 April. The overseas
 * collectivities (975, 977, 978) keep their own calendars and are left out.
 */
import type { CalendarDate } from "@internationalized/date";
import { type LocalDate, parseLocalDate } from "./time";

export const PUBLIC_HOLIDAY_KEYS = [
	"new_year",
	"good_friday",
	"easter_monday",
	"labour_day",
	"victory_day",
	"ascension",
	"whit_monday",
	"bastille_day",
	"assumption",
	"all_saints",
	"armistice",
	"christmas",
	"st_stephen",
	"abolition_of_slavery",
] as const;
export type PublicHolidayKey = (typeof PUBLIC_HOLIDAY_KEYS)[number];

export interface PublicHoliday {
	date: LocalDate;
	key: PublicHolidayKey;
}

/** The departments of Alsace-Moselle, under their local law. */
const ALSACE_MOSELLE = new Set(["57", "67", "68"]);

/** The day each overseas department commemorates the abolition of slavery, `MM-DD`. */
const ABOLITION_OF_SLAVERY: ReadonlyMap<string, string> = new Map([
	["971", "05-27"],
	["972", "05-22"],
	["973", "06-10"],
	["974", "12-20"],
	["976", "04-27"],
]);

/** Easter Sunday of a Gregorian year (the anonymous algorithm, Meeus/Jones/Butcher). */
export function easterSunday(year: number): CalendarDate {
	const a = year % 19;
	const b = Math.floor(year / 100);
	const c = year % 100;
	const d = Math.floor(b / 4);
	const e = b % 4;
	const f = Math.floor((b + 8) / 25);
	const g = Math.floor((b - f + 1) / 3);
	const h = (19 * a + b - d - g + 15) % 30;
	const i = Math.floor(c / 4);
	const k = c % 4;
	const l = (32 + 2 * e + 2 * i - h - k) % 7;
	const m = Math.floor((a + 11 * h + 22 * l) / 451);
	const month = Math.floor((h + l - 7 * m + 114) / 31);
	const day = ((h + l - 7 * m + 114) % 31) + 1;
	return parseLocalDate(
		`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
	);
}

const normalized = (code: string | null) => (code ?? "").trim().toUpperCase();

/**
 * France's public holidays of `year` in a department (its INSEE code, `2A` and `971` included),
 * in date order. Without a department, the eleven days every department has.
 */
export function frenchPublicHolidays(year: number, departmentCode: string | null): PublicHoliday[] {
	const department = normalized(departmentCode);
	const easter = easterSunday(year);
	const fixed = (monthDay: string, key: PublicHolidayKey): PublicHoliday => ({
		date: `${year}-${monthDay}`,
		key,
	});
	const moving = (days: number, key: PublicHolidayKey): PublicHoliday => ({
		date: easter.add({ days }).toString(),
		key,
	});
	const days: PublicHoliday[] = [
		fixed("01-01", "new_year"),
		moving(1, "easter_monday"),
		fixed("05-01", "labour_day"),
		fixed("05-08", "victory_day"),
		moving(39, "ascension"),
		moving(50, "whit_monday"),
		fixed("07-14", "bastille_day"),
		fixed("08-15", "assumption"),
		fixed("11-01", "all_saints"),
		fixed("11-11", "armistice"),
		fixed("12-25", "christmas"),
	];
	if (ALSACE_MOSELLE.has(department)) {
		days.push(moving(-2, "good_friday"), fixed("12-26", "st_stephen"));
	}
	const abolition = ABOLITION_OF_SLAVERY.get(department);
	if (abolition) days.push(fixed(abolition, "abolition_of_slavery"));
	return days.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The public holiday on a civil day at a place, from its market and its region's code (a French
 * department), or null. Only France's are known: any other market has none.
 */
export function publicHolidayOn(
	country: string,
	regionCode: string | null,
	date: LocalDate,
): PublicHolidayKey | null {
	if (country !== "FR") return null;
	const year = Number(date.slice(0, 4));
	return frenchPublicHolidays(year, regionCode).find((day) => day.date === date)?.key ?? null;
}

/** Whether a market's holidays are known, so that its owners may say whether they close on them. */
export const knowsPublicHolidays = (country: string): boolean => country === "FR";
