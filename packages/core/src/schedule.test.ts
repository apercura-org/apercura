import { describe, expect, it } from "vitest";
import {
	absencePeriodProblem,
	absencePhase,
	absencesConflict,
	awayUntil,
	checkDayRanges,
	checkOpeningWeek,
	exceptionDateProblem,
	hasOpeningHours,
	type ViewAbsence,
	type WeekViewInput,
	weekView,
} from "./schedule";

const range = (start: string, end: string) => ({ start, end });

describe("checkOpeningWeek", () => {
	it("sorts the ranges and leaves the closed days out", () => {
		const { week, problems } = checkOpeningWeek({
			1: [range("14:00", "18:30"), range("09:00", "12:00")],
			2: [],
			7: [range("00:00", "24:00")],
		});
		expect(problems).toEqual([]);
		expect(week).toEqual({
			1: [range("09:00", "12:00"), range("14:00", "18:30")],
			7: [range("00:00", "24:00")],
		});
		expect(hasOpeningHours(week)).toBe(true);
		expect(hasOpeningHours(checkOpeningWeek({ 2: [] }).week)).toBe(false);
	});

	it("lets two ranges touch, never overlap", () => {
		expect(
			checkOpeningWeek({ 1: [range("12:00", "14:00"), range("09:00", "12:00")] }).problems,
		).toEqual([]);
		expect(checkOpeningWeek({ 1: [range("11:30", "14:00"), range("09:00", "12:00")] })).toEqual({
			week: {},
			problems: [{ weekday: 1, reason: "overlap" }],
		});
	});

	it("takes four ranges a day, not five", () => {
		const ranges = ["08:00", "10:00", "12:00", "14:00", "16:00"].map((start) =>
			range(start, `${start.slice(0, 2)}:30`),
		);
		expect(checkOpeningWeek({ 3: ranges.slice(0, 4) }).problems).toEqual([]);
		expect(checkOpeningWeek({ 3: ranges }).problems).toEqual([{ weekday: 3, reason: "too_many" }]);
	});

	it.each([
		[range("9:00", "12:00"), "time"],
		[range("09:00", "24:30"), "time"],
		[range("24:00", "24:00"), "time"],
		[range("12:00", "12:00"), "order"],
		[range("22:00", "02:00"), "order"],
	] as const)("refuses %o (%s)", (value, reason) => {
		expect(checkOpeningWeek({ 5: [value] }).problems).toEqual([{ weekday: 5, reason }]);
	});

	it("reads anything without throwing, and keeps nothing unknown", () => {
		for (const value of [null, undefined, "x", 4, [], { 8: [range("09:00", "10:00")] }]) {
			expect(checkOpeningWeek(value)).toEqual({ week: {}, problems: [] });
		}
		expect(checkOpeningWeek({ 1: "09:00" }).problems).toEqual([{ weekday: 1, reason: "time" }]);
		expect(checkOpeningWeek({ 1: [null] }).problems).toEqual([{ weekday: 1, reason: "time" }]);
		expect(checkOpeningWeek({ 1: [{ ...range("09:00", "10:00"), extra: "<b>" }] }).week).toEqual({
			1: [range("09:00", "10:00")],
		});
	});
});

describe("absencePeriodProblem", () => {
	it("takes one to 366 days, both ends included", () => {
		expect(absencePeriodProblem("2027-03-01", "2027-03-01")).toBeNull();
		// 2028 is a leap year.
		expect(absencePeriodProblem("2028-01-01", "2028-12-31")).toBeNull();
		expect(absencePeriodProblem("2028-01-01", "2029-01-01")).toBe("too_long");
	});

	it("refuses impossible dates and an end before the start", () => {
		expect(absencePeriodProblem("2027-02-30", "2027-03-01")).toBe("date");
		expect(absencePeriodProblem("", "2027-03-01")).toBe("date");
		expect(absencePeriodProblem("2027-03-02", "2027-03-01")).toBe("order");
	});
});

describe("absencesConflict", () => {
	const absence = (siteId: number | null, startsOn: string, endsOn: string) => ({
		siteId,
		startsOn,
		endsOn,
	});

	it("is a shared day with the same scope", () => {
		const leave = absence(null, "2027-07-10", "2027-07-20");
		expect(absencesConflict(leave, absence(null, "2027-07-20", "2027-07-25"))).toBe(true);
		expect(absencesConflict(leave, absence(null, "2027-07-21", "2027-07-25"))).toBe(false);
		expect(absencesConflict(leave, absence(4, "2027-07-12", "2027-07-13"))).toBe(false);
		expect(
			absencesConflict(
				absence(4, "2027-07-12", "2027-07-13"),
				absence(5, "2027-07-12", "2027-07-13"),
			),
		).toBe(false);
	});
});

