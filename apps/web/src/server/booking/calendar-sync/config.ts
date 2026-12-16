import type { RateLimitRule } from "~/server/rate-limit";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

const isOn = (value: string | undefined) => value === "true" || value === "1";

/**
 * Whether practitioners may link a calendar of their own (FEATURE_CALENDAR_SYNC, off by default).
 * Off, nothing is read nor written and the busy times already stored stop blocking.
 */
export function calendarSyncEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	return isOn(env.FEATURE_CALENDAR_SYNC);
}

/** Whether a server on a private network may be linked (CALENDAR_SYNC_ALLOW_PRIVATE_HOSTS). */
export function privateHostsAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
	return isOn(env.CALENDAR_SYNC_ALLOW_PRIVATE_HOSTS);
}

/** Limits of the external calendars, kept together so the tests and the docs read the same ones. */
export const SYNC_LIMITS = {
	/** One request, redirects and name resolution included. */
	requestTimeoutMs: 10_000,
	/** One whole reading: several requests for a CalDAV account. */
	readTimeoutMs: 30_000,
	maxBytes: 5 * 1024 * 1024,
	maxRedirects: 3,
	/** Calendars of one CalDAV account read at once. */
	maxCollections: 10,
	/** Steps of every recurrence of one file: far above a real calendar, reached in seconds. */
	maxRecurrenceSteps: 400_000,
	/** Busy ranges kept for one link, once merged. */
	maxRanges: 5_000,
	/** Days read beyond the booking horizon, so that an unchanged calendar is not read daily. */
	marginDays: 7,
	intervalMs: 15 * MINUTE_MS,
	/** Delay after each failure in a row; the last one repeats. */
	backoffMs: [15, 15, 30, 60, 120, 240].map((minutes) => minutes * MINUTE_MS),
	notifyAfterMs: 24 * HOUR_MS,
	/** A read or a write another worker may take over once lapsed. */
	leaseMs: 2 * MINUTE_MS,
	/** Time one `jobs:tick` gives to the external servers, however many links are due. */
	tickBudgetMs: 60_000,
	/** Links read at once by one tick. */
	concurrency: 4,
	linksPerUser: { max: 20, windowSeconds: 3600 } satisfies RateLimitRule,
	refreshesPerCalendar: { max: 5, windowSeconds: 600 } satisfies RateLimitRule,
} as const;
