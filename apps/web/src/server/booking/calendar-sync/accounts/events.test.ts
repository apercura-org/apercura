/**
 * What the two providers say of an event, what is remembered of it and what it blocks, then their
 * requests: incremental readings, writings that may be repeated.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FakeAnswer, fakeNetwork } from "~/test/calendar-accounts";
import { CalendarSyncError } from "../errors";
import { type AppointmentEvent, eventUid } from "../event";
import type { AccountApi } from "./api";
import { type AccountSecret, accountCalendar } from "./calendar";
import { googleApi, googleChange, googleEventId } from "./google";
import { configureProviderNetwork } from "./http";
import { microsoftApi, microsoftChange } from "./microsoft";
import { applyChanges, busyOf, type EventChange } from "./state";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Monday 5 January 2026, midnight UTC. */
const MONDAY = Date.UTC(2026, 0, 5);
const PARIS = "Europe/Paris";
const window = { fromMs: MONDAY, untilMs: MONDAY + 30 * DAY, timeZone: PARIS };
const APPOINTMENT = "0f8fad5b-d9cb-469f-a165-70867728950e";
const NONE: ReadonlySet<string> = new Set();

beforeEach(() => vi.stubEnv("APP_URL", "https://apercura.example"));
afterEach(() => {
	configureProviderNetwork(undefined);
	vi.unstubAllEnvs();
});

const iso = (ms: number) => new Date(ms).toISOString();
const present = <T>(value: T | null | undefined): T => {
	if (value === null || value === undefined) throw new Error("Nothing there");
	return value;
};
/** The busy times of events read for the first time. */
const busy = (changes: EventChange[], timeZone = PARIS) =>
	busyOf(
		{
			calendar: {
				...applyChanges(null, changes, window.fromMs),
				cursor: "",
				untilMs: window.untilMs,
			},
		},
		{ ...window, timeZone },
	);
const range = (startMs: number, endMs: number) => ({ startMs, endMs });

describe("a Google event", () => {
	const event = (extra: object = {}) => ({
		id: "synthetic",
		status: "confirmed",
		start: { dateTime: "2026-01-06T09:00:00+01:00" },
		end: { dateTime: "2026-01-06T10:00:00+01:00" },
		...extra,
	});
	const blocks = (extra: object, own = NONE) =>
		busy([present(googleChange(event(extra), own))]).ranges.length === 1;

	it("holds its time, whatever the offset it is given in", () => {
		expect(busy([present(googleChange(event(), NONE))])).toEqual({
			ranges: [range(MONDAY + DAY + 8 * HOUR, MONDAY + DAY + 9 * HOUR)],
			unread: 0,
		});
	});

	it("counts by its status, its transparency and the person's own answer", () => {
		const answer = (responseStatus: string, self = true) => ({
			attendees: [{ self, responseStatus }],
		});
		expect(blocks({ status: "tentative" })).toBe(true);
		expect(blocks({ status: "cancelled" })).toBe(false);
		expect(blocks({ transparency: "transparent" })).toBe(false);
		expect(blocks({ transparency: "opaque" })).toBe(true);
		expect(blocks(answer("declined"))).toBe(false);
		expect(blocks(answer("declined", false))).toBe(true);
		expect(blocks(answer("needsAction"))).toBe(true);
		expect(blocks(answer("tentative"))).toBe(true);
	});

	it("is left out when it stands for one of the practice's own appointments", () => {
		const own = new Set([eventUid(APPOINTMENT)]);
		expect(blocks({ iCalUID: eventUid(APPOINTMENT) }, own)).toBe(false);
		expect(blocks({ id: googleEventId(APPOINTMENT) }, own)).toBe(false);
		expect(blocks({ iCalUID: "other@example.test" }, own)).toBe(true);
	});

	it("is an occurrence of a series with times of its own", () => {
		expect(googleChange(event({ recurringEventId: "weekly" }), NONE)).toMatchObject({
			kind: "event",
			series: "weekly",
			busy: true,
		});
	});

	it("is counted as unread when its times cannot be understood, and ignored without a name", () => {
		expect(busy([present(googleChange(event({ start: {} }), NONE))])).toEqual({
			ranges: [],
			unread: 1,
		});
		expect(googleChange({}, NONE)).toBeNull();
		expect(googleChange("text", NONE)).toBeNull();
	});

	it("covers whole days of the practice's own zone", () => {
		const days = { start: { date: "2026-01-06" }, end: { date: "2026-01-08" } };
		const change = present(googleChange(event(days), NONE));
		// Paris is an hour ahead of UTC in January, New York five behind.
		expect(busy([change]).ranges).toEqual([range(MONDAY + DAY - HOUR, MONDAY + 3 * DAY - HOUR)]);
		expect(busy([change], "America/New_York").ranges).toEqual([
			range(MONDAY + DAY + 5 * HOUR, MONDAY + 3 * DAY + 5 * HOUR),
		]);
	});
});

