/**
 * What an owner states about their presence: the opening hours of a place, and their absences.
 * Pure: the editor, the service, the public page and the scheduled job read the same rules.
 *
 * Neither is derived from the booking agenda, whose rules say when online booking offers slots.
 */
import { type PublicHolidayKey, publicHolidayOn } from "./holidays";
import {
	DAY_MINUTES,
	type IsoWeekday,
	isoWeekday,
	type LocalDate,
	parseLocalDate,
	parseLocalTime,
} from "./time";

export const SCHEDULE_LIMITS = {
	rangesPerDay: 4,
	note: 200,
	/** Days of one absence, both ends included. */
	absenceDays: 366,
	/** Absences one page may hold at a time, past ones included until they are purged. */
	absences: 60,
	/** Dated exceptions one page may hold at a time, every place together. */
	exceptions: 100,
	/** How far ahead an exception may be entered, in days from today. */
	exceptionDays: 366,
} as const;

/** How many days before its first day an absence is announced on the public page. */
export const ABSENCE_NOTICE_DAYS = 30;

export const ISO_WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const satisfies readonly IsoWeekday[];

/**
 * What a range is for: patients seen by appointment at the place (the default, never stored), seen
 * without one, visited at home, or by video.
 */
export const RANGE_KINDS = ["appointment", "walk_in", "home_visit", "video"] as const;
export type RangeKind = (typeof RANGE_KINDS)[number];

/**
 * Local wall-clock times, `HH:mm`; `24:00` ends a day. No `kind`: by appointment at the place, as
 * every range was before kinds existed (the place's `by_appointment_only` still says it of all).
 */
export interface OpeningRange {
	start: string;
	end: string;
	kind?: Exclude<RangeKind, "appointment">;
}

/** The days without a range are closed. */
export type OpeningWeek = Partial<Record<IsoWeekday, OpeningRange[]>>;

export type RangesProblem = "time" | "order" | "overlap" | "too_many" | "kind";

export interface OpeningWeekProblem {
	weekday: IsoWeekday;
	reason: RangesProblem;
}

const minutesOf = (value: unknown): number | null => {
	try {
		return parseLocalTime(String(value));
	} catch {
		return null;
	}
};

const isKind = (value: unknown): value is RangeKind =>
	(RANGE_KINDS as readonly unknown[]).includes(value);

/** Why a day's ranges are refused, or null. Two ranges may touch (`12:00` then `12:00`). */
function dayProblem(ranges: readonly OpeningRange[]): RangesProblem | null {
	if (ranges.length > SCHEDULE_LIMITS.rangesPerDay) return "too_many";
	const parsed: { start: number; end: number }[] = [];
	for (const range of ranges) {
		const start = minutesOf(range?.start);
		const end = minutesOf(range?.end);
		if (start === null || end === null || start >= DAY_MINUTES) return "time";
		if (end <= start) return "order";
		const kind = (range as { kind?: unknown }).kind;
		if (kind !== undefined && kind !== null && !isKind(kind)) return "kind";
		parsed.push({ start, end });
	}
	parsed.sort((a, b) => a.start - b.start);
	return parsed.some((range, index) => range.start < (parsed[index - 1]?.end ?? 0))
		? "overlap"
		: null;
}

/** One range as it is stored: the default kind left out. */
const storedRange = ({ start, end, kind }: { start: string; end: string; kind?: unknown }) =>
	isKind(kind) && kind !== "appointment" ? { start, end, kind } : { start, end };

/**
 * One day's ranges as they are stored, sorted, or why they are refused. Takes anything (a form's
 * value, a jsonb column), as {@link checkOpeningWeek}.
 */
export function checkDayRanges(
	value: unknown,
): { ranges: OpeningRange[]; problem: null } | { ranges: null; problem: RangesProblem } {
	if (!Array.isArray(value)) return { ranges: null, problem: "time" };
	const problem = dayProblem(value);
	if (problem) return { ranges: null, problem };
	return {
		ranges: (value as OpeningRange[])
			.map(storedRange)
			.sort((a, b) => a.start.localeCompare(b.start)),
		problem: null,
	};
}

/**
 * A week as it is stored: its days in order, their ranges sorted, the closed days left out. Takes
 * anything (a form's value, a jsonb column): what is not a valid day is left out and named in
 * `problems`, so a page never prints hours that make no sense.
 */
