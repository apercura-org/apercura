/**
 * On-duty pharmacies ("pharmacies de garde", "διημερεύοντα φαρμακεία"): the periods a pharmacy is
 * open, on a rota its authority publishes, while the others are closed. Pure: no network, no
 * database. The import (`packages/etl/src/duty`) turns each rota into slots of
 * `directory.pharmacy_duty`; the web app reads them back.
 *
 * A slot is a period, `startsAt` included, `endsAt` excluded, in UTC milliseconds: a rota gives
 * local dates and wall-clock times, which {@link localDutySlot} turns into instants in the rota's
 * time zone (a daylight saving change inside a slot is handled by the time zone, not by adding
 * hours).
 */
import type { CalendarDate } from "@internationalized/date";
import { nameMatchKey } from "../normalize";
import { transliterateGreek } from "../slugify";
import {
	assertTimeZone,
	DAY_MINUTES,
	HOUR_MS,
	instantToLocalDate,
	isoWeekday,
	type LocalDate,
	localToInstant,
	parseLocalDate,
} from "../time";

/**
 * What a slot covers, as `directory.pharmacy_duty.kind` stores it (its CHECK constraint lists the
 * same words):
 * - `night`: after the ordinary closing time of a working day, into the evening or the night;
 * - `weekend`: a Saturday or a Sunday;
 * - `holiday`: a public holiday;
 * - `day`: during the day of a working day (a lunch break, a half day the others close).
 */
export const DUTY_KINDS = ["night", "weekend", "holiday", "day"] as const;

export type DutyKind = (typeof DUTY_KINDS)[number];

export function isDutyKind(value: string): value is DutyKind {
	return (DUTY_KINDS as readonly string[]).includes(value);
}

/** One period a pharmacy is on duty: `startsAt` included, `endsAt` excluded (UTC ms). */
export type DutySlot = {
	readonly startsAt: number;
	readonly endsAt: number;
	readonly kind: DutyKind;
};

/** No rota publishes a single duty longer than this: a longer one is a misread row. */
export const MAX_DUTY_HOURS = 48;

/**
 * The days an import keeps current: from yesterday (a night duty that started then may still
 * run) to two weeks ahead, in the rota's time zone. Each run replaces a source's slots that start
 * in this window, and only those.
 */
export const DUTY_WINDOW_DAYS = { before: 1, after: 14 } as const;

/** Slots that ended longer ago than this are deleted: nobody looks for last month's duty. */
export const DUTY_RETENTION_DAYS = 7;

export type DutyWindow = {
	/** The first local day of the window (`YYYY-MM-DD`). */
	readonly firstDay: LocalDate;
	/** The last local day of the window, included. */
	readonly lastDay: LocalDate;
	/** The start of `firstDay`, UTC ms (included). */
	readonly from: number;
	/** The start of the day after `lastDay`, UTC ms (excluded). */
	readonly to: number;
};

/**
 * The window of the local day of `asOf` in `timeZone`: `before` days earlier to `after` days
 * later, whole local days.
 */
export function dutyWindow(
	asOf: number,
	timeZone: string,
	days: { before: number; after: number } = DUTY_WINDOW_DAYS,
): DutyWindow {
	assertTimeZone(timeZone);
	const today = instantToLocalDate(asOf, timeZone);
	const first = today.subtract({ days: days.before });
	const last = today.add({ days: days.after });
	return {
		firstDay: first.toString(),
		lastDay: last.toString(),
		from: localToInstant(first, 0, timeZone),
		to: localToInstant(last.add({ days: 1 }), 0, timeZone),
	};
}

/** Whether a slot starts in the window (what a run replaces). */
export function startsInWindow(slot: Pick<DutySlot, "startsAt">, window: DutyWindow): boolean {
	return slot.startsAt >= window.from && slot.startsAt < window.to;
}

/** Slots that ended before this instant are purged ({@link DUTY_RETENTION_DAYS}). */
export function dutyRetentionCutoff(asOf: number): number {
	return asOf - DUTY_RETENTION_DAYS * 24 * HOUR_MS;
}