describe("a Microsoft event", () => {
	const time = (dateTime: string, timeZone = "UTC") => ({ dateTime, timeZone });
	const event = (extra: object = {}) => ({
		id: "synthetic",
		type: "singleInstance",
		showAs: "busy",
		isAllDay: false,
		isCancelled: false,
		start: time("2026-01-06T08:00:00.0000000"),
		end: time("2026-01-06T09:00:00.0000000"),
		...extra,
	});
	const blocks = (extra: object, own = NONE) =>
		busy([present(microsoftChange(event(extra), own))]).ranges.length === 1;

	it("counts by what it shows and the person's own answer", () => {
		for (const showAs of ["busy", "tentative", "oof", "unknown"]) {
			expect(blocks({ showAs }), showAs).toBe(true);
		}
		for (const showAs of ["free", "workingElsewhere"]) {
			expect(blocks({ showAs }), showAs).toBe(false);
		}
		expect(blocks({ responseStatus: { response: "declined" } })).toBe(false);
		expect(blocks({ responseStatus: { response: "notResponded" } })).toBe(true);
		expect(blocks({ isCancelled: true })).toBe(false);
		expect(microsoftChange({ id: "gone", "@removed": { reason: "deleted" } }, NONE)).toEqual({
			kind: "removed",
			id: "gone",
		});
		expect(blocks({ iCalUId: eventUid(APPOINTMENT) }, new Set([eventUid(APPOINTMENT)]))).toBe(
			false,
		);
	});

	it("covers whole days of the practice's own zone", () => {
		const change = microsoftChange(
			event({
				isAllDay: true,
				start: time("2026-01-06T00:00:00.0000000"),
				end: time("2026-01-07T00:00:00.0000000"),
			}),
			NONE,
		);
		expect(busy([present(change)]).ranges).toEqual([
			range(MONDAY + DAY - HOUR, MONDAY + 2 * DAY - HOUR),
		]);
	});

	it("is not guessed at when its times come in another zone than the one asked for", () => {
		const change = microsoftChange(
			event({ start: time("2026-01-06T08:00:00", "Pacific Standard Time") }),
			NONE,
		);
		expect(busy([present(change)])).toEqual({ ranges: [], unread: 1 });
	});

	it("takes from its series what an occurrence leaves out, whichever comes first", () => {
		const occurrence = present(
			microsoftChange(
				{
					id: "monday",
					type: "occurrence",
					seriesMasterId: "weekly",
					start: time("2026-01-06T08:00:00"),
					end: time("2026-01-06T09:00:00"),
				},
				NONE,
			),
		);
		const master = (showAs: string) =>
			present(microsoftChange(event({ id: "weekly", type: "seriesMaster", showAs }), NONE));
		// The master itself is not one more event.
		expect(busy([master("busy")]).ranges).toEqual([]);
		expect(busy([occurrence, master("busy")]).ranges).toHaveLength(1);
		expect(busy([master("free"), occurrence]).ranges).toEqual([]);
		expect(busy([occurrence]).ranges).toHaveLength(1);
		// An exception says for itself.
		const exception = microsoftChange(
			event({ type: "exception", seriesMasterId: "weekly", showAs: "busy" }),
			NONE,
		);
		expect(busy([master("free"), present(exception)]).ranges).toHaveLength(1);
	});
});

