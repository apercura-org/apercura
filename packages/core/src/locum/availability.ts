import type { LocalDate } from "../time";
import type { DayPart, LocumDay } from "./days";

/*
 * The days a locum says they can work. A day that is not listed is unknown, never "busy": only
 * the engagements say that someone is taken.
 */

type Half = "morning" | "afternoon";

const halvesOf = (part: DayPart): readonly Half[] =>
	part === "full" ? ["morning", "afternoon"] : [part];

/** What is left of a part of a day once the half-days already given are taken out of it. */
export function freePart(part: DayPart, taken: readonly DayPart[]): DayPart | null {
	const gone = new Set(taken.flatMap(halvesOf));
	const [first, second] = halvesOf(part).filter((half) => !gone.has(half));
	if (!first) return null;
	return second ? "full" : first;
}

/**
 * The days of a mission the person marked as available for at least that part of the day.
 * `server/locum/candidates.ts` counts the same in SQL.
 */
export function fittingDays(
	mission: readonly LocumDay[],
	available: readonly LocumDay[],
): LocalDate[] {
	const parts = new Map(available.map((day) => [day.date, day.part]));
	return mission
		.filter((day) => {
			const part = parts.get(day.date);
			return part === "full" || part === day.part;
		})
		.map((day) => day.date);
}
