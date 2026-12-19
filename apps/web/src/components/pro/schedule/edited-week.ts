import {
	ISO_WEEKDAYS,
	type OpeningRange,
	type OpeningWeek,
	type RangeKind,
} from "@apercura/core/schedule";
import type { IsoWeekday } from "@apercura/core/time";
import { parseTime, Time } from "@internationalized/date";

/*
 * The week as the editor holds it: time fields that may be empty, and a key per range. A time
 * field has no 24:00, so a range that ends with the day closes at 00:00 here.
 */

export interface EditedRange {
	key: string;
	opens: Time | null;
	closes: Time | null;
	kind: RangeKind;
}
export type EditedWeek = Record<IsoWeekday, EditedRange[]>;

const DAY_END = "24:00";

export const newKey = () => crypto.randomUUID();

const isMidnight = (time: Time) => time.hour === 0 && time.minute === 0;

const textOf = (time: Time | null) => time?.toString().slice(0, 5) ?? "";
const closingTextOf = (time: Time | null) => (time && isMidnight(time) ? DAY_END : textOf(time));

/** The range to save: the default kind left out. */
export const rangeOf = ({ opens, closes, kind }: EditedRange): OpeningRange => ({
	start: textOf(opens),
	end: closingTextOf(closes),
	...(kind === "appointment" ? {} : { kind }),
});

/**
 * Stored ranges as the editor holds them, keyed from `prefix`: rendered on the server too, the
 * first keys must be the same on both sides.
 */
export const editedRanges = (ranges: readonly OpeningRange[], prefix: string): EditedRange[] =>
	ranges.map(({ start, end, kind }, index) => ({
		key: `${prefix}-${index}`,
		opens: parseTime(start),
		closes: end === DAY_END ? new Time(0, 0) : parseTime(end),
		kind: kind ?? "appointment",
	}));

export function editedWeek(week: OpeningWeek): EditedWeek {
	const days = ISO_WEEKDAYS.map((weekday) => [
		weekday,
		editedRanges(week[weekday] ?? [], String(weekday)),
	]);
	return Object.fromEntries(days) as EditedWeek;
}

/** The week to save; a time left empty is `""`, which the schema refuses. */
export function weekOf(edited: EditedWeek): OpeningWeek {
	return Object.fromEntries(
		ISO_WEEKDAYS.map((weekday) => [weekday, edited[weekday].map(rangeOf)]),
	) as OpeningWeek;
}

/** A range to add to a day: the afternoon after a morning, else a morning; of the last one's kind. */
export function suggestedRange(existing: readonly EditedRange[]): EditedRange {
	const previous = existing.at(-1);
	const last = previous?.closes;
	const kind = previous?.kind ?? "appointment";
	if (!last) return { key: newKey(), opens: new Time(9, 0), closes: new Time(12, 0), kind };
	const opens = last.hour >= 13 || isMidnight(last) ? null : new Time(14, 0);
	return { key: newKey(), opens, closes: opens ? new Time(18, 0) : null, kind };
}

export interface RangeFault {
	key: string;
	edge: "opens" | "closes";
	reason: "missing" | "order" | "overlap";
}

/** The first field to correct on a day, so that the message sits on it. */
export function dayFault(ranges: readonly EditedRange[]): RangeFault | null {
	for (const range of ranges) {
		const { start, end } = rangeOf(range);
		if (!start) return { key: range.key, edge: "opens", reason: "missing" };
		if (!end) return { key: range.key, edge: "closes", reason: "missing" };
		// Both are zero-padded: their text sorts as their times do.
		if (end <= start) return { key: range.key, edge: "closes", reason: "order" };
	}
	const sorted = ranges
		.map((range) => ({ key: range.key, ...rangeOf(range) }))
		.sort((a, b) => a.start.localeCompare(b.start));
	const overlapping = sorted.find((range, index) => range.start < (sorted[index - 1]?.end ?? ""));
	return overlapping ? { key: overlapping.key, edge: "opens", reason: "overlap" } : null;
}