describe("what is remembered between two readings", () => {
	const at = (id: string, hour: number, series: string | null = null): EventChange => ({
		kind: "event",
		id,
		series,
		times: { startMs: MONDAY + hour * HOUR, endMs: MONDAY + (hour + 1) * HOUR, allDay: false },
		busy: true,
	});

	it("follows what changed, and holds no identifier", () => {
		const first = applyChanges(null, [at("one", 9), at("two", 11)], MONDAY);
		expect(JSON.stringify(first)).not.toMatch(/one|two/);
		const next = applyChanges(first, [at("one", 14), { kind: "removed", id: "two" }], MONDAY);
		const { ranges } = busyOf({ c: { ...next, cursor: "", untilMs: window.untilMs } }, window);
		expect(ranges).toEqual([range(MONDAY + 14 * HOUR, MONDAY + 15 * HOUR)]);
		// Made free afterwards.
		const free = applyChanges(next, [{ ...at("one", 14), busy: false } as EventChange], MONDAY);
		expect(free.events).toEqual({});
	});

	it("drops a whole series with its master, and only that series", () => {
		const known = applyChanges(
			null,
			[at("a1", 9, "a"), at("a2", 10, "a"), at("b1", 11, "b")],
			MONDAY,
		);
		const left = applyChanges(known, [{ kind: "removed", id: "a" }], MONDAY);
		expect(Object.keys(left.events)).toHaveLength(1);
		expect(
			Object.keys(applyChanges(known, [{ kind: "removed", id: "a1" }], MONDAY).events),
		).toHaveLength(2);
	});

	it("forgets what is over, once it is over everywhere", () => {
		const known = applyChanges(null, [at("one", 9)], MONDAY);
		expect(Object.keys(applyChanges(known, [], MONDAY + DAY).events)).toHaveLength(1);
		expect(applyChanges(known, [], MONDAY + 3 * DAY).events).toEqual({});
	});

	it("merges the calendars of an account", () => {
		const of = (...changes: EventChange[]) => ({
			...applyChanges(null, changes, MONDAY),
			cursor: "",
			untilMs: window.untilMs,
		});
		expect(busyOf({ work: of(at("one", 9)), home: of(at("two", 10)) }, window).ranges).toEqual([
			range(MONDAY + 9 * HOUR, MONDAY + 11 * HOUR),
		]);
	});
});

const token = async () => "synthetic-token";
const appointment: AppointmentEvent = {
	appointmentId: APPOINTMENT,
	revision: 1,
	startsAt: new Date(MONDAY + 9 * HOUR),
	endsAt: new Date(MONDAY + 10 * HOUR),
	stampedAt: new Date(MONDAY),
	summary: "Appointment",
};
const reading = (cursor: string | null) => ({
	window,
	cursor,
	ownEvents: NONE,
	deadlineMs: Date.now() + 30_000,
});
/** The answers in turn. */
const inTurn = (...answers: FakeAnswer[]) => fakeNetwork(() => answers.shift() ?? { status: 500 });
const codeOf = (promise: Promise<unknown>) =>
	promise.then(
		() => "OK",
		(error: unknown) => (error instanceof CalendarSyncError ? error.code : String(error)),
	);

