import { describe, expect, it } from "vitest";
import { instantToLocalDate } from "../time/local";
import { makeType, PARIS, utc } from "./test-helpers";
import {
	nextKnownFree,
	planWaitlistAlerts,
	suitsWaitlist,
	WAITLIST_ALERT_INTERVAL_MS,
	WAITLIST_WAVE_MS,
	type WaitlistPerson,
	type WaitlistTold,
	waitlistStart,
	weekdaysUntil,
} from "./waitlist";

// Monday 5 January 2026, Paris is UTC+1.
const NOW = utc("2026-01-05T07:00:00Z");
const TUESDAY_9 = utc("2026-01-06T08:00:00Z");
const TUESDAY_1130 = utc("2026-01-06T10:30:00Z");
const TUESDAY_NOON = utc("2026-01-06T11:00:00Z");
const THURSDAY_9 = utc("2026-01-08T08:00:00Z");

const at = (ms: number) => waitlistStart(ms, PARIS);

function person(id: string, overrides: Partial<WaitlistPerson> = {}): WaitlistPerson {
	return {
		id,
		typeId: "t1",
		lastDate: "2026-02-01",
		weekdays: [1, 2, 3, 4, 5, 6, 7],
		dayHalves: ["morning", "afternoon"],
		knownFreeMs: null,
		lastAlertMs: null,
		onHold: false,
		...overrides,
	};
}

function plan(people: WaitlistPerson[], starts: number[], told: WaitlistTold[] = [], nowMs = NOW) {
	return planWaitlistAlerts({
		people,
		offers: new Map([
			["t1", { type: makeType(), starts: starts.map(at) }],
			["t2", { type: makeType({ id: "t2", durationMin: 60 }), starts: starts.map(at) }],
		]),
		told,
		nowMs,
	});
}

describe("suitsWaitlist", () => {
	it("reads the day, the weekday and the half of the day in the calendar's time", () => {
		expect(suitsWaitlist(person("a", { weekdays: [2] }), at(TUESDAY_9))).toBe(true);
		expect(suitsWaitlist(person("a", { weekdays: [1, 3] }), at(TUESDAY_9))).toBe(false);
		expect(suitsWaitlist(person("a", { dayHalves: ["morning"] }), at(TUESDAY_1130))).toBe(true);
		expect(suitsWaitlist(person("a", { dayHalves: ["morning"] }), at(TUESDAY_NOON))).toBe(false);
		expect(suitsWaitlist(person("a", { dayHalves: ["afternoon"] }), at(TUESDAY_NOON))).toBe(true);
	});

	it("includes the latest day", () => {
		expect(suitsWaitlist(person("a", { lastDate: "2026-01-06" }), at(TUESDAY_9))).toBe(true);
		expect(suitsWaitlist(person("a", { lastDate: "2026-01-05" }), at(TUESDAY_9))).toBe(false);
	});
});

describe("weekdaysUntil", () => {
	it("lists the weekdays before a near date, and all of them past a week", () => {
		const monday = instantToLocalDate(NOW, PARIS);
		expect([...weekdaysUntil(monday, "2026-01-07")]).toEqual([1, 2, 3]);
		expect(weekdaysUntil(monday, "2026-03-01").size).toBe(7);
		expect(weekdaysUntil(monday, "2026-01-04").size).toBe(0);
	});
});

describe("nextKnownFree", () => {
	it("keeps the known start while it is free, then moves to the next suitable one", () => {
		const known = person("a", { knownFreeMs: TUESDAY_9, weekdays: [2, 4] });
		expect(nextKnownFree(known, [TUESDAY_9, THURSDAY_9].map(at))).toBe(TUESDAY_9);
		expect(nextKnownFree(known, [THURSDAY_9].map(at))).toBe(THURSDAY_9);
		expect(nextKnownFree(known, [])).toBeNull();
		expect(nextKnownFree(person("a"), [TUESDAY_9].map(at))).toBeNull();
	});
});

