import {
	instantToLocalDate,
	isoWeekday,
	type LocalDate,
	localToInstant,
} from "@apercura/core/time";
import { CalendarDate } from "@internationalized/date";

/** An ISO 8601 week: Monday to Sunday, named after the year its Thursday falls in. */
export interface IsoWeek {
	/** `2026-W53`. */
	id: string;
	number: number;
	monday: LocalDate;
	sunday: LocalDate;
}

function weekOf(monday: CalendarDate): IsoWeek {
	const thursday = monday.add({ days: 3 });
	const dayOfYear = thursday.compare(new CalendarDate(thursday.year, 1, 1));
	const number = Math.floor(dayOfYear / 7) + 1;
	return {
		id: `${thursday.year}-W${String(number).padStart(2, "0")}`,
		number,
		monday: monday.toString(),
		sunday: monday.add({ days: 6 }).toString(),
	};
}

/**
 * The last `count` weeks in `timeZone`, the current one last, with the instants that bound them:
 * week `i` runs from `edges[i]` to just before `edges[i + 1]`. Both are midnights there, so the
 * week of a change of clock lasts an hour less or more.
 */
export function lastWeeks(
	nowMs: number,
	count: number,
	timeZone: string,
): { weeks: IsoWeek[]; edges: number[] } {
	const today = instantToLocalDate(nowMs, timeZone);
	const current = today.subtract({ days: isoWeekday(today) - 1 });
	const mondays = Array.from({ length: count + 1 }, (_, index) =>
		current.add({ weeks: index + 1 - count }),
	);
	return {
		weeks: mondays.slice(0, count).map(weekOf),
		edges: mondays.map((monday) => localToInstant(monday, 0, timeZone)),
	};
}
