/**
 * Microsoft Graph v1.0, calendars (https://learn.microsoft.com/en-us/graph/api/resources/calendar).
 *
 * The delta of a calendar view returns whole events: "You cannot use `$select` to get only a
 * subset of those properties" (https://learn.microsoft.com/en-us/graph/api/event-delta). Their
 * times and status are read here and the rest is dropped with the answer.
 */
import { randomUUID } from "node:crypto";
import { CalendarSyncError } from "../errors";
import type { AppointmentEvent } from "../event";
import { readDeadline } from "../provider";
import type { AccountApi, AccountCalendar } from "./api";
import { field, listField, type ProviderAnswer, refusal, textField } from "./http";
import type { EventChange, EventTimes } from "./state";
import { type AccessToken, accountRequest } from "./tokens";

const ORIGIN = "https://graph.microsoft.com";
const API = `${ORIGIN}/v1.0/me`;

const calendarUrl = (calendarId: string) => `${API}/calendars/${encodeURIComponent(calendarId)}`;

/**
 * Times in UTC, whatever the zone of the event or of the mailbox. Whole days are announced as
 * midnights of a zone (`isAllDay`); UTC ones follow the practice's zone, any other is an instant
 * (`busyOf`): right whichever of the two is sent.
 */
const PREFER = { prefer: 'odata.maxpagesize=200, outlook.timezone="UTC"' };

/**
 * Where an event carries the appointment it stands for: Graph chooses the identifiers itself, and
 * finds events by such a property
 * (https://learn.microsoft.com/en-us/graph/api/singlevaluelegacyextendedproperty-get).
 */
const APPOINTMENT = "String {5c0a4f0e-8d37-4f52-9b7e-3a1f6d2c7b90} Name ApercuraAppointment";

/** An address Graph gave us to go on with, on its own origin or nowhere: the token goes with it. */
function nextAddress(value: string | null): string | null {
	if (value === null) return null;
	if (new URL(value, ORIGIN).origin !== ORIGIN) throw new CalendarSyncError("SYNC_ADDRESS_REFUSED");
	return value;
}

/**
 * A delta token that can no longer be used: "410 Gone", or a 4xx "with error codes such as
 * `syncStateNotFound`" (https://learn.microsoft.com/en-us/graph/delta-query-overview).
 */
function isExpired({ status, body }: ProviderAnswer): boolean {
	if (status === 410) return true;
	const code = textField(field(body, "error"), "code") ?? "";
	return status >= 400 && status < 500 && /^(?:syncState|resync)/i.test(code);
}

