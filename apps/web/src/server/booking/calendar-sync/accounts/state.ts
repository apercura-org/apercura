/**
 * What an incremental reading must remember: both providers only say what changed since the last
 * time, so the events already known are kept, as times under a hashed identifier. No title ever
 * gets here. The whole is stored encrypted (`calendar_links.sync_state_enc`).
 */
import { createHash } from "node:crypto";
import { localToInstant } from "@apercura/core/time";
import { CalendarDate } from "@internationalized/date";
import { type BusyRange, type BusyTimes, mergeRanges, type ReadWindow } from "../busy-times";
import { SYNC_LIMITS } from "../config";
import { CalendarSyncError } from "../errors";
import { ACCOUNT_LIMITS } from "./config";

const DAY_MS = 86_400_000;

/** Times of an event. Whole days are given as UTC midnights: they follow the practice's zone. */
export interface EventTimes {
	startMs: number;
	endMs: number;
	allDay: boolean;
}

/** One event of a provider's answer, in the only terms that matter here. */
export type EventChange =
	/** Deleted, cancelled, or one of this application's own. */
	| { kind: "removed"; id: string }
	/** The master of a series, which holds what its occurrences leave out (Microsoft). */
	| { kind: "series"; id: string; busy: boolean; allDay: boolean }
	| {
			kind: "event";
			id: string;
			series: string | null;
			/** Null when they could not be understood. */
			times: EventTimes | null;
			/** Whether it holds its time; null when its series says so. */
			busy: boolean | null;
	  };

const BUSY = 1;
const BUSY_DAYS = 2;
const AS_SERIES = 3;
const UNREAD = 4;

/** Series (empty for none), start, end, and how it counts. Short on purpose: there are thousands. */
type StoredEvent = [series: string, startMs: number, endMs: number, how: number];

export interface CalendarState {
	/** Where to resume: Google's sync token, or the address Microsoft gave. */
	cursor: string;
	/** The reading covers the events up to this instant. */
	untilMs: number;
	events: Record<string, StoredEvent>;
	/** Series whose master was read: 0 when its occurrences do not count. */
	series: Record<string, number>;
}

/** By calendar, under the hash of its identifier. */
export type SyncState = Record<string, CalendarState>;

export const stateKey = (id: string) =>
	createHash("sha256").update(id).digest("base64url").slice(0, 16);

/** The events once the changes are applied, in the order they were given. */
export function applyChanges(
	known: Pick<CalendarState, "events" | "series"> | null,
	changes: readonly EventChange[],
	nowMs: number,
): Pick<CalendarState, "events" | "series"> {
	const events = new Map(Object.entries(known?.events ?? {}));
	const series = new Map(Object.entries(known?.series ?? {}));
	for (const change of changes) {
		const key = stateKey(change.id);
		if (change.kind === "series") {
			series.set(key, change.busy ? (change.allDay ? BUSY_DAYS : BUSY) : 0);
			continue;
		}
		if (change.kind === "removed") {
			series.delete(key);
			if (events.delete(key)) continue;
			// A whole series may be announced by its master alone.
			for (const [id, [master]] of events) if (master === key) events.delete(id);
			continue;
		}
		const master = change.series === null ? "" : stateKey(change.series);
		if (change.busy === false) events.delete(key);
		else if (change.times === null) events.set(key, [master, 0, 0, UNREAD]);
		else {
			const { startMs, endMs, allDay } = change.times;
			const how = change.busy === null ? AS_SERIES : allDay ? BUSY_DAYS : BUSY;
			events.set(key, [master, startMs, endMs, how]);
		}
	}
	// Over in every time zone.
	for (const [id, [, , endMs, how]] of events) {
		if (how !== UNREAD && endMs < nowMs - DAY_MS) events.delete(id);
	}
	if (events.size > ACCOUNT_LIMITS.maxEvents) throw new CalendarSyncError("SYNC_TOO_LARGE");
	return { events: Object.fromEntries(events), series: Object.fromEntries(series) };
}

const midnight = (ms: number, timeZone: string) => {
	const day = new Date(ms);
	return localToInstant(
		new CalendarDate(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()),
		0,
		timeZone,
	);
};

/** The busy times of every calendar of a link, over what was read of each. */
export function busyOf(state: SyncState, window: ReadWindow): BusyTimes {
	const ranges: BusyRange[] = [];
	let unread = 0;
	for (const calendar of Object.values(state)) {
		for (const [series, start, end, own] of Object.values(calendar.events)) {
			if (own === UNREAD) {
				unread += 1;
				continue;
			}
			// A master that was never seen: the time is held, as for any event without a status.
			const how = own === AS_SERIES ? (calendar.series[series] ?? BUSY) : own;
			if (how === 0) continue;
			// Not whole UTC days after all: taken as the instants they are.
			const days = how === BUSY_DAYS && start % DAY_MS === 0 && end % DAY_MS === 0;
			const startMs = days ? midnight(start, window.timeZone) : start;
			const endMs = days ? midnight(end, window.timeZone) : end;
			if (endMs > startMs && endMs > window.fromMs && startMs < calendar.untilMs) {
				ranges.push({ startMs, endMs });
			}
		}
	}
	const merged = mergeRanges(ranges);
	if (merged.length > SYNC_LIMITS.maxRanges) throw new CalendarSyncError("SYNC_TOO_LARGE");
	return { ranges: merged, unread };
}