describe("reading Google", () => {
	const item = (id: string) => ({
		id,
		start: { dateTime: iso(MONDAY + 9 * HOUR) },
		end: { dateTime: iso(MONDAY + 10 * HOUR) },
	});

	it("reads the window once, page by page, then only what changed", async () => {
		const { requests } = inTurn(
			{ body: { items: [item("a")], nextPageToken: "page-2" } },
			{ body: { items: [item("b")], nextSyncToken: "sync-1" } },
			{ body: { items: [], nextSyncToken: "sync-2" } },
		);
		const api = googleApi(token);
		const first = present(await api.changes("me@example.test", reading(null)));
		expect(first.cursor).toBe("sync-1");
		expect(first.changes).toHaveLength(2);
		const [start, page] = requests.map(({ url }) => url);
		expect(start?.pathname).toBe("/calendar/v3/calendars/me%40example.test/events");
		expect(start?.searchParams.get("timeMin")).toBe(iso(window.fromMs));
		expect(start?.searchParams.get("singleEvents")).toBe("true");
		// Titles are not even asked for.
		expect(start?.searchParams.get("fields")).not.toMatch(/summary|description|location|email/);
		expect(page?.searchParams.get("pageToken")).toBe("page-2");

		expect(await api.changes("me@example.test", reading("sync-1"))).toEqual({
			changes: [],
			cursor: "sync-2",
		});
		const next = requests[2]?.url.searchParams;
		expect(next?.get("syncToken")).toBe("sync-1");
		// Refused together with a sync token (events.list).
		expect(next?.has("timeMin")).toBe(false);
		expect(next?.has("timeMax")).toBe(false);
	});

	it("says when its token is too old, and when a calendar is gone", async () => {
		inTurn({ status: 410 });
		expect(await googleApi(token).changes("c", reading("old"))).toBeNull();
		inTurn({ status: 410 });
		expect(await codeOf(googleApi(token).changes("c", reading(null)))).toBe("SYNC_NOT_A_CALENDAR");
		inTurn({ status: 404 });
		expect(await codeOf(googleApi(token).changes("c", reading("s")))).toBe("SYNC_NOT_A_CALENDAR");
		inTurn({ status: 403 });
		expect(await codeOf(googleApi(token).changes("c", reading("s")))).toBe("SYNC_AUTH_FAILED");
	});
});

describe("reading Microsoft", () => {
	const DELTA = "https://graph.microsoft.com/v1.0/me/calendars/c/calendarView/delta";

	it("follows the addresses it is given, in UTC", async () => {
		const { requests } = inTurn(
			{ body: { value: [], "@odata.nextLink": `${DELTA}?$skiptoken=2` } },
			{ body: { value: [], "@odata.deltaLink": `${DELTA}?$deltatoken=1` } },
			{ body: { value: [], "@odata.deltaLink": `${DELTA}?$deltatoken=2` } },
		);
		const api = microsoftApi(token);
		const first = present(await api.changes("c", reading(null)));
		expect(first.cursor).toBe(`${DELTA}?$deltatoken=1`);
		expect(requests[0]?.url.searchParams.get("startDateTime")).toBe(iso(window.fromMs));
		expect(requests[1]?.url.href).toBe(`${DELTA}?$skiptoken=2`);
		for (const { headers } of requests) {
			expect(headers.get("prefer")).toContain('outlook.timezone="UTC"');
		}
		expect((await api.changes("c", reading(first.cursor)))?.cursor).toBe(`${DELTA}?$deltatoken=2`);
		expect(requests[2]?.url.href).toBe(first.cursor);
	});

	it("starts again when its token is too old, by status or by code", async () => {
		const cursor = `${DELTA}?$deltatoken=1`;
		for (const answer of [
			{ status: 410 },
			{ status: 400, body: { error: { code: "syncStateNotFound" } } },
			{ status: 404, body: { error: { code: "SyncStateInvalid" } } },
			{ status: 400, body: { error: { code: "resyncRequired" } } },
		]) {
			inTurn(answer);
			expect(await microsoftApi(token).changes("c", reading(cursor))).toBeNull();
		}
		inTurn({ status: 404, body: { error: { code: "ErrorItemNotFound" } } });
		expect(await codeOf(microsoftApi(token).changes("c", reading(cursor)))).toBe(
			"SYNC_NOT_A_CALENDAR",
		);
	});

	it("never takes the token to another server", async () => {
		const elsewhere = "https://graph.example.test/delta";
		const { requests } = inTurn({ body: { value: [], "@odata.nextLink": elsewhere } });
		expect(await codeOf(microsoftApi(token).changes("c", reading(null)))).toBe(
			"SYNC_ADDRESS_REFUSED",
		);
		expect(await codeOf(microsoftApi(token).changes("c", reading(elsewhere)))).toBe(
			"SYNC_ADDRESS_REFUSED",
		);
		expect(requests).toHaveLength(1);
	});
});

