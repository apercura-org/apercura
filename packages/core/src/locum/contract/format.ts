import { isoWeekday, type LocalDate, parseLocalDate } from "../../time";
import { type DayPart, type LocumDay, sortDays } from "../days";

/*
 * French formatting for the printed contract. Written by hand rather than with `Intl`: the same
 * contract must give the same bytes on every machine, whatever its ICU data.
 */

const NBSP = "\u00a0";
const MONTHS = [
	"janvier",
	"février",
	"mars",
	"avril",
	"mai",
	"juin",
	"juillet",
	"août",
	"septembre",
	"octobre",
	"novembre",
	"décembre",
];
const WEEKDAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
const PART_NOTES: Record<DayPart, string> = {
	full: "",
	morning: " (matin)",
	afternoon: " (après-midi)",
};

/** No-break spaces where French typography wants them, so no line starts with a colon. */
export function typeset(text: string): string {
	return text
		.replace(/ ([:;!?»%€])/g, `${NBSP}$1`)
		.replace(/« /g, `«${NBSP}`)
		.replace(/\b([RLD])\. (\d)/g, `$1.${NBSP}$2`);
}

const ordinal = (day: number) => (day === 1 ? "1er" : String(day));

/** "2 novembre 2026". */
export function frenchDate(date: LocalDate): string {
	const { day, month, year } = parseLocalDate(date);
	return `${ordinal(day)} ${MONTHS[month - 1]} ${year}`;
}

/** "Novembre 2026 : lundi 2, mardi 3 (matin)", one line per month. */
export function daysByMonth(days: readonly LocumDay[]): string[] {
	const months = new Map<string, string[]>();
	for (const { date, part } of sortDays(days)) {
		const civil = parseLocalDate(date);
		const name = `${MONTHS[civil.month - 1]} ${civil.year}`;
		const line = `${WEEKDAYS[isoWeekday(civil) - 1]} ${ordinal(civil.day)}${PART_NOTES[part]}`;
		months.set(name, [...(months.get(name) ?? []), line]);
	}
	return [...months].map(
		([name, lines]) => `${name.charAt(0).toUpperCase()}${name.slice(1)} : ${lines.join(", ")}.`,
	);
}

/** "1 234,50 €". */
export function euros(cents: number): string {
	const units = String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+$)/g, NBSP);
	return `${units},${String(cents % 100).padStart(2, "0")}${NBSP}€`;
}

/** "72,5 %". */
export function percent(value: number): string {
	return `${String(value).replace(".", ",")}${NBSP}%`;
}

/** "12 jours", "1 jour", "2,5 jours": a half-day counts for half. */
export function dayCount(days: readonly LocumDay[]): string {
	const total = days.reduce((sum, day) => sum + (day.part === "full" ? 1 : 0.5), 0);
	return `${String(total).replace(".", ",")}${NBSP}${total >= 2 ? "jours" : "jour"}`;
}