export function checkOpeningWeek(value: unknown): {
	week: OpeningWeek;
	problems: OpeningWeekProblem[];
} {
	const days = (typeof value === "object" && value !== null ? value : {}) as Record<
		string,
		unknown
	>;
	const week: OpeningWeek = {};
	const problems: OpeningWeekProblem[] = [];
	for (const weekday of ISO_WEEKDAYS) {
		const value = days[weekday];
		if (value === undefined || value === null) continue;
		const { ranges, problem } = checkDayRanges(value);
		if (problem) {
			problems.push({ weekday, reason: problem });
		} else if (ranges.length > 0) {
			week[weekday] = ranges;
		}
	}
	return { week, problems };
}

export const hasOpeningHours = (week: OpeningWeek): boolean => Object.keys(week).length > 0;

/** Civil dates `YYYY-MM-DD`, both included; `siteId` null for every place. */
export interface AbsencePeriod {
	siteId: number | null;
	startsOn: string;
	endsOn: string;
}

/** Why the dates of an absence are refused, or null. */
export function absencePeriodProblem(
	startsOn: string,
	endsOn: string,
): "date" | "order" | "too_long" | null {
	let start: ReturnType<typeof parseLocalDate>;
	let end: ReturnType<typeof parseLocalDate>;
	try {
		start = parseLocalDate(startsOn);
		end = parseLocalDate(endsOn);
	} catch {
		return "date";
	}
	const days = end.compare(start) + 1;
	if (days < 1) return "order";
	return days > SCHEDULE_LIMITS.absenceDays ? "too_long" : null;
}

/**
 * Two absences with the same scope (the same place, or every place) and a day in common. A leave
 * from every place may still overlap the works of one of them.
 */
export function absencesConflict(a: AbsencePeriod, b: AbsencePeriod): boolean {
	return a.siteId === b.siteId && a.startsOn <= b.endsOn && b.startsOn <= a.endsOn;
}

/**
 * What the public page shows of an absence on a civil day: nothing while `scheduled` (more than
 * {@link ABSENCE_NOTICE_DAYS} days ahead) or `ended`, its dates when `announced` or `running`.
 */
export const ABSENCE_PHASES = ["scheduled", "announced", "running", "ended"] as const;
export type AbsencePhase = (typeof ABSENCE_PHASES)[number];

export function absencePhase(
	absence: Pick<AbsencePeriod, "startsOn" | "endsOn">,
	today: string,
): AbsencePhase {
	if (absence.endsOn < today) return "ended";
	if (absence.startsOn <= today) return "running";
	const announcedUntil = parseLocalDate(today).add({ days: ABSENCE_NOTICE_DAYS }).toString();
	return absence.startsOn <= announcedUntil ? "announced" : "scheduled";
}

/** The last day of the absences that cover one place now, followed on without a free day. */
function closedUntil(
	absences: readonly (AbsencePeriod & { phase: AbsencePhase })[],
	siteId: number,
): string | null {
	const covering = absences
		.filter((absence) => absence.siteId === null || absence.siteId === siteId)
		.sort((a, b) => a.startsOn.localeCompare(b.startsOn));
	let until: string | null = null;
	for (const { startsOn, endsOn, phase } of covering) {
		if (until === null) {
			if (phase === "running") until = endsOn;
		} else if (endsOn > until && startsOn <= parseLocalDate(until).add({ days: 1 }).toString()) {
			until = endsOn;
		}
	}
	return until;
}

/**
 * The last day of an absence that covers every one of `siteIds` now, or null when the person is
 * at one of them. An absence that follows on without a free day prolongs it; with places back on
 * different days, the first of those days counts.
 */
export function awayUntil(
	absences: readonly (AbsencePeriod & { phase: AbsencePhase })[],
	siteIds: readonly number[],
): string | null {
	const ends = siteIds.map((siteId) => closedUntil(absences, siteId));
	const known = ends.filter((end) => end !== null).sort();
	return known.length === ends.length ? (known[0] ?? null) : null;
}

/**
 * Special hours at one place on one civil day: its ranges replace the week's, none closes the day.
 * The note (200 characters at most) says why.
 */
export interface HoursException {
	date: LocalDate;
	ranges: OpeningRange[];
	note: string | null;
}

