import { describe, expect, it } from "vitest";
import type { PlaceDay } from "~/server/schedule/read";
import { openingHoursInput } from "./schedule-structured-data";

const hours = (siteId: number, week: object, days: PlaceDay[] = []) => ({
	siteId,
	week,
	byAppointmentOnly: false,
	closesOnHolidays: true,
	note: null,
	days,
});
const day = (
	date: string,
	status: PlaceDay["status"],
	ranges: PlaceDay["ranges"] = [],
): PlaceDay => ({
	date,
	weekday: 1,
	status,
	ranges,
	holiday: null,
	note: null,
	locum: null,
});
const absence = (id: number, siteId: number | null) => ({
	id,
	siteId,
	startsOn: "2027-08-02",
	endsOn: "2027-08-20",
	note: null,
	phase: "announced" as const,
	replacement: null,
});

describe("openingHoursInput", () => {
	it("writes a range once with its days, and a day that ends at midnight at 23:59", () => {
		const morning = { start: "09:00", end: "12:00" };
		const schedule = {
			hours: [
				hours(1, { 1: [morning, { start: "20:00", end: "24:00" }], 2: [morning] }),
				hours(2, { 5: [morning] }),
			],
			absences: [],
		};
		expect(openingHoursInput(schedule, 1)).toEqual([
			{ days: ["Monday", "Tuesday"], opens: "09:00", closes: "12:00" },
			{ days: ["Monday"], opens: "20:00", closes: "23:59" },
		]);
		expect(openingHoursInput(schedule, 3)).toEqual([]);
	});

	it("writes the closures of the place and of every place, dated", () => {
		const schedule = { hours: [], absences: [absence(1, null), absence(2, 1), absence(3, 2)] };
		const closure = {
			days: [],
			opens: "00:00",
			closes: "00:00",
			validFrom: "2027-08-02",
			validThrough: "2027-08-20",
		};
		expect(openingHoursInput(schedule, 1)).toEqual([closure, closure]);
		expect(openingHoursInput(schedule, 9)).toEqual([closure]);
	});

	it("writes the holidays and exceptions of the days ahead, dated, and nothing for the others", () => {
		const schedule = {
			hours: [
				hours(1, {}, [
					day("2026-12-24", "open", [{ start: "09:00", end: "12:00" }]),
					day("2026-12-25", "holiday"),
					day("2026-12-26", "exception", [
						{ start: "10:00", end: "12:00" },
						{ start: "20:00", end: "24:00", kind: "home_visit" },
					]),
					day("2026-12-28", "exception"),
					day("2026-12-29", "absent"),
					day("2026-12-30", "closed"),
				]),
			],
			absences: [],
		};
		const dated = (date: string, opens: string, closes: string) => ({
			days: [],
			opens,
			closes,
			validFrom: date,
			validThrough: date,
		});
		expect(openingHoursInput(schedule, 1)).toEqual([
			dated("2026-12-25", "00:00", "00:00"),
			dated("2026-12-26", "10:00", "12:00"),
			dated("2026-12-26", "20:00", "23:59"),
			dated("2026-12-28", "00:00", "00:00"),
		]);
	});
});
