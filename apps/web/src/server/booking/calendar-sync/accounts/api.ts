import type { ReadWindow } from "../busy-times";
import type { AppointmentEvent } from "../event";
import type { AccountProvider } from "./config";
import { googleApi } from "./google";
import { microsoftApi } from "./microsoft";
import type { EventChange } from "./state";
import type { AccessToken } from "./tokens";

export interface AccountCalendar {
	id: string;
	name: string;
	/** The one a new event goes to by default: read unless the practitioner chooses otherwise. */
	primary: boolean;
}

export interface ChangesRequest {
	window: Pick<ReadWindow, "fromMs" | "untilMs">;
	/** Where the last reading stopped; null reads everything in the window. */
	cursor: string | null;
	/** UIDs of the practice's own appointments. */
	ownEvents: ReadonlySet<string>;
	deadlineMs: number;
}

/** One provider's calendar API, as little of it as busy times and appointments need. */
export interface AccountApi {
	calendars: (deadlineMs: number) => Promise<AccountCalendar[]>;
	/** Null when the cursor is too old: everything has to be read again. */
	changes: (
		calendarId: string,
		request: ChangesRequest,
	) => Promise<{ changes: EventChange[]; cursor: string } | null>;
	/** Creates a calendar of this application's own and gives its identifier. */
	createCalendar: (name: string) => Promise<string>;
	calendarExists: (calendarId: string) => Promise<boolean>;
	/** Creates or replaces the event of an appointment, however many times it is asked. */
	put: (calendarId: string, event: AppointmentEvent) => Promise<void>;
	/** Deletes it; one already gone is a success. */
	remove: (calendarId: string, appointmentId: string) => Promise<void>;
}

export function accountApi(provider: AccountProvider, token: AccessToken): AccountApi {
	return provider === "google" ? googleApi(token) : microsoftApi(token);
}
