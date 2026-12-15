/**
 * The hours of Cyprus's on-duty pharmacies ("διημερεύοντα φαρμακεία"). The Pharmaceutical
 * Services' rota names, for each date and district, the pharmacies on duty, and no hours: the
 * hours are the law's, the decree on the opening hours of pharmacies (Κ.Δ.Π. 210/2022, as amended
 * by Κ.Δ.Π. 335/2024 and 51/2026), which the Pharmaceutical Services' page of the rota cites.
 *
 * - The winter period runs from 1 October to 30 April, the summer period from 1 May to 30
 *   September.
 * - Monday, Tuesday, Thursday and Friday: on duty from 13:30 to 15:00 and from 18:30 to 22:00 in
 *   winter (13:30 to 16:00 and 19:30 to 23:00 in summer). In between, every pharmacy, the one on
 *   duty too, keeps its ordinary afternoon hours: the pharmacy on duty is open from 13:30 to 22:00
 *   (23:00) without a break.
 * - Wednesday and Saturday, when the others close at 13:30: from 13:30 to 22:00 (23:00).
 * - Sunday: from 08:00 to 22:00 (23:00).
 * - From the closing time to 08:00 the next morning the pharmacist must be reachable for an urgent
 *   prescription, by the telephone of their home. That is not an opening, and the rota's home
 *   telephone number is personal data the import never reads: no slot covers the night.
 *
 * - The holidays the Pharmacy Council's notice lists keep Sunday's hours: from 08:00 to 22:00.
 *   The rota does not mark them; {@link CY_DUTY_HOLIDAYS} lists those of the winter notice in
 *   force, only within its validity. A moveable feast, or a holiday of the summer notice, is not
 *   listed and starts at 13:30 here on a weekday, later than the pharmacy opens (an
 *   understatement, never a pharmacy shown open when it is not).
 */
import type { CalendarDate } from "@internationalized/date";
import { isoWeekday, type LocalDate, parseLocalDate } from "../time";
import { type DutyKind, type DutySlot, localDutySlot } from "./slots";

/** Cyprus's one time zone. */
export const CY_DUTY_TIME_ZONE = "Europe/Nicosia";

/** Minutes after midnight: when duty starts, and when it ends in each period. */
export const CY_DUTY_HOURS = {
	/** A working day or a Saturday: when the ordinary pharmacies close for the afternoon. */
	weekdayStart: 13 * 60 + 30,
	/** A Sunday, or a holiday of {@link CY_DUTY_HOLIDAYS}. */
	sundayStart: 8 * 60,
	/** The closing time: 22:00 in winter, 23:00 in summer. */
	end: { winter: 22 * 60, summer: 23 * 60 },
} as const;

/**
 * The fixed holidays (`MM-DD`) on which the pharmacy on duty keeps Sunday's hours, from the Pharmacy
 * Council's notice under Κ.Δ.Π. 210/2022, 335/2024 and 51/2026, para. 3(β), in force from
 * 1 October 2026 to 30 April 2027 (the Pharmaceutical Services' page of the rota,
 * https://www.gov.cy/moh-phs/documents/diimereyonta-farmakeia/, read 2026-12-15). Applied only
 * within that validity. The notice lists no moveable feast (Clean Monday, Easter), and no list of
 * the summer notice was checked: those are not listed, so such a day keeps its weekday's hours
 * here (an understatement, never a pharmacy shown open when it is not).
 */
export const CY_DUTY_HOLIDAYS = {
	validFrom: "2026-10-01",
	validThrough: "2027-04-30",
	days: ["10-01", "10-28", "12-25", "12-26", "01-01", "01-06", "03-15", "03-25", "04-01"],
} as const satisfies {
	validFrom: LocalDate;
	validThrough: LocalDate;
	days: readonly string[];
};

/** Whether `date` is a holiday of {@link CY_DUTY_HOLIDAYS}, within the notice's validity. */
export function isCyDutyHoliday(date: CalendarDate): boolean {
	const iso = date.toString();
	if (iso < CY_DUTY_HOLIDAYS.validFrom || iso > CY_DUTY_HOLIDAYS.validThrough) return false;
	return (CY_DUTY_HOLIDAYS.days as readonly string[]).includes(iso.slice(5));
}

/** The decree's period of a date: summer from 1 May to 30 September, winter otherwise. */
export function cyDutySeason(date: CalendarDate): "winter" | "summer" {
	return date.month >= 5 && date.month <= 9 ? "summer" : "winter";
}

/** The slot of a pharmacy the rota puts on duty on `date` (a local date in Cyprus). */
export function cyDutySlot(date: LocalDate | CalendarDate): DutySlot {
	const day = typeof date === "string" ? parseLocalDate(date) : date;
	const weekday = isoWeekday(day);
	const holiday = isCyDutyHoliday(day);
	const kind: DutyKind = holiday ? "holiday" : weekday >= 6 ? "weekend" : "night";
	const start = holiday || weekday === 7 ? CY_DUTY_HOURS.sundayStart : CY_DUTY_HOURS.weekdayStart;
	return localDutySlot(day, start, CY_DUTY_HOURS.end[cyDutySeason(day)], kind, CY_DUTY_TIME_ZONE);
}
