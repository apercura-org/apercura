import type { LocalDate } from "../time";
import { type LocumDay, sortDays } from "./days";

/*
 * A replacement cancelled after it began: the days worked until then are still to be settled. One
 * side lists them, the other confirms, and that list takes the place of the planned days.
 */

/**
 * The planned days that may have been worked when the replacement was cancelled on the civil day
 * `cancelledOn`, that day included. None: it was cancelled before its first day.
 */
export function workableDays(planned: readonly LocumDay[], cancelledOn: LocalDate): LocumDay[] {
	return sortDays(planned).filter((day) => day.date <= cancelledOn);
}

/** Whether a day may be listed for what was planned: a full day may have been cut to one half. */
const fits = (worked: LocumDay, planned: LocumDay) =>
	planned.part === "full" || worked.part === planned.part;

export type WorkedDaysProblem = "unknown" | "settled";

/**
 * What is wrong with a list of worked days, if anything: a day twice, not planned or still to
 * come (`unknown`), or one that an accepted statement already settles and the list changes.
 */
export function workedDaysProblem(
	worked: readonly LocumDay[],
	workable: readonly LocumDay[],
	settled: readonly LocumDay[],
): WorkedDaysProblem | null {
	const planned = new Map(workable.map((day) => [day.date, day]));
	const listed = new Map(worked.map((day) => [day.date, day]));
	if (listed.size !== worked.length) return "unknown";
	for (const day of worked) {
		const plan = planned.get(day.date);
		if (!plan || !fits(day, plan)) return "unknown";
	}
	return settled.every((day) => listed.get(day.date)?.part === day.part) ? null : "settled";
}
