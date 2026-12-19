import { ISO_WEEKDAYS, type OpeningRange } from "@apercura/core/schedule";
import type { IsoWeekday } from "@apercura/core/time";
import type { PractitionerSchedule } from "~/server/schedule/read";
import type { OpeningHoursInput } from "./structured-data";

const SCHEMA_DAYS: Record<IsoWeekday, string> = {
	1: "Monday",
	2: "Tuesday",
	3: "Wednesday",
	4: "Thursday",
	5: "Friday",
	6: "Saturday",
	7: "Sunday",
};

/** schema.org's `closes` is a time of the same day: one that ends with it closes at 23:59. */
const closing = (end: string) => (end === "24:00" ? "23:59" : end);

/**
 * One place's hours and closures for the structured data: each range once, with the days that
 * share it, then every absence the page announces as a day open from 00:00 to 00:00 between its
 * dates, which is how a closure is written, then the days of its dated view that differ from the
 * week: a public holiday it closes on or a day it closes the same way, and special hours as
 * ranges valid that day only.
 */
export function openingHoursInput(
	schedule: Pick<PractitionerSchedule, "hours" | "absences">,
	siteId: number,
): OpeningHoursInput[] {
	const place = schedule.hours.find((hours) => hours.siteId === siteId);
	const week = place?.week ?? {};
	const byRange = new Map<string, OpeningRange & { days: string[] }>();
	for (const weekday of ISO_WEEKDAYS) {
		for (const range of week[weekday] ?? []) {
			const key = `${range.start}-${range.end}`;
			const known = byRange.get(key) ?? { ...range, days: [] };
			known.days.push(SCHEMA_DAYS[weekday]);
			byRange.set(key, known);
		}
	}
	return [
		...[...byRange.values()].map(({ days, start, end }) => ({
			days,
			opens: start,
			closes: closing(end),
		})),
		...schedule.absences
			.filter((absence) => absence.siteId === null || absence.siteId === siteId)
			.map(({ startsOn, endsOn }) => ({
				days: [],
				opens: "00:00",
				closes: "00:00",
				validFrom: startsOn,
				validThrough: endsOn,
			})),
		...(place?.days ?? []).flatMap(({ date, status, ranges }): OpeningHoursInput[] => {
			if (status !== "holiday" && status !== "exception") return [];
			const dated = { days: [], validFrom: date, validThrough: date };
			return ranges.length === 0
				? [{ ...dated, opens: "00:00", closes: "00:00" }]
				: ranges.map(({ start, end }) => ({ ...dated, opens: start, closes: closing(end) }));
		}),
	];
}