export type DutySlotProblem =
	| "invalid time"
	| "ends before it starts"
	| "too long"
	| "unknown kind";

/**
 * A slot as a source gives it, checked: finite instants, an end after the start, no longer than
 * {@link MAX_DUTY_HOURS}, a known kind. Returns the problem instead of a slot it cannot trust.
 */
export function normalizeDutySlot(input: {
	startsAt: number;
	endsAt: number;
	kind: string;
}): DutySlot | { problem: DutySlotProblem } {
	if (!Number.isFinite(input.startsAt) || !Number.isFinite(input.endsAt)) {
		return { problem: "invalid time" };
	}
	if (input.endsAt <= input.startsAt) return { problem: "ends before it starts" };
	if (input.endsAt - input.startsAt > MAX_DUTY_HOURS * HOUR_MS) return { problem: "too long" };
	if (!isDutyKind(input.kind)) return { problem: "unknown kind" };
	return { startsAt: input.startsAt, endsAt: input.endsAt, kind: input.kind };
}

/**
 * A slot from a local date and the minutes after its midnight at which it starts and ends, in
 * `timeZone`. `end` may pass midnight (`end > 1440`: the next day), never `2 × 1440`.
 */
export function localDutySlot(
	date: LocalDate | CalendarDate,
	start: number,
	end: number,
	kind: DutyKind,
	timeZone: string,
): DutySlot {
	if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= DAY_MINUTES) {
		throw new RangeError(`Invalid start of duty: ${start}`);
	}
	if (end <= start || end > 2 * DAY_MINUTES) throw new RangeError(`Invalid end of duty: ${end}`);
	assertTimeZone(timeZone);
	const day = typeof date === "string" ? parseLocalDate(date) : date;
	return {
		startsAt: localToInstant(day, start, timeZone),
		endsAt: localToInstant(day, end, timeZone),
		kind,
	};
}

/** A working day's slot ending after this (minutes after its midnight) is an evening's. */
const EVENING = 20 * 60;

/**
 * The kind of a slot a rota gives with its own hours, from its local date and the minutes after
 * that date's midnight at which it ends: `weekend` on a Saturday or a Sunday; on a
 * working day `night` when it runs into the evening or past midnight, else `day`. A rota that
 * does not mark its public holidays gives none (`holiday` is never guessed).
 */
export function dutyKindOf(date: LocalDate | CalendarDate, end: number): DutyKind {
	const day = typeof date === "string" ? parseLocalDate(date) : date;
	if (isoWeekday(day) >= 6) return "weekend";
	return end > EVENING ? "night" : "day";
}

/** Whether the slot covers the instant `at` (UTC ms). */
export function isOnDuty(slot: Pick<DutySlot, "startsAt" | "endsAt">, at: number): boolean {
	return slot.startsAt <= at && at < slot.endsAt;
}

/** The slots that cover `at`, the one ending last first. */
export function onDutyAt<T extends Pick<DutySlot, "startsAt" | "endsAt">>(
	slots: readonly T[],
	at: number,
): T[] {
	return slots.filter((slot) => isOnDuty(slot, at)).sort((a, b) => b.endsAt - a.endsAt);
}

/**
 * The slots not over at `at` (those on now, then those to come), by start, at most `limit`.
 */
export function upcomingDuty<T extends Pick<DutySlot, "startsAt" | "endsAt">>(
	slots: readonly T[],
	at: number,
	limit = Number.POSITIVE_INFINITY,
): T[] {
	return slots
		.filter((slot) => slot.endsAt > at)
		.sort((a, b) => a.startsAt - b.startsAt || a.endsAt - b.endsAt)
		.slice(0, limit);
}

/**
 * The key two addresses of a pharmacy are compared by: Greek letters written in Latin ones as
 * ELOT 743 does, then the people-matching key of `normalize.ts` (uppercase ASCII letters, digits
 * and single spaces). `Οδός  Παραδείγματος 12` and `ΟΔΟΣ ΠΑΡΑΔΕΙΓΜΑΤΟΣ 12` meet; a different
 * number does not.
 */
export function dutyAddressKey(street: string): string {
	return nameMatchKey(transliterateGreek(street));
}