describe("a reading of several calendars", () => {
	const secret: AccountSecret = {
		provider: "google",
		refreshToken: "r",
		accessToken: "a",
		accessExpiresAt: 0,
		canWrite: false,
		read: ["work"],
		write: null,
	};
	const request = (knownState: string | null, horizonMs = MONDAY + 20 * DAY) => ({
		window,
		knownTag: null,
		horizonMs,
		knownState,
		ownEvents: async () => NONE,
		deadlineMs: Date.now() + 30_000,
	});
	const item = {
		id: "a",
		start: { dateTime: iso(MONDAY + 9 * HOUR) },
		end: { dateTime: iso(MONDAY + 10 * HOUR) },
	};

	it("changes nothing when nothing changed, and starts again when it has to", async () => {
		const calendar = accountCalendar(secret, token);
		const ranges = [range(MONDAY + 9 * HOUR, MONDAY + 10 * HOUR)];
		inTurn({ body: { items: [item], nextSyncToken: "1" } });
		const first = present(await calendar.read(request(null)));
		expect(first.busy?.ranges).toEqual(ranges);
		const state = present(first.state);

		inTurn({ body: { items: [], nextSyncToken: "2" } });
		const second = present(await calendar.read(request(state)));
		expect(second.busy).toBeNull();
		expect(second.state).toContain('"cursor":"2"');

		// The token is too old: everything is read again in the same run.
		const expired = inTurn({ status: 410 }, { body: { items: [item], nextSyncToken: "3" } });
		expect(present(await calendar.read(request(state))).busy?.ranges).toEqual(ranges);
		expect(expired.requests.map(({ url }) => url.searchParams.get("syncToken"))).toEqual([
			"1",
			null,
		]);

		// What was read no longer reaches the last day patients can book.
		const beyond = inTurn({ body: { items: [item], nextSyncToken: "4" } });
		await calendar.read(request(state, window.untilMs + DAY));
		expect(beyond.requests[0]?.url.searchParams.has("syncToken")).toBe(false);

		// One calendar fewer: its times no longer count.
		const none = accountCalendar({ ...secret, read: [] }, token);
		expect(present(await none.read(request(state))).busy).toEqual({ ranges: [], unread: 0 });
	});

	it("has nothing to write to until there is a calendar for it", () => {
		expect(accountCalendar(secret, token)).toMatchObject({ put: null, remove: null });
		const { put, remove } = accountCalendar({ ...secret, write: "made" }, token);
		expect(put).not.toBeNull();
		expect(remove).not.toBeNull();
	});
});

describe("writing to Google", () => {
	const path = `/calendar/v3/calendars/made/events/${APPOINTMENT.replaceAll("-", "")}`;

	it("replaces the event under a name of its own, or creates it there", async () => {
		const { requests } = inTurn({ status: 404 }, { body: { id: "x" } });
		await googleApi(token).put("made", appointment);
		expect(requests.map(({ method, url }) => [method, url.pathname])).toEqual([
			["PUT", path],
			["POST", "/calendar/v3/calendars/made/events"],
		]);
		expect(requests[1]?.json).toEqual({
			id: googleEventId(APPOINTMENT),
			status: "confirmed",
			summary: "Appointment",
			start: { dateTime: iso(MONDAY + 9 * HOUR), timeZone: "UTC" },
			end: { dateTime: iso(MONDAY + 10 * HOUR), timeZone: "UTC" },
			visibility: "private",
			transparency: "opaque",
			reminders: { useDefault: false },
		});
		expect(googleEventId(APPOINTMENT)).toMatch(/^[a-v0-9]{5,1024}$/);
	});

	it("is one event however many times it is asked", async () => {
		// The answer of an earlier creation was lost.
		const { requests } = inTurn({ status: 404 }, { status: 409 }, { body: { id: "x" } });
		await googleApi(token).put("made", appointment);
		expect(requests.map(({ method }) => method)).toEqual(["PUT", "POST", "PUT"]);
	});

	it("deletes one already gone without a word", async () => {
		for (const status of [204, 404, 410]) {
			inTurn({ status });
			expect(await codeOf(googleApi(token).remove("made", APPOINTMENT))).toBe("OK");
		}
		inTurn({ status: 403 });
		expect(await codeOf(googleApi(token).remove("made", APPOINTMENT))).toBe("SYNC_AUTH_FAILED");
	});
});

