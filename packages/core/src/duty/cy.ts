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
 * The pharmacy holidays the decree's annex lists keep Sunday's hours; the rota does not mark them
 * and this module does not list them, so a holiday on a weekday starts at 13:30 here, later than
 * the pharmacy opens (an understatement, never a pharmacy shown open when it is not).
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
	/** A Sunday. */
	sundayStart: 8 * 60,
	/** The closing time: 22:00 in winter, 23:00 in summer. */
	end: { winter: 22 * 60, summer: 23 * 60 },
} as const;

/** The decree's period of a date: summer from 1 May to 30 September, winter otherwise. */
export function cyDutySeason(date: CalendarDate): "winter" | "summer" {
	return date.month >= 5 && date.month <= 9 ? "summer" : "winter";
}

/** The slot of a pharmacy the rota puts on duty on `date` (a local date in Cyprus). */
export function cyDutySlot(date: LocalDate | CalendarDate): DutySlot {
	const day = typeof date === "string" ? parseLocalDate(date) : date;
	const weekday = isoWeekday(day);
	const kind: DutyKind = weekday >= 6 ? "weekend" : "night";
	const start = weekday === 7 ? CY_DUTY_HOURS.sundayStart : CY_DUTY_HOURS.weekdayStart;
	return localDutySlot(day, start, CY_DUTY_HOURS.end[cyDutySeason(day)], kind, CY_DUTY_TIME_ZONE);
}