export function microsoftApi(token: AccessToken): AccountApi {
	/**
	 * The events of an appointment: one, or more after a request that was wrongly repeated. The page
	 * above shows this filter on `/me/events`; the events of one calendar take the same parameters
	 * (https://learn.microsoft.com/en-us/graph/api/calendar-list-events), and only ours matter.
	 */
	const find = async (calendarId: string, appointmentId: string) => {
		const filter = `singleValueExtendedProperties/Any(ep: ep/id eq '${APPOINTMENT}' and ep/value eq '${appointmentId}')`;
		const answer = await accountRequest(
			token,
			`${calendarUrl(calendarId)}/events?$select=id&$filter=${encodeURIComponent(filter)}`,
		);
		if (answer.status !== 200) throw refusal(answer);
		return listField(answer.body, "value")
			.map((item) => textField(item, "id"))
			.filter((id) => id !== null);
	};
	const erase = async (id: string) => {
		const answer = await accountRequest(token, `${API}/events/${encodeURIComponent(id)}`, {
			method: "DELETE",
		});
		if (![200, 204, 404, 410].includes(answer.status)) throw refusal(answer);
	};

	const calendars = async (deadlineMs: number) => {
		const found: AccountCalendar[] = [];
		let url: string | null = `${API}/calendars?$select=id,name,isDefaultCalendar&$top=100`;
		while (url && found.length < 500) {
			const answer: ProviderAnswer = await accountRequest(token, url, { deadlineMs });
			if (answer.status !== 200) throw refusal(answer);
			for (const item of listField(answer.body, "value")) {
				const id = textField(item, "id");
				if (!id) continue;
				found.push({
					id,
					name: (textField(item, "name") ?? id).slice(0, 200),
					primary: field(item, "isDefaultCalendar") === true,
				});
			}
			url = nextAddress(textField(answer.body, "@odata.nextLink"));
		}
		return found;
	};

	return {
		calendars,

		/** https://learn.microsoft.com/en-us/graph/delta-query-events */
		changes: async (calendarId, { window, cursor, ownEvents, deadlineMs }) => {
			const changes: EventChange[] = [];
			const query = new URLSearchParams({
				startDateTime: new Date(window.fromMs).toISOString(),
				endDateTime: new Date(window.untilMs).toISOString(),
			});
			let url: string =
				nextAddress(cursor) ?? `${calendarUrl(calendarId)}/calendarView/delta?${query}`;
			for (;;) {
				const answer: ProviderAnswer = await accountRequest(token, url, {
					headers: PREFER,
					deadlineMs,
				});
				if (cursor && isExpired(answer)) return null;
				if (answer.status !== 200) throw refusal(answer);
				for (const item of listField(answer.body, "value")) {
					const change = microsoftChange(item, ownEvents);
					if (change) changes.push(change);
				}
				const done = nextAddress(textField(answer.body, "@odata.deltaLink"));
				if (done) return { changes, cursor: done };
				const next = nextAddress(textField(answer.body, "@odata.nextLink"));
				if (!next) throw refusal();
				url = next;
			}
		},

		createCalendar: async (name) => {
			// The documentation of this request does not say what becomes of a name already taken, and a
			// calendar the person has is not ours: a free one is chosen first.
			const taken = new Set(
				(await calendars(readDeadline())).map((item) => item.name.toLowerCase()),
			);
			let free = name;
			for (let copy = 2; taken.has(free.toLowerCase()); copy += 1) free = `${name} ${copy}`;
			const answer = await accountRequest(token, `${API}/calendars`, {
				method: "POST",
				json: { name: free },
				repeatable: false,
			});
			const id = textField(answer.body, "id");
			if (answer.status !== 201 || !id) throw refusal(answer);
			return id;
		},

		calendarExists: async (calendarId) => {
			const answer = await accountRequest(token, `${calendarUrl(calendarId)}?$select=id`);
			if (answer.status === 200) return true;
			// The identifier of another mailbox is not even read: a 400.
			if ([400, 403, 404, 410].includes(answer.status)) return false;
			throw refusal(answer);
		},

		put: async (calendarId, event) => {
			const body = microsoftEvent(event);
			const [kept, ...copies] = await find(calendarId, event.appointmentId);
			for (const copy of copies) await erase(copy);
			if (kept) {
				const answer = await accountRequest(token, `${API}/events/${encodeURIComponent(kept)}`, {
					method: "PATCH",
					json: body,
				});
				if (answer.status === 200) return;
				// Deleted in between: created again below.
				if (answer.status !== 404) throw refusal(answer);
			}
			const answer = await accountRequest(token, `${calendarUrl(calendarId)}/events`, {
				method: "POST",
				json: {
					...body,
					// "To avoid redundant POST operations in case of client retries" (event resource): one for
					// this request and its own retries; a later one first looks for the event.
					transactionId: randomUUID(),
					singleValueExtendedProperties: [{ id: APPOINTMENT, value: event.appointmentId }],
				},
			});
			if (answer.status !== 200 && answer.status !== 201) throw refusal(answer);
		},

		remove: async (calendarId, appointmentId) => {
			for (const id of await find(calendarId, appointmentId)) await erase(id);
		},
	};
}

function microsoftEvent(event: AppointmentEvent) {
	const utc = (date: Date) => ({ dateTime: date.toISOString().slice(0, 19), timeZone: "UTC" });
	return {
		subject: event.summary,
		start: utc(event.startsAt),
		end: utc(event.endsAt),
		showAs: "busy",
		sensitivity: "private",
		isReminderOn: false,
	};
}

/** Statuses that leave the time free; `tentative`, `oof` and `unknown` hold it. */
const FREE = new Set(["free", "workingElsewhere"]);

/** One event of a delta; null for an entry without an identifier. */
export function microsoftChange(item: unknown, ownEvents: ReadonlySet<string>): EventChange | null {
	const id = textField(item, "id");
	if (!id) return null;
	const own = ownEvents.has(textField(item, "iCalUId") ?? "");
	if (field(item, "@removed") !== undefined || field(item, "isCancelled") === true || own) {
		return { kind: "removed", id };
	}
	const showAs = textField(item, "showAs");
	const declined = textField(field(item, "responseStatus"), "response") === "declined";
	const busy = !FREE.has(showAs ?? "") && !declined;
	const allDay = field(item, "isAllDay") === true;
	if (field(item, "type") === "seriesMaster") return { kind: "series", id, busy, allDay };
	const series = textField(item, "seriesMasterId");
	return {
		kind: "event",
		id,
		series,
		times: microsoftTimes(field(item, "start"), field(item, "end"), allDay),
		// An occurrence may come with its times only: the rest is said by its master.
		busy: showAs === null && series !== null ? null : busy,
	};
}

function microsoftTimes(start: unknown, end: unknown, allDay: boolean): EventTimes | null {
	const startMs = utcTime(start);
	const endMs = utcTime(end);
	return startMs === null || endMs === null ? null : { startMs, endMs, allDay };
}

/** `{ dateTime: "2026-01-05T09:00:00.0000000", timeZone: "UTC" }`: UTC is what was asked for. */
function utcTime(value: unknown): number | null {
	const time = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.exec(textField(value, "dateTime") ?? "");
	if (!time || textField(value, "timeZone") !== "UTC") return null;
	const ms = Date.parse(`${time[0]}Z`);
	return Number.isNaN(ms) ? null : ms;
}
