import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isSmsNight, SMS_DELAYS, smsMorningAfter, smsReminderAt } from "./schedule";

const PARIS = "Europe/Paris";
const HOUR = 3_600_000;
const ms = (iso: string) => Date.parse(iso);
const iso = (at: number) => new Date(at).toISOString();

describe("isSmsNight", () => {
	it.each([
		["2026-12-14T06:59:59Z", true],
		["2026-12-14T07:00:00Z", false],
		["2026-12-14T18:59:59Z", false],
		["2026-12-14T19:00:00Z", true],
		["2026-12-14T23:30:00Z", true],
		// Summer time: the same clock, an hour earlier.
		["2026-07-14T05:59:59Z", true],
		["2026-07-14T06:00:00Z", false],
		["2026-07-14T18:00:00Z", true],
	])("%s → %s in Paris", (at, night) => {
		expect(isSmsNight(ms(at), PARIS)).toBe(night);
	});

	it("goes by the practice's clock, not the server's", () => {
		const at = ms("2026-12-14T05:00:00Z");
		expect(isSmsNight(at, PARIS)).toBe(true);
		expect(isSmsNight(at, "Indian/Reunion")).toBe(false);
		expect(isSmsNight(ms("2026-12-14T11:00:00Z"), "America/Guadeloupe")).toBe(true);
	});
});

describe("smsReminderAt", () => {
	it("keeps the time of day, one or two days before", () => {
		const start = ms("2026-12-16T13:30:00Z");
		expect(iso(smsReminderAt(start, 24, PARIS))).toBe("2026-12-15T13:30:00.000Z");
		expect(iso(smsReminderAt(start, 48, PARIS))).toBe("2026-12-14T13:30:00.000Z");
	});

	it("moves a reminder due at night to the evening before, never later", () => {
		// 7:30 in Paris: the reminder of 7:30 the day before leaves at 19:30 the evening before it.
		expect(iso(smsReminderAt(ms("2026-12-16T06:30:00Z"), 24, PARIS))).toBe(
			"2026-12-14T18:30:00.000Z",
		);
		// 20:15 in Paris: the same evening, before 20:00.
		expect(iso(smsReminderAt(ms("2026-12-16T19:15:00Z"), 24, PARIS))).toBe(
			"2026-12-15T18:30:00.000Z",
		);
		// 8:00 exactly may leave at 8:00.
		expect(iso(smsReminderAt(ms("2026-12-16T07:00:00Z"), 24, PARIS))).toBe(
			"2026-12-15T07:00:00.000Z",
		);
	});

	it("keeps the practice's clock when it goes forward (28 March 2027) and back (25 October 2026)", () => {
		// Sunday 10:00 in summer time, the reminder on Saturday at 10:00 in winter time: 23 hours.
		expect(iso(smsReminderAt(ms("2027-03-28T08:00:00Z"), 24, PARIS))).toBe(
			"2027-03-27T09:00:00.000Z",
		);
		// Sunday 10:00 in winter time, Saturday 10:00 in summer time: 25 hours.
		expect(iso(smsReminderAt(ms("2026-10-25T09:00:00Z"), 24, PARIS))).toBe(
			"2026-10-24T08:00:00.000Z",
		);
		// Monday 7:30 after the change: due on Sunday at 7:30, so on Saturday at 19:30, winter time.
		expect(iso(smsReminderAt(ms("2027-03-29T05:30:00Z"), 24, PARIS))).toBe(
			"2027-03-27T18:30:00.000Z",
		);
		// Monday 20:30 after the change back: Sunday at 19:30, already winter time.
		expect(iso(smsReminderAt(ms("2026-10-26T19:30:00Z"), 24, PARIS))).toBe(
			"2026-10-25T18:30:00.000Z",
		);
	});

	const zones = fc.constantFrom(
		PARIS,
		"America/Guadeloupe",
		"America/Cayenne",
		"America/Miquelon",
		"Indian/Reunion",
		"Indian/Mayotte",
		"Pacific/Noumea",
	);
	// Every quarter of an hour of two years, four clock changes included.
	const instants = fc
		.integer({ min: 0, max: 2 * 365 * 24 * 4 })
		.map((quarters) => ms("2026-01-01T00:00:00Z") + quarters * 15 * 60_000);

	it("never falls at night, nor less than the delay before (but for the hour of a clock change)", () => {
		fc.assert(
			fc.property(instants, zones, fc.constantFrom(...SMS_DELAYS), (start, zone, delay) => {
				const at = smsReminderAt(start, delay, zone);
				expect(isSmsNight(at, zone)).toBe(false);
				const before = (start - at) / HOUR;
				expect(before).toBeGreaterThanOrEqual(delay - 1);
				expect(before).toBeLessThanOrEqual(delay + 13.5);
			}),
			{ numRuns: 2_000 },
		);
	});

	it("leaves at the practice's 8:00 when it was held back at night", () => {
		expect(iso(smsMorningAfter(ms("2026-12-14T21:00:00Z"), PARIS))).toBe(
			"2026-12-15T07:00:00.000Z",
		);
		expect(iso(smsMorningAfter(ms("2026-12-15T02:00:00Z"), PARIS))).toBe(
			"2026-12-15T07:00:00.000Z",
		);
		// The night of the change: 8:00 in summer time.
		expect(iso(smsMorningAfter(ms("2027-03-27T22:00:00Z"), PARIS))).toBe(
			"2027-03-28T06:00:00.000Z",
		);
		fc.assert(
			fc.property(instants, zones, (at, zone) => {
				const morning = smsMorningAfter(at, zone);
				expect(morning).toBeGreaterThan(at);
				expect(morning - at).toBeLessThanOrEqual(25 * HOUR);
				expect(isSmsNight(morning, zone)).toBe(false);
				expect(isSmsNight(morning - 1, zone)).toBe(true);
			}),
		);
	});
});