/** Why the day of an exception is refused, or null: from today to a year ahead. */
export function exceptionDateProblem(
	date: string,
	today: LocalDate,
): "date" | "past" | "too_far" | null {
	try {
		parseLocalDate(date);
	} catch {
		return "date";
	}
	if (date < today) return "past";
	const last = parseLocalDate(today).add({ days: SCHEDULE_LIMITS.exceptionDays }).toString();
	return date > last ? "too_far" : null;
}

/** What a day looks like at a place, in the order that decides it (first wins). */
export const DAY_STATUSES = ["absent", "exception", "holiday", "open", "closed"] as const;
export type DayStatus = (typeof DAY_STATUSES)[number];

/** How many days the public pages print ahead, today included; the first week shows at once. */
export const DATED_VIEW_DAYS = 14;
export const DATED_VIEW_SHOWN = 7;

/** An absence as the dated view reads it; `L` is whatever names the locum. */
export interface ViewAbsence<L> {
	/** Null: every place. */
	siteId: number | null;
	startsOn: LocalDate;
	endsOn: LocalDate;
	note: string | null;
	/** Who receives the patients, and on which civil days (whole days only); null: nobody named. */
	locum: { who: L; dates: readonly LocalDate[] } | null;
}

export interface DayView<L> {
	date: LocalDate;
	weekday: IsoWeekday;
	status: DayStatus;
	/** The ranges the place is open: those of the week, or of an exception. */
	ranges: OpeningRange[];
	/** The public holiday that falls on the day, whether the place closes or not. */
	holiday: PublicHolidayKey | null;
	/** The exception's or the absence's note. */
	note: string | null;
	/** Who receives the patients that day in the practitioner's absence. */
	locum: L | null;
}

export interface WeekViewInput<L> {
	practitioner: { absences: readonly ViewAbsence<L>[] };
	place: {
		siteId: number;
		/** The market and region (a French department) whose public holidays apply. */
		country: string;
		regionCode: string | null;
		week: OpeningWeek;
		/** Closed on public holidays (the default), else open as any other day of the week. */
		closesOnHolidays: boolean;
		exceptions: readonly HoursException[];
	};
	/** The first civil day, today at the place: the caller reads it in the place's time zone. */
	from: LocalDate;
	days: number;
}

/**
 * The days ahead at a place, each with what decides it, first wins:
 *
 * 1. an absence of the practitioner (`absent`), unless someone replaces them that day: the place
 *    then keeps its hours, with the locum named;
 * 2. an exception for that day (`exception`): its ranges, or none when it closes the day;
 * 3. a public holiday, when the place closes on them (`holiday`);
 * 4. the week: `open` with its ranges, `closed` without.
 *
 * Civil days only, added as dates: a change of clocks changes nothing.
 */
export function weekView<L>({ practitioner, place, from, days }: WeekViewInput<L>): DayView<L>[] {
	const start = parseLocalDate(from);
	const absences = practitioner.absences.filter(
		(absence) => absence.siteId === null || absence.siteId === place.siteId,
	);
	return Array.from({ length: Math.max(0, days) }, (_, index) => {
		const day = start.add({ days: index });
		const date = day.toString();
		const weekday = isoWeekday(day);
		const holiday = publicHolidayOn(place.country, place.regionCode, date);
		const covering = absences.filter(
			(absence) => absence.startsOn <= date && date <= absence.endsOn,
		);
		const replaced = covering.find((absence) => absence.locum?.dates.includes(date));
		const base = { date, weekday, holiday };
		const [away] = covering;
		if (away && !replaced) {
			return { ...base, status: "absent", ranges: [], note: away.note, locum: null };
		}
		const exception = place.exceptions.find((item) => item.date === date);
		const decided: Omit<DayView<L>, "locum" | keyof typeof base> = exception
			? { status: "exception", ranges: exception.ranges, note: exception.note }
			: holiday && place.closesOnHolidays
				? { status: "holiday", ranges: [], note: null }
				: (place.week[weekday] ?? []).length > 0
					? { status: "open", ranges: place.week[weekday] ?? [], note: null }
					: { status: "closed", ranges: [], note: null };
		// A locum receives on the days the place is open, never on a closed one.
		const locum = replaced?.locum && decided.ranges.length > 0 ? replaced.locum.who : null;
		return { ...base, ...decided, locum };
	});
}

/** Whether a range of another kind than the default is among `ranges`: each is then labelled. */
export const showsRangeKinds = (ranges: readonly OpeningRange[]): boolean =>
	ranges.some((range) => range.kind !== undefined);