describe("writing to Microsoft", () => {
	it("creates the event with the appointment it stands for", async () => {
		const { requests } = inTurn({ body: { value: [] } }, { status: 201, body: { id: "x" } });
		await microsoftApi(token).put("made", appointment);
		expect(requests[0]?.url.searchParams.get("$filter")).toContain(`ep/value eq '${APPOINTMENT}'`);
		expect(requests[1]).toMatchObject({ method: "POST" });
		expect(requests[1]?.json).toMatchObject({
			subject: "Appointment",
			start: { dateTime: "2026-01-05T09:00:00", timeZone: "UTC" },
			end: { dateTime: "2026-01-05T10:00:00", timeZone: "UTC" },
			showAs: "busy",
			sensitivity: "private",
			singleValueExtendedProperties: [{ value: APPOINTMENT }],
		});
		expect(requests[1]?.json?.transactionId).toEqual(expect.any(String));
	});

	it("updates the one that is there, and removes a copy", async () => {
		const { requests } = inTurn(
			{ body: { value: [{ id: "kept" }, { id: "copy" }] } },
			{ status: 204 },
			{ body: { id: "kept" } },
		);
		await microsoftApi(token).put("made", appointment);
		expect(requests.slice(1).map(({ method, url }) => [method, url.pathname])).toEqual([
			["DELETE", "/v1.0/me/events/copy"],
			["PATCH", "/v1.0/me/events/kept"],
		]);
		expect(requests[2]?.json).not.toHaveProperty("transactionId");
	});

	it("creates it again when it goes away in between", async () => {
		const { requests } = inTurn(
			{ body: { value: [{ id: "kept" }] } },
			{ status: 404 },
			{ status: 201, body: { id: "new" } },
		);
		await microsoftApi(token).put("made", appointment);
		expect(requests.map(({ method }) => method)).toEqual(["GET", "PATCH", "POST"]);
	});

	it("deletes whatever stands for the appointment, or nothing", async () => {
		const none = inTurn({ body: { value: [] } });
		await microsoftApi(token).remove("made", APPOINTMENT);
		expect(none.requests).toHaveLength(1);
		const some = inTurn(
			{ body: { value: [{ id: "a" }, { id: "b" }] } },
			{ status: 204 },
			{ status: 404 },
		);
		await microsoftApi(token).remove("made", APPOINTMENT);
		expect(some.requests).toHaveLength(3);
	});
});

describe("the calendars of an account", () => {
	it.each([
		[
			"google",
			googleApi(token),
			{
				items: [
					{ id: "a", summary: "Mine", primary: true },
					{ id: "b", summary: "Shared", summaryOverride: "Team" },
					{},
				],
			},
		],
		[
			"microsoft",
			microsoftApi(token),
			{
				value: [{ id: "a", name: "Mine", isDefaultCalendar: true }, { id: "b", name: "Team" }, {}],
			},
		],
	] satisfies [string, AccountApi, unknown][])(
		"come with the main one marked (%s)",
		async (_name, api, body) => {
			inTurn({ body });
			expect(await api.calendars(Date.now() + 30_000)).toEqual([
				{ id: "a", name: "Mine", primary: true },
				{ id: "b", name: "Team", primary: false },
			]);
		},
	);

	it("make room for a name already taken in Outlook", async () => {
		const named = async (...names: string[]) => {
			const value = names.map((name) => ({ id: name, name }));
			const { requests } = inTurn({ body: { value } }, { status: 201, body: { id: "made" } });
			expect(await microsoftApi(token).createCalendar("Appointments")).toBe("made");
			return requests[1]?.json?.name;
		};
		expect(await named("Calendar")).toBe("Appointments");
		expect(await named("appointments", "Appointments 2")).toBe("Appointments 3");
	});

	it("say whether the one written to is still there", async () => {
		for (const [status, there] of [
			[200, true],
			[404, false],
			[403, false],
		] as const) {
			inTurn({ status });
			expect(await googleApi(token).calendarExists("made")).toBe(there);
		}
		inTurn({ status: 400 });
		expect(await microsoftApi(token).calendarExists("made")).toBe(false);
	});
});
