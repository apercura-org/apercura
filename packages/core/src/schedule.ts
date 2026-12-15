/**
 * What an owner states about their presence: the opening hours of a place, and their absences.
 * Pure: the editor, the service, the public page and the scheduled job read the same rules.
 *
 * Neither is derived from the booking agenda, whose rules say when online booking offers slots.
 */
import { DAY_MINUTES, type IsoWeekday, parseLocalDate, parseLocalTime } from "./time";

export const SCHEDULE_LIMITS = {
	rangesPerDay: 4,
	note: 200,
	/** Days of one absence, both ends included. */
	absenceDays: 366,
	/** Absences one page may hold at a time, past ones included until they are purged. */
	absences: 60,
} as const;

/** How many days before its first day an absence is announced on the public page. */
export const ABSENCE_NOTICE_DAYS = 30;

export const ISO_WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const satisfies readonly IsoWeekday[];

/** Local wall-clock times, `HH:mm`; `24:00` ends a day. */
export interface OpeningRange {
	start: string;
	end: string;
}

/** The days without a range are closed. */
export type OpeningWeek = Partial<Record<IsoWeekday, OpeningRange[]>>;

export interface OpeningWeekProblem {
	weekday: IsoWeekday;
	reason: "time" | "order" | "overlap" | "too_many";
}

const minutesOf = (value: unknown): number | null => {
	try {
		return parseLocalTime(String(value));
	} catch {
		return null;
	}
};

/** Why a day's ranges are refused, or null. Two ranges may touch (`12:00` then `12:00`). */
function dayProblem(ranges: readonly OpeningRange[]): OpeningWeekProblem["reason"] | null {
	if (ranges.length > SCHEDULE_LIMITS.rangesPerDay) return "too_many";
	const parsed: { start: number; end: number }[] = [];
	for (const range of ranges) {
		const start = minutesOf(range?.start);
		const end = minutesOf(range?.end);
		if (start === null || end === null || start >= DAY_MINUTES) return "time";
		if (end <= start) return "order";
		parsed.push({ start, end });
	}
	parsed.sort((a, b) => a.start - b.start);
	return parsed.some((range, index) => range.start < (parsed[index - 1]?.end ?? 0))
		? "overlap"
		: null;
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
		const ranges = days[weekday];
		if (ranges === undefined || ranges === null) continue;
		const reason = Array.isArray(ranges) ? dayProblem(ranges) : "time";
		if (reason) {
			problems.push({ weekday, reason });
		} else if ((ranges as OpeningRange[]).length > 0) {
			week[weekday] = (ranges as OpeningRange[])
				.map(({ start, end }) => ({ start, end }))
				.sort((a, b) => a.start.localeCompare(b.start));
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