describe("planWaitlistAlerts", () => {
	it("tells the first three people of a slot, in order", () => {
		const people = ["a", "b", "c", "d"].map((id) => person(id));
		expect(plan(people, [TUESDAY_9]).map((alert) => alert.entryId)).toEqual(["a", "b", "c"]);
	});

	it("tells the next ones once 30 minutes have passed, never the same person again", () => {
		const people = ["a", "b", "c", "d"].map((id) => person(id));
		const told = ["a", "b", "c"].map((entryId) => ({
			entryId,
			typeId: "t1",
			startMs: TUESDAY_9,
			toldMs: NOW,
			gone: false,
		}));
		expect(plan(people, [TUESDAY_9], told, NOW + WAITLIST_WAVE_MS - 1)).toEqual([]);
		expect(plan(people, [TUESDAY_9], told, NOW + WAITLIST_WAVE_MS)).toEqual([
			{ entryId: "d", typeId: "t1", startMs: TUESDAY_9 },
		]);
	});

	it("tells one person of a freed half-day once, then of another one", () => {
		const told = [{ entryId: "a", typeId: "t1", startMs: TUESDAY_9, toldMs: NOW - 1, gone: false }];
		expect(plan([person("a")], [TUESDAY_9, TUESDAY_1130], told)).toEqual([]);
		expect(plan([person("a")], [TUESDAY_9, TUESDAY_1130, TUESDAY_NOON], told)).toEqual([
			{ entryId: "a", typeId: "t1", startMs: TUESDAY_NOON },
		]);
	});

	it("tells the same person of a start that was taken, then came free again", () => {
		const told = [
			{ entryId: "a", typeId: "t1", startMs: TUESDAY_9, toldMs: NOW - 1, gone: true },
			{ entryId: "b", typeId: "t1", startMs: TUESDAY_9, toldMs: NOW - 1, gone: true },
		];
		// Two of the half hour's three places are still taken by the first time it was told.
		expect(plan([person("a"), person("c")], [TUESDAY_9], told)).toEqual([
			{ entryId: "a", typeId: "t1", startMs: TUESDAY_9 },
		]);
	});

	it("counts people who left the list, and overlapping starts as the same freed time", () => {
		const half = 15 * 60_000;
		const told = [null, null, "x"].map((entryId) => ({
			entryId,
			typeId: "t2",
			startMs: TUESDAY_9,
			toldMs: NOW,
			gone: false,
		}));
		expect(plan([person("a")], [TUESDAY_9 + half], told)).toEqual([]);
		// The hour told of ends at 10:00: what starts then is another slot.
		expect(plan([person("a")], [TUESDAY_9 + 4 * half], told)).toHaveLength(1);
	});

	it("gives the fourth person another slot when there is one", () => {
		const people = ["a", "b", "c", "d"].map((id) => person(id));
		expect(plan(people, [TUESDAY_9, THURSDAY_9]).at(-1)).toEqual({
			entryId: "d",
			typeId: "t1",
			startMs: THURSDAY_9,
		});
	});

	it("leaves six hours between two alerts of one person, and skips people on hold", () => {
		const recent = person("a", { lastAlertMs: NOW - WAITLIST_ALERT_INTERVAL_MS + 1 });
		const ready = person("b", { lastAlertMs: NOW - WAITLIST_ALERT_INTERVAL_MS });
		const held = person("c", { onHold: true });
		expect(plan([recent, ready, held], [TUESDAY_9]).map((alert) => alert.entryId)).toEqual(["b"]);
	});

	it("only tells of starts earlier than the one already known", () => {
		expect(plan([person("a", { knownFreeMs: TUESDAY_9 })], [TUESDAY_9, THURSDAY_9])).toEqual([]);
		expect(plan([person("a", { knownFreeMs: THURSDAY_9 })], [TUESDAY_9, THURSDAY_9])).toEqual([
			{ entryId: "a", typeId: "t1", startMs: TUESDAY_9 },
		]);
	});

	it("ignores a reason that is no longer offered", () => {
		expect(plan([person("a", { typeId: "gone" })], [TUESDAY_9])).toEqual([]);
	});
});