describe("absencePhase", () => {
	const absence = { startsOn: "2027-03-31", endsOn: "2027-04-02" };

	it.each([
		["2027-02-28", "scheduled"],
		["2027-03-01", "announced"],
		["2027-03-30", "announced"],
		["2027-03-31", "running"],
		["2027-04-02", "running"],
		["2027-04-03", "ended"],
	])("on %s is %s", (today, phase) => {
		expect(absencePhase(absence, today)).toBe(phase);
	});
});

describe("awayUntil", () => {
	const absence = (
		siteId: number | null,
		startsOn: string,
		endsOn: string,
		phase: "scheduled" | "announced" | "running" | "ended",
	) => ({ siteId, startsOn, endsOn, phase });

	it("is null while one place is open, or without a place", () => {
		expect(awayUntil([absence(1, "2027-07-01", "2027-07-10", "running")], [1, 2])).toBeNull();
		expect(awayUntil([absence(null, "2027-07-08", "2027-07-10", "announced")], [1])).toBeNull();
		expect(awayUntil([absence(null, "2027-07-01", "2027-07-10", "running")], [])).toBeNull();
		expect(awayUntil([], [1])).toBeNull();
	});

	it("is the first day a place is back when they close on different dates", () => {
		expect(
			awayUntil(
				[
					absence(1, "2027-07-01", "2027-07-10", "running"),
					absence(2, "2027-07-01", "2027-07-20", "running"),
				],
				[1, 2],
			),
		).toBe("2027-07-10");
	});

	it("is prolonged by an absence that follows without a free day", () => {
		const running = absence(null, "2027-07-01", "2027-07-10", "running");
		expect(awayUntil([running, absence(1, "2027-07-11", "2027-08-15", "scheduled")], [1])).toBe(
			"2027-08-15",
		);
		expect(awayUntil([running, absence(1, "2027-07-12", "2027-08-15", "scheduled")], [1])).toBe(
			"2027-07-10",
		);
	});
});

describe("range kinds", () => {
	it("keeps a kind other than the default, and leaves the default out", () => {
		const { week, problems } = checkOpeningWeek({
			1: [
				{ start: "14:00", end: "18:00", kind: "walk_in" },
				{ start: "09:00", end: "12:00", kind: "appointment" },
			],
			2: [{ start: "09:00", end: "12:00", kind: "home_visit" }, range("14:00", "15:00")],
		});
		expect(problems).toEqual([]);
		expect(week).toEqual({
			1: [range("09:00", "12:00"), { start: "14:00", end: "18:00", kind: "walk_in" }],
			2: [{ start: "09:00", end: "12:00", kind: "home_visit" }, range("14:00", "15:00")],
		});
	});

	it("refuses a kind it does not know, and reads a week stored without kinds as before", () => {
		expect(checkOpeningWeek({ 3: [{ start: "09:00", end: "12:00", kind: "drive" }] })).toEqual({
			week: {},
			problems: [{ weekday: 3, reason: "kind" }],
		});
		expect(checkDayRanges([{ start: "09:00", end: "12:00", kind: null }])).toEqual({
			ranges: [range("09:00", "12:00")],
			problem: null,
		});
		expect(checkDayRanges("09:00")).toEqual({ ranges: null, problem: "time" });
		expect(checkDayRanges([])).toEqual({ ranges: [], problem: null });
	});
});

describe("exceptionDateProblem", () => {
	it("takes a day from today to a year ahead", () => {
		expect(exceptionDateProblem("2026-12-19", "2026-12-19")).toBeNull();
		expect(exceptionDateProblem("2027-12-20", "2026-12-19")).toBeNull();
		expect(exceptionDateProblem("2027-12-21", "2026-12-19")).toBe("too_far");
		expect(exceptionDateProblem("2026-12-18", "2026-12-19")).toBe("past");
		expect(exceptionDateProblem("2026-02-30", "2026-01-01")).toBe("date");
	});
});

