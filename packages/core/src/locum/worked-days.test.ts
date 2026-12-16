import { describe, expect, it } from "vitest";
import {
	type LocumDay,
	statementPeriod,
	statementPeriods,
	workableDays,
	workedDaysProblem,
} from ".";

const day = (date: string, part: LocumDay["part"] = "full"): LocumDay => ({ date, part });
const PLANNED = [day("2026-11-30"), day("2026-12-01", "morning"), day("2026-12-02")];

describe("workableDays", () => {
	it("keeps the planned days until the cancellation, its own day included", () => {
		expect(workableDays([...PLANNED].reverse(), "2026-12-01")).toEqual(PLANNED.slice(0, 2));
		expect(workableDays(PLANNED, "2027-01-01")).toEqual(PLANNED);
	});

	it("keeps none when it was cancelled before the first day", () => {
		expect(workableDays(PLANNED, "2026-11-29")).toEqual([]);
	});
});

describe("workedDaysProblem", () => {
	it("accepts a part of what was planned, nothing included", () => {
		expect(workedDaysProblem(PLANNED, PLANNED, [])).toBeNull();
		expect(workedDaysProblem([], PLANNED, [])).toBeNull();
		expect(workedDaysProblem([day("2026-11-30", "afternoon")], PLANNED, [])).toBeNull();
	});

	it("refuses a day that was not planned, another half, and a day listed twice", () => {
		for (const worked of [
			[day("2026-12-03")],
			[day("2026-12-01", "afternoon")],
			[day("2026-12-01")],
			[day("2026-11-30", "morning"), day("2026-11-30", "afternoon")],
		]) {
			expect(workedDaysProblem(worked, PLANNED, [])).toBe("unknown");
		}
	});

	it("refuses to leave out or change a day that an accepted statement settles", () => {
		const settled = [day("2026-11-30", "morning")];
		expect(workedDaysProblem([day("2026-11-30", "morning")], PLANNED, settled)).toBeNull();
		expect(workedDaysProblem([day("2026-11-30")], PLANNED, settled)).toBe("settled");
		expect(workedDaysProblem([day("2026-12-02")], PLANNED, settled)).toBe("settled");
	});
});

describe("the periods of the days that were worked", () => {
	it("has none when nothing was worked", () => {
		expect(statementPeriods([])).toEqual([]);
		expect(statementPeriod([], null)).toBeNull();
		expect(statementPeriod(PLANNED, "2026-10")).toBeNull();
	});

	it("spans the days of one month, or all of them", () => {
		expect(statementPeriod(PLANNED, "2026-12")).toEqual({
			month: "2026-12",
			from: "2026-12-01",
			to: "2026-12-02",
		});
		expect(statementPeriods(PLANNED.slice(0, 1))).toEqual([
			{ month: null, from: "2026-11-30", to: "2026-11-30" },
		]);
	});
});
