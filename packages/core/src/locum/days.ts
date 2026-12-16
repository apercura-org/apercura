import { type IsoWeekday, isoWeekday, type LocalDate, parseLocalDate } from "../time";

/*
 * The days of a replacement: civil dates at the practice, each worked in full or for one half. An
 * agreement names precise days, never an open period (the Ordres ask for the dates), so a period
 * is always expanded into its days.
 */

export const DAY_PARTS = ["full", "morning", "afternoon"] as const;
export type DayPart = (typeof DAY_PARTS)[number];

export interface LocumDay {
	/** Civil date, `YYYY-MM-DD`. */
	date: LocalDate;
	part: DayPart;
}

/** About six months of full weeks: longer is another kind of contract. */
export const MAX_MISSION_DAYS = 184;

/** `date` moved by `days` civil days. */
export function addDays(date: LocalDate, days: number): LocalDate {
	return parseLocalDate(date).add({ days }).toString();
}

/** Days since 1970-01-01, as PostgreSQL counts `date - '1970-01-01'`. */
function dayNumber(date: LocalDate): number {
	return Date.parse(`${date}T00:00:00Z`) / 86_400_000;
}

/** Days from one civil date to another, both included; 0 when `to` is before `from`. */
export function periodLength(from: LocalDate, to: LocalDate): number {
	return Math.max(0, dayNumber(to) - dayNumber(from) + 1);
}

/**
 * The days of a period that fall on the chosen weekdays, all with the same part. Stops one day
 * over the limit: enough to say the period is too long.
 */
export function daysOfPeriod(
	period: {
		from: LocalDate;
		to: LocalDate;
		weekdays: readonly IsoWeekday[];
		part: DayPart;
	},
	limit = MAX_MISSION_DAYS,
): LocumDay[] {
	const days: LocumDay[] = [];
	const length = Math.min(periodLength(period.from, period.to), (limit + 1) * 7);
	const from = parseLocalDate(period.from);
	for (let offset = 0; offset < length && days.length <= limit; offset++) {
		const date = from.add({ days: offset });
		if (period.weekdays.includes(isoWeekday(date))) {
			days.push({ date: date.toString(), part: period.part });
		}
	}
	return days;
}

/** The same days in date order. */
export function sortDays(days: readonly LocumDay[]): LocumDay[] {
	return [...days].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

type DaysProblem = "empty" | "too_many" | "invalid" | "duplicate" | "past";

/** What is wrong with a mission's days on the civil day `today` at the practice, if anything. */
export function daysProblem(days: readonly LocumDay[], today: LocalDate): DaysProblem | null {
	if (days.length === 0) return "empty";
	if (days.length > MAX_MISSION_DAYS) return "too_many";
	if (days.some((day) => !isRealDate(day.date))) return "invalid";
	if (new Set(days.map((day) => day.date)).size !== days.length) return "duplicate";
	if (days.some((day) => day.date < today)) return "past";
	return null;
}

function isRealDate(date: string): boolean {
	try {
		parseLocalDate(date);
		return true;
	} catch {
		return false;
	}
}

/** First and last day of a non-empty list, in any order. */
export function daysSpan(days: readonly LocumDay[]): { startsOn: LocalDate; endsOn: LocalDate } {
	const sorted = sortDays(days);
	const first = sorted[0];
	const last = sorted.at(-1);
	if (!first || !last) throw new RangeError("A replacement has at least one day");
	return { startsOn: first.date, endsOn: last.date };
}

/**
 * The half-days a day occupies, as a half-open range `[start, end)`: two per civil day, the
 * morning of day `d` at `2d` and its afternoon at `2d + 1`. The column
 * `locum.engagement_days.slot` computes the same numbers.
 */
export function halfDaySlot(day: LocumDay): [start: number, end: number] {
	const first = dayNumber(day.date) * 2;
	if (day.part === "morning") return [first, first + 1];
	if (day.part === "afternoon") return [first + 1, first + 2];
	return [first, first + 2];
}

/** The dates on which two lists of days ask for the same half-day, in order. */
export function overlappingDates(
	one: readonly LocumDay[],
	other: readonly LocumDay[],
): LocalDate[] {
	const taken = new Map(other.map((day) => [day.date, halfDaySlot(day)]));
	return sortDays(one)
		.filter((day) => {
			const slot = taken.get(day.date);
			if (!slot) return false;
			const [start, end] = halfDaySlot(day);
			return start < slot[1] && slot[0] < end;
		})
		.map((day) => day.date);
}
