import type { AccountSecret } from "./accounts/calendar";
import { type BusyTimes, busyTimes, type ReadWindow } from "./busy-times";
import { caldavCalendar } from "./caldav";
import { SYNC_LIMITS } from "./config";
import { CalendarSyncError } from "./errors";
import type { AppointmentEvent } from "./event";
import { safeRequest } from "./safe-request";

/** What a link keeps encrypted: everything needed to reach the external calendar. */
export type CalendarSecret =
	| { provider: "ics"; url: string }
	| {
			provider: "caldav";
			server: string;
			username: string;
			password: string;
			/** Addresses of the calendars read; none until the practitioner chooses them. */
			read: string[];
			/** Address of the calendar the appointments are written to. */
			write: string | null;
	  }
	| AccountSecret;

export interface ReadRequest {
	window: ReadWindow;
	/** Tag of the last read, when it may still be trusted. */
	knownTag: string | null;
	/** Instant up to which the practice takes bookings: what is known must reach at least there. */
	horizonMs: number;
	/** What the last incremental reading asked to remember ({@link ReadResult.state}). */
	knownState: string | null;
	/** UIDs of the events that are the practice's own appointments, asked once the events are read. */
	ownEvents: () => Promise<ReadonlySet<string>>;
	deadlineMs: number;
}

/** `null`: nothing changed since `knownTag`. */
export type ReadResult = {
	tag: string | null;
	/** Null when the busy times already known still hold. */
	busy: BusyTimes | null;
	/** For the next reading, when this one is incremental. */
	state?: string;
	/** End of what is known, when it is not the end of the window. */
	untilMs?: number;
} | null;

/**
 * One external calendar, whatever protocol is behind it: an iCalendar file, CalDAV, or a Google or
 * Microsoft account (`accounts/calendar.ts`). Everything else only knows this interface.
 */
export interface ExternalCalendar {
	read: (request: ReadRequest) => Promise<ReadResult>;
	/** Creates or replaces the event of an appointment; null when nothing may be written. */
	put: ((event: AppointmentEvent) => Promise<void>) | null;
	/** Deletes it; one already gone is a success. */
	remove: ((appointmentId: string) => Promise<void>) | null;
}

/** A calendar reached with what the practitioner typed: no token to look after. */
export function externalCalendar(secret: Exclude<CalendarSecret, AccountSecret>): ExternalCalendar {
	return secret.provider === "ics" ? icsCalendar(secret.url) : caldavCalendar(secret);
}

/** Longest tag worth keeping: past it, the calendar is simply read each time. */
const MAX_TAG_LENGTH = 500;

/** A private iCalendar address: one file, read-only. */
function icsCalendar(url: string): ExternalCalendar {
	return {
		read: async ({ window, knownTag, ownEvents, deadlineMs }) => {
			const response = await safeRequest({
				url,
				headers: {
					accept: "text/calendar",
					...(knownTag ? { "if-none-match": knownTag } : {}),
				},
				deadlineMs,
			});
			if (response.status === 304 && knownTag) return null;
			if (response.status === 401 || response.status === 403) {
				throw new CalendarSyncError("SYNC_AUTH_FAILED");
			}
			if (response.status === 404 || response.status === 410) {
				throw new CalendarSyncError("SYNC_NOT_A_CALENDAR");
			}
			if (response.status !== 200) throw new CalendarSyncError("SYNC_UNREACHABLE");
			const tag = response.header("etag");
			return {
				tag: tag && tag.length <= MAX_TAG_LENGTH ? tag : null,
				busy: busyTimes([response.body], window, await ownEvents()),
			};
		},
		put: null,
		remove: null,
	};
}

/** Instant after which a whole reading is given up. */
export const readDeadline = () => Date.now() + SYNC_LIMITS.readTimeoutMs;
