/**
 * Google Calendar API v3 (https://developers.google.com/workspace/calendar/api/v3/reference).
 *
 * The access allows free/busy only, and `fields` leaves everything but the times out of the
 * answers: no title, place, guest nor note is ever received.
 */
import { type AppointmentEvent, eventUid } from "../event";
import type { AccountApi, AccountCalendar } from "./api";
import { field, listField, type ProviderAnswer, refusal, textField } from "./http";
import type { EventChange, EventTimes } from "./state";
import { type AccessToken, accountRequest } from "./tokens";

const API = "https://www.googleapis.com/calendar/v3";

const EVENT_FIELDS =
	"nextPageToken,nextSyncToken,items(id,iCalUID,status,transparency,recurringEventId,start,end,attendees(self,responseStatus))";

const calendarUrl = (calendarId: string) => `${API}/calendars/${encodeURIComponent(calendarId)}`;

/**
 * Identifier of an appointment's event, chosen by us so that a repeated request changes nothing:
 * lowercase letters a to v and digits (events.insert, `id`), which the hexadecimal digits of a UUID
 * are.
 */
export const googleEventId = (appointmentId: string) =>
	appointmentId.replaceAll("-", "").toLowerCase();

export function googleApi(token: AccessToken): AccountApi {
	return {
		calendars: async (deadlineMs) => {
			const calendars: AccountCalendar[] = [];
			let page: string | null = null;
			do {
				const query = new URLSearchParams({
					maxResults: "250",
					fields: "nextPageToken,items(id,summary,summaryOverride,primary)",
					...(page ? { pageToken: page } : {}),
				});
				const answer: ProviderAnswer = await accountRequest(
					token,
					`${API}/users/me/calendarList?${query}`,
					{
						deadlineMs,
					},
				);
				if (answer.status !== 200) throw refusal(answer);
				for (const item of listField(answer.body, "items")) {
					const id = textField(item, "id");
					if (!id) continue;
					const name = textField(item, "summaryOverride") ?? textField(item, "summary") ?? id;
					calendars.push({
						id,
						name: name.slice(0, 200),
						primary: field(item, "primary") === true,
					});
				}
				page = textField(answer.body, "nextPageToken");
			} while (page && calendars.length < 500);
			return calendars;
		},

		/**
		 * https://developers.google.com/workspace/calendar/api/guides/sync: the first reading may be
		 * bounded in time, the next ones only carry the token, and a 410 means starting again.
		 * `singleEvents` leaves the recurrences to Google: each occurrence comes with its own times.
		 */
		changes: async (calendarId, { window, cursor, ownEvents, deadlineMs }) => {
			const changes: EventChange[] = [];
			let page: string | null = null;
			for (;;) {
				const query = new URLSearchParams({
					singleEvents: "true",
					maxResults: "2500",
					// "If there are more […], only the participant is returned": one's own answer is enough.
					maxAttendees: "1",
					fields: EVENT_FIELDS,
					...(cursor
						? { syncToken: cursor }
						: {
								timeMin: new Date(window.fromMs).toISOString(),
								timeMax: new Date(window.untilMs).toISOString(),
							}),
					...(page ? { pageToken: page } : {}),
				});
				const answer: ProviderAnswer = await accountRequest(
					token,
					`${calendarUrl(calendarId)}/events?${query}`,
					{
						deadlineMs,
					},
				);
				if (answer.status === 410 && cursor) return null;
				if (answer.status !== 200) throw refusal(answer);
				for (const item of listField(answer.body, "items")) {
					const change = googleChange(item, ownEvents);
					if (change) changes.push(change);
				}
				page = textField(answer.body, "nextPageToken");
				const next = textField(answer.body, "nextSyncToken");
				if (next) return { changes, cursor: next };
				if (!page) throw refusal();
			}
		},

		createCalendar: async (name) => {
			const answer = await accountRequest(token, `${API}/calendars`, {
				method: "POST",
				json: { summary: name },
				repeatable: false,
			});
			const id = textField(answer.body, "id");
			if (answer.status !== 200 || !id) throw refusal(answer);
			return id;
		},

		calendarExists: async (calendarId) => {
			const answer = await accountRequest(token, `${calendarUrl(calendarId)}?fields=id`);
			if (answer.status === 200) return true;
			// One made under another account, or whose access was taken back, is out of reach: gone.
			if ([403, 404, 410].includes(answer.status)) return false;
			throw refusal(answer);
		},

		put: async (calendarId, event) => {
			const events = `${calendarUrl(calendarId)}/events`;
			const id = googleEventId(event.appointmentId);
			const body = googleEvent(event);
			const update = () =>
				accountRequest(token, `${events}/${id}?fields=id`, { method: "PUT", json: body });
			let answer = await update();
			if (answer.status === 404) {
				answer = await accountRequest(token, `${events}?fields=id`, {
					method: "POST",
					json: { ...body, id },
				});
				// Created meanwhile, by a request whose answer was lost.
				if (answer.status === 409) answer = await update();
			}
			if (answer.status !== 200) throw refusal(answer);
		},

		remove: async (calendarId, appointmentId) => {
			const url = `${calendarUrl(calendarId)}/events/${googleEventId(appointmentId)}`;
			const answer = await accountRequest(token, url, { method: "DELETE" });
			if (![200, 204, 404, 410].includes(answer.status)) throw refusal(answer);
		},
	};
}

function googleEvent(event: AppointmentEvent) {
	return {
		// Also brings back an event the person deleted: the appointment still stands.
		status: "confirmed",
		summary: event.summary,
		start: { dateTime: event.startsAt.toISOString(), timeZone: "UTC" },
		end: { dateTime: event.endsAt.toISOString(), timeZone: "UTC" },
		visibility: "private",
		transparency: "opaque",
		reminders: { useDefault: false },
	};
}

/** One event of an answer; null for an entry without an identifier. */
export function googleChange(item: unknown, ownEvents: ReadonlySet<string>): EventChange | null {
	const id = textField(item, "id");
	if (!id) return null;
	if (field(item, "status") === "cancelled" || isOwn(id, textField(item, "iCalUID"), ownEvents)) {
		return { kind: "removed", id };
	}
	const declined = listField(item, "attendees").some(
		(attendee) =>
			field(attendee, "self") === true && field(attendee, "responseStatus") === "declined",
	);
	return {
		kind: "event",
		id,
		series: textField(item, "recurringEventId"),
		times: googleTimes(field(item, "start"), field(item, "end")),
		// A tentative event holds its time, as in an iCalendar file.
		busy: field(item, "transparency") !== "transparent" && !declined,
	};
}

/** Copied by hand, or written to a calendar of ours that another link reads. */
function isOwn(id: string, uid: string | null, ownEvents: ReadonlySet<string>): boolean {
	if (uid !== null && ownEvents.has(uid)) return true;
	const uuid = /^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/.exec(id);
	return uuid !== null && ownEvents.has(eventUid(uuid.slice(1).join("-")));
}

/** `dateTime` with its offset, or `date` for whole days, whose end is the day after the last. */
function googleTimes(start: unknown, end: unknown): EventTimes | null {
	const allDay = textField(start, "date") !== null;
	const name = allDay ? "date" : "dateTime";
	const startMs = Date.parse(textField(start, name) ?? "");
	const endMs = Date.parse(textField(end, name) ?? "");
	return Number.isNaN(startMs) || Number.isNaN(endMs) ? null : { startMs, endMs, allDay };
}
