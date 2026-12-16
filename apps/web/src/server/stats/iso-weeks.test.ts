import { describe, expect, it } from "vitest";
import { lastWeeks } from "./iso-weeks";

const PARIS = "Europe/Paris";
const HOUR = 3_600_000;
const at = (iso: string) => new Date(iso).getTime();

describe("lastWeeks", () => {
	it("starts the week on Monday at midnight in Paris", () => {
		const before = lastWeeks(at("2026-12-13T22:59:59.999Z"), 2, PARIS);
		expect(before.weeks.map((week) => week.id)).toEqual(["2026-W49", "2026-W50"]);
		const after = lastWeeks(at("2026-12-13T23:00:00Z"), 2, PARIS);
		expect(after.weeks).toEqual([
			{ id: "2026-W50", number: 50, monday: "2026-12-07", sunday: "2026-12-13" },
			{ id: "2026-W51", number: 51, monday: "2026-12-14", sunday: "2026-12-20" },
		]);
		expect(after.edges.map((edge) => new Date(edge).toISOString())).toEqual([
			"2026-12-06T23:00:00.000Z",
			"2026-12-13T23:00:00.000Z",
			"2026-12-20T23:00:00.000Z",
		]);
	});

	it("names a week after the year of its Thursday, week 53 included", () => {
		const { weeks } = lastWeeks(at("2027-01-06T12:00:00Z"), 3, PARIS);
		expect(weeks).toEqual([
			{ id: "2026-W52", number: 52, monday: "2026-12-21", sunday: "2026-12-27" },
			{ id: "2026-W53", number: 53, monday: "2026-12-28", sunday: "2027-01-03" },
			{ id: "2027-W01", number: 1, monday: "2027-01-04", sunday: "2027-01-10" },
		]);
		// The first days of 2025 and the last of 2024 are in the same week, the first of 2025.
		const [week] = lastWeeks(at("2024-12-31T12:00:00Z"), 1, PARIS).weeks;
		expect(week).toMatchObject({ id: "2025-W01", monday: "2024-12-30" });
	});

	it("gives the week of a change of clock its 167 or 169 hours", () => {
		const hours = (now: string) => {
			const [from = 0, to = 0] = lastWeeks(at(now), 1, PARIS).edges;
			return (to - from) / HOUR;
		};
		expect(hours("2026-03-25T12:00:00Z")).toBe(167);
		expect(hours("2026-10-21T12:00:00Z")).toBe(169);
		expect(hours("2026-12-16T12:00:00Z")).toBe(168);
	});
});