describe("weekView", () => {
	const week = {
		1: [range("09:00", "12:00"), range("14:00", "18:00")],
		2: [range("09:00", "12:00")],
		3: [range("09:00", "12:00")],
		4: [range("09:00", "12:00")],
		5: [{ start: "09:00", end: "12:00", kind: "walk_in" as const }],
	};
	const view = (
		input: Partial<WeekViewInput<string>["place"]> & {
			absences?: ViewAbsence<string>[];
			from?: string;
			days?: number;
		} = {},
	) => {
		const { absences = [], from = "2026-12-21", days = 7, ...place } = input;
		return weekView<string>({
			practitioner: { absences },
			place: {
				siteId: 1,
				country: "FR",
				regionCode: "75",
				week,
				closesOnHolidays: true,
				exceptions: [],
				...place,
			},
			from,
			days,
		});
	};
	const statuses = (days: ReturnType<typeof view>) =>
		days.map(({ date, status }) => `${date} ${status}`);

	it("prints the week by date, a holiday closed, from the day given", () => {
		const days = view();
		expect(statuses(days)).toEqual([
			"2026-12-21 open",
			"2026-12-22 open",
			"2026-12-23 open",
			"2026-12-24 open",
			"2026-12-25 holiday",
			"2026-12-26 closed",
			"2026-12-27 closed",
		]);
		expect(days[0]).toEqual({
			date: "2026-12-21",
			weekday: 1,
			status: "open",
			ranges: week[1],
			holiday: null,
			note: null,
			locum: null,
		});
		expect(days[4]).toMatchObject({ holiday: "christmas", ranges: [] });
	});

	it("keeps a holiday's hours when the place opens on holidays, and still names it", () => {
		const days = view({ closesOnHolidays: false });
		expect(days[4]).toMatchObject({ status: "open", holiday: "christmas", ranges: week[5] });
	});

	it("reads the holidays of the place's department", () => {
		expect(view({ regionCode: "67" })[5]).toMatchObject({
			status: "holiday",
			holiday: "st_stephen",
		});
		expect(view({ country: "BE", regionCode: null })[4]).toMatchObject({
			status: "open",
			holiday: null,
		});
	});

	it("crosses the year", () => {
		const days = view({ from: "2026-12-28", days: 14 });
		expect(days.map((day) => day.date).slice(3, 6)).toEqual([
			"2026-12-31",
			"2027-01-01",
			"2027-01-02",
		]);
		expect(days[4]).toMatchObject({ status: "holiday", holiday: "new_year", weekday: 5 });
		expect(days.at(-1)?.date).toBe("2027-01-10");
	});

	it("lets an exception win over a holiday and the week", () => {
		const days = view({
			exceptions: [
				{ date: "2026-12-25", ranges: [range("10:00", "12:00")], note: "Garde" },
				{ date: "2026-12-22", ranges: [], note: "Formation" },
			],
		});
		expect(days[4]).toMatchObject({
			status: "exception",
			holiday: "christmas",
			ranges: [range("10:00", "12:00")],
			note: "Garde",
		});
		expect(days[1]).toMatchObject({ status: "exception", ranges: [], note: "Formation" });
	});

	it("lets an absence win over an exception, at this place or every place", () => {
		const absence = (siteId: number | null): ViewAbsence<string> => ({
			siteId,
			startsOn: "2026-12-22",
			endsOn: "2026-12-23",
			note: "Congés",
			locum: null,
		});
		const exceptions = [{ date: "2026-12-22", ranges: [range("10:00", "11:00")], note: null }];
		for (const siteId of [1, null]) {
			const days = view({ absences: [absence(siteId)], exceptions });
			expect(statuses(days).slice(0, 4)).toEqual([
				"2026-12-21 open",
				"2026-12-22 absent",
				"2026-12-23 absent",
				"2026-12-24 open",
			]);
			expect(days[1]).toMatchObject({ ranges: [], note: "Congés", locum: null });
		}
		// Another place's absence leaves this one open.
		expect(view({ absences: [absence(2)] })[1]?.status).toBe("open");
	});

	it("names the locum on the days they replace, when the place is open", () => {
		const days = view({
			absences: [
				{
					siteId: null,
					startsOn: "2026-12-21",
					endsOn: "2026-12-27",
					note: null,
					locum: {
						who: "Dr Remplaçante",
						dates: ["2026-12-21", "2026-12-22", "2026-12-25", "2026-12-26"],
					},
				},
			],
		});
		expect(days.map(({ status, locum }) => `${status} ${locum ?? "-"}`)).toEqual([
			"open Dr Remplaçante",
			"open Dr Remplaçante",
			"absent -",
			"absent -",
			"holiday -",
			"closed -",
			"absent -",
		]);
	});

	it("counts civil days across a change of clocks", () => {
		// Clocks go forward on 28 March 2027 and back on 31 October 2027 in Paris.
		for (const from of ["2027-03-25", "2027-10-28"]) {
			const days = view({ from, days: 7 });
			expect(days.map((day) => day.weekday)).toEqual([4, 5, 6, 7, 1, 2, 3]);
			expect(new Set(days.map((day) => day.date)).size).toBe(7);
		}
		// Easter Monday 2027 is the Monday after the change.
		expect(view({ from: "2027-03-25" })[4]).toMatchObject({
			date: "2027-03-29",
			status: "holiday",
			holiday: "easter_monday",
		});
		expect(view({ from: "2027-10-28" })[4]).toMatchObject({
			date: "2027-11-01",
			status: "holiday",
		});
	});
});
