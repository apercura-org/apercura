import { describe, expect, it } from "vitest";
import {
	absencePeriodProblem,
	absencePhase,
	absencesConflict,
	awayUntil,
	checkOpeningWeek,
	hasOpeningHours,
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
