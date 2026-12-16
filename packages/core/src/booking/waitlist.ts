import {
	HOUR_MS,
	type IsoWeekday,
	instantToLocalDate,
	isoWeekday,
	localToInstant,
	MINUTE_MS,
} from "../time/local";
import { type OccupancyType, occupancy } from "./occupancy";

/** Most people told of one freed slot at a time. */
const WAITLIST_GROUP_SIZE = 3;
/** The next group is told after this long, if the slot is still free. */
export const WAITLIST_WAVE_MS = 30 * MINUTE_MS;
/** At most one alert per entry in this time. */
export const WAITLIST_ALERT_INTERVAL_MS = 6 * HOUR_MS;
/** An entry ends after this many alerts. */
export const WAITLIST_MAX_ALERTS = 5;

export type DayHalf = "morning" | "afternoon";

/** What suits a person on the waiting list, in the calendar's local time. */
export interface WaitlistCriteria {
	/** Latest local day still useful, `YYYY-MM-DD`, included. */
	lastDate: string;
	weekdays: readonly number[];
	dayHalves: readonly DayHalf[];
}

/** A bookable start, read once in the calendar's local time. */
export interface WaitlistStart {
	ms: number;
	/** Local day, `YYYY-MM-DD`. */
	day: string;
	weekday: IsoWeekday;
	half: DayHalf;
}

/** A start at noon or later is in the afternoon. */
export function waitlistStart(ms: number, timeZone: string): WaitlistStart {
	const day = instantToLocalDate(ms, timeZone);
	return {
		ms,
		day: day.toString(),
		weekday: isoWeekday(day),
		half: ms < localToInstant(day, 12 * 60, timeZone) ? "morning" : "afternoon",
	};
}

export function suitsWaitlist(criteria: WaitlistCriteria, start: WaitlistStart): boolean {
	return (
		start.day <= criteria.lastDate &&
		criteria.weekdays.includes(start.weekday) &&
		criteria.dayHalves.includes(start.half)
	);
}

/** The weekdays that occur from `fromDay` to `lastDate`, both included. */
export function weekdaysUntil(
	fromDay: ReturnType<typeof instantToLocalDate>,
	lastDate: string,
): Set<IsoWeekday> {
	const found = new Set<IsoWeekday>();
	for (let offset = 0; offset < 7; offset += 1) {
		const day = fromDay.add({ days: offset });
		if (day.toString() > lastDate) break;
		found.add(isoWeekday(day));
	}
	return found;
}

export interface WaitlistPerson extends WaitlistCriteria {
	id: string;
	typeId: string;
	/** First suitable start known to be free already, or null: only earlier ones are news. */
	knownFreeMs: number | null;
	lastAlertMs: number | null;
	/** Not to be told for now (an alert is on its way, a request waits for the practice). */
	onHold: boolean;
}

/** A start someone was told of. */
export interface WaitlistTold {
	/** Null once the person left the list. */
	entryId: string | null;
	typeId: string;
	startMs: number;
	/** When the email left, or was queued. */
	toldMs: number;
	/** It was taken since: free again, it is news again, but not within the same half hour. */
	gone: boolean;
}

export interface WaitlistOffer {
	type: OccupancyType;
	/** Bookable starts, ascending. */
	starts: readonly WaitlistStart[];
}

/**
 * The free start a person already knows about: unchanged while it is free, then the next suitable
 * one after it. Nothing known means every suitable start is news.
 */
export function nextKnownFree(
	person: WaitlistCriteria & Pick<WaitlistPerson, "knownFreeMs">,
	starts: readonly WaitlistStart[],
): number | null {
	const known = person.knownFreeMs;
	if (known === null) return null;
	return starts.find((start) => start.ms >= known && suitsWaitlist(person, start))?.ms ?? null;
}

/**
 * Who to tell of which start, for one calendar. `people` come in the order of their registration;
 * each gets the earliest start that suits them, is earlier than the one they know, and is not in a
 * half-day they were already told of: the link opens that day with every time left in it, so a
 * freed morning is one alert and not five.
 *
 * Two starts whose occupied ranges overlap are the same freed time: at most
 * {@link WAITLIST_GROUP_SIZE} people hear of it within {@link WAITLIST_WAVE_MS}, whatever their
 * reason for the visit.
 *
 * Pure: no clock read, no I/O.
 */
export function planWaitlistAlerts(input: {
	people: readonly WaitlistPerson[];
	offers: ReadonlyMap<string, WaitlistOffer>;
	told: readonly WaitlistTold[];
	nowMs: number;
}): { entryId: string; typeId: string; startMs: number }[] {
	const { offers, nowMs } = input;
	const rangeOf = (typeId: string, startMs: number) => {
		const offer = offers.get(typeId);
		return offer ? occupancy(offer.type, startMs) : null;
	};
	const told = input.told.flatMap((alert) => {
		const range = rangeOf(alert.typeId, alert.startMs);
		return range ? [{ ...alert, range }] : [];
	});
	const planned: { entryId: string; typeId: string; startMs: number }[] = [];
	for (const person of input.people) {
		const offer = offers.get(person.typeId);
		if (
			!offer ||
			person.onHold ||
			(person.lastAlertMs !== null && nowMs - person.lastAlertMs < WAITLIST_ALERT_INTERVAL_MS)
		) {
			continue;
		}
		const halfDay = (start: WaitlistStart) => `${start.day} ${start.half}`;
		const known = new Set(
			told
				.filter((alert) => alert.entryId === person.id && !alert.gone)
				.map((alert) => alert.startMs),
		);
		const toldHalfDays = new Set(offer.starts.filter((start) => known.has(start.ms)).map(halfDay));
		for (const start of offer.starts) {
			const startMs = start.ms;
			if (person.knownFreeMs !== null && startMs >= person.knownFreeMs) break;
			if (!suitsWaitlist(person, start) || toldHalfDays.has(halfDay(start))) continue;
			const range = occupancy(offer.type, startMs);
			const recent = told.filter(
				(alert) =>
					nowMs - alert.toldMs < WAITLIST_WAVE_MS &&
					alert.range.fromMs < range.untilMs &&
					range.fromMs < alert.range.untilMs,
			);
			if (recent.length >= WAITLIST_GROUP_SIZE) continue;
			planned.push({ entryId: person.id, typeId: person.typeId, startMs });
			told.push({
				entryId: person.id,
				typeId: person.typeId,
				startMs,
				toldMs: nowMs,
				gone: false,
				range,
			});
			break;
		}
	}
	return planned;
}
