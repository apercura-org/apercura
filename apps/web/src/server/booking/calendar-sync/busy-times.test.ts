import { describe, expect, it } from "vitest";
import { type BusyTimes, busyTimes, mergeRanges } from "./busy-times";

const iso = (value: string) => new Date(value).getTime();
const calendar = (...lines: string[]) =>
	["BEGIN:VCALENDAR", "VERSION:2.0", ...lines, "END:VCALENDAR", ""].join("\r\n");
const event = (...lines: string[]) => ["BEGIN:VEVENT", "UID:synthetic-1", ...lines, "END:VEVENT"];
const window = {
	fromMs: iso("2026-03-01T00:00:00Z"),
	untilMs: iso("2026-05-01T00:00:00Z"),
	timeZone: "Europe/Paris",
};
const read = (file: string, overrides: Partial<typeof window> = {}) =>
	busyTimes([file], { ...window, ...overrides }, new Set(["appointment@own"]));
const printed = ({ ranges }: BusyTimes) =>
	ranges.map(
		(range) =>
			`${new Date(range.startMs).toISOString().slice(0, 16)}/${new Date(range.endMs).toISOString().slice(0, 16)}`,
	);

describe("busy times of an iCalendar file", () => {
	it("keeps the local hour of a weekly event across the clock change", () => {
		const busy = read(
			calendar(
				...event(
					"DTSTART;TZID=Europe/Paris:20260316T090000",
					"DTEND;TZID=Europe/Paris:20260316T100000",
					"RRULE:FREQ=WEEKLY;COUNT=3",
				),
			),
		);
		// 29 March 2026: 09:00 in Paris goes from 08:00 to 07:00 UTC.
		expect(printed(busy)).toEqual([
			"2026-03-16T08:00/2026-03-16T09:00",
			"2026-03-23T08:00/2026-03-23T09:00",
			"2026-03-30T07:00/2026-03-30T08:00",
		]);
	});

	it("reads the night of the clock change as the hours that really pass", () => {
		const busy = read(
			calendar(
				...event(
					"DTSTART;TZID=Europe/Paris:20260329T013000",
					"DTEND;TZID=Europe/Paris:20260329T033000",
				),
			),
		);
		expect(printed(busy)).toEqual(["2026-03-29T00:30/2026-03-29T01:30"]);
	});

	it("leaves out EXDATE, and moves or cancels single occurrences (RECURRENCE-ID)", () => {
		const series = [
			"DTSTART;TZID=Europe/Paris:20260302T090000",
			"DTEND;TZID=Europe/Paris:20260302T093000",
		];
		const busy = read(
			calendar(
				...event(
					...series,
					"RRULE:FREQ=DAILY;UNTIL=20260306T080000Z",
					// An exception that matches nothing must not hide the next one.
					"EXDATE;TZID=Europe/Paris:20260302T110000,20260303T090000",
				),
				...event(
					"RECURRENCE-ID;TZID=Europe/Paris:20260304T090000",
					"DTSTART;TZID=Europe/Paris:20260404T150000",
					"DTEND;TZID=Europe/Paris:20260404T160000",
				),
				...event(
					"RECURRENCE-ID;TZID=Europe/Paris:20260305T090000",
					"DTSTART;TZID=Europe/Paris:20260305T090000",
					"DTEND;TZID=Europe/Paris:20260305T093000",
					"STATUS:CANCELLED",
				),
			),
		);
		expect(printed(busy)).toEqual([
			"2026-03-02T08:00/2026-03-02T08:30",
			"2026-03-06T08:00/2026-03-06T08:30",
			"2026-04-04T13:00/2026-04-04T14:00",
		]);
	});

	it("takes an occurrence moved into the window from outside it", () => {
		const busy = read(
			calendar(
				...event("DTSTART:20260601T090000Z", "DTEND:20260601T100000Z", "RRULE:FREQ=WEEKLY"),
				...event(
					"RECURRENCE-ID:20260608T090000Z",
					"DTSTART:20260410T090000Z",
					"DTEND:20260410T100000Z",
				),
			),
		);
		expect(printed(busy)).toEqual(["2026-04-10T09:00/2026-04-10T10:00"]);
	});

	it("turns all-day events into local days, the short one of the clock change included", () => {
		const busy = read(
			calendar(...event("DTSTART;VALUE=DATE:20260328", "DTEND;VALUE=DATE:20260330")),
		);
		expect(printed(busy)).toEqual(["2026-03-27T23:00/2026-03-29T22:00"]);
		// Without an end, or with one equal to the start, it lasts a day.
		for (const end of [[], ["DTEND;VALUE=DATE:20260310"]]) {
			expect(printed(read(calendar(...event("DTSTART;VALUE=DATE:20260310", ...end))))).toEqual([
				"2026-03-09T23:00/2026-03-10T23:00",
			]);
		}
	});

	it("expands yearly and monthly all-day events, and RDATE", () => {
		const busy = read(
			calendar(
				...event("DTSTART;VALUE=DATE:16040315", "RRULE:FREQ=YEARLY"),
				"BEGIN:VEVENT",
				"UID:synthetic-2",
				"DTSTART:20260105T100000Z",
				"DURATION:PT1H",
				"RRULE:FREQ=MONTHLY;BYDAY=1MO",
				"RDATE:20260312T100000Z",
				"RDATE;VALUE=PERIOD:20260313T100000Z/PT30M",
				"END:VEVENT",
			),
		);
		expect(printed(busy)).toEqual([
			"2026-03-02T10:00/2026-03-02T11:00",
			"2026-03-12T10:00/2026-03-12T11:00",
			"2026-03-13T10:00/2026-03-13T10:30",
			"2026-03-14T23:00/2026-03-15T23:00",
			"2026-04-06T10:00/2026-04-06T11:00",
		]);
	});

	it("ignores transparent, cancelled and empty events, and the ones written by the application", () => {
		const times = ["DTSTART:20260310T090000Z", "DTEND:20260310T100000Z"];
		const busy = read(
			calendar(
				...event(...times, "TRANSP:TRANSPARENT"),
				"BEGIN:VEVENT",
				"UID:synthetic-2",
				...times,
				"STATUS:CANCELLED",
				"END:VEVENT",
				"BEGIN:VEVENT",
				"UID:appointment@own",
				...times,
				"END:VEVENT",
				"BEGIN:VEVENT",
				"UID:synthetic-3",
				"DTSTART:20260310T090000Z",
				"END:VEVENT",
			),
		);
		expect(busy).toEqual({ ranges: [], unread: 0 });
	});

	it("reads the zones a file defines itself, and falls back to the calendar's", () => {
		const outlook = [
			"BEGIN:VTIMEZONE",
			"TZID:Synthetic Standard Time",
			"BEGIN:STANDARD",
			"DTSTART:16010101T030000",
			"TZOFFSETFROM:-0400",
			"TZOFFSETTO:-0500",
			"RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=1SU;BYMONTH=11",
			"END:STANDARD",
			"BEGIN:DAYLIGHT",
			"DTSTART:16010101T020000",
			"TZOFFSETFROM:-0500",
			"TZOFFSETTO:-0400",
			"RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=2SU;BYMONTH=3",
			"END:DAYLIGHT",
			"END:VTIMEZONE",
		];
		const at = (zone: string, day: string) =>
			event(`DTSTART;TZID=${zone}:${day}T090000`, `DTEND;TZID=${zone}:${day}T100000`);
		expect(
			printed(read(calendar(...outlook, ...at("Synthetic Standard Time", "20260304")))),
		).toEqual(["2026-03-04T14:00/2026-03-04T15:00"]);
		expect(
			printed(read(calendar(...outlook, ...at("Synthetic Standard Time", "20260310")))),
		).toEqual(["2026-03-10T13:00/2026-03-10T14:00"]);
		// Defined by another file only: nothing is left of it.
		expect(printed(read(calendar(...at("Synthetic Standard Time", "20260304"))))).toEqual([
			"2026-03-04T08:00/2026-03-04T09:00",
		]);
		expect(
			printed(read(calendar(...event("DTSTART:20260304T090000", "DTEND:20260304T100000")))),
		).toEqual(["2026-03-04T08:00/2026-03-04T09:00"]);
	});

	it("keeps the last occurrence of a rule that ends at its exact start", () => {
		// 08:00 UTC is 09:00 in Paris: compared without the zone, the 3rd would be lost.
		const busy = read(
			calendar(
				...event(
					"DTSTART;TZID=Europe/Paris:20260302T090000",
					"DTEND;TZID=Europe/Paris:20260302T100000",
					"RRULE:FREQ=DAILY;UNTIL=20260303T080000Z",
				),
			),
		);
		expect(busy.ranges).toHaveLength(2);
	});

	it("gives up quickly on the rules that never match, and says so", () => {
		const rules = [
			"FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30",
			"FREQ=DAILY;INTERVAL=7;BYDAY=MO",
			"FREQ=MONTHLY;INTERVAL=48;BYDAY=5MO;BYMONTH=2",
			"FREQ=MONTHLY;INTERVAL=48;BYDAY=5TU",
			"FREQ=SECONDLY",
			"FREQ=DAILY;INTERVAL=2000000000",
			"FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=31;BYDAY=MO",
			`FREQ=DAILY;BYDAY=${Array(5_000).fill("MO").join(",")}`,
		];
		const started = performance.now();
		for (const rule of rules) {
			const busy = read(
				calendar(
					...event("DTSTART:20220201T090000Z", "DTEND:20220201T090001Z", `RRULE:${rule}`),
					"BEGIN:VEVENT",
					"UID:synthetic-2",
					"DTSTART:20260310T090000Z",
					"DTEND:20260310T100000Z",
					"END:VEVENT",
				),
			);
			// The other event of the file still counts.
			expect(printed(busy), rule).toContain("2026-03-10T09:00/2026-03-10T10:00");
		}
		expect(performance.now() - started).toBeLessThan(5_000);
	});

	it("counts an event it cannot read and keeps the others", () => {
		const busy = read(
			calendar(
				...event("DTSTART:not-a-date", "DTEND:20260310T100000Z"),
				"BEGIN:VEVENT",
				"UID:synthetic-2",
				"SUMMARY:Broken",
				"line that is not a property",
				"DTSTART:20260310T090000Z",
				"DTEND:20260310T100000Z",
				"END:VEVENT",
			),
		);
		expect(printed(busy)).toEqual(["2026-03-10T09:00/2026-03-10T10:00"]);
		expect(busy.unread).toBe(1);
	});

	it("refuses what is not a calendar", () => {
		for (const file of ["<!doctype html><title>Sign in</title>", "", "BEGIN:VCALENDAR\r\nBEGIN:"]) {
			expect(() => read(file), file).toThrow("SYNC_NOT_A_CALENDAR");
		}
	});

	it("merges what overlaps or touches", () => {
		expect(
			mergeRanges([
				{ startMs: 5, endMs: 9 },
				{ startMs: 1, endMs: 3 },
				{ startMs: 3, endMs: 4 },
				{ startMs: 6, endMs: 7 },
			]),
		).toEqual([
			{ startMs: 1, endMs: 4 },
			{ startMs: 5, endMs: 9 },
		]);
	});
});
