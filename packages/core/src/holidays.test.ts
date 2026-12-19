import { describe, expect, it } from "vitest";
import { easterSunday, frenchPublicHolidays, publicHolidayOn } from "./holidays";

describe("easterSunday", () => {
	it.each([
		[2008, "2008-03-23"],
		[2011, "2011-04-24"],
		[2019, "2019-04-21"],
		[2024, "2024-03-31"],
		[2025, "2025-04-20"],
		[2026, "2026-04-05"],
		[2027, "2027-03-28"],
		[2028, "2028-04-16"],
		[2038, "2038-04-25"],
		// The earliest and the latest possible dates.
		[1818, "1818-03-22"],
		[2285, "2285-03-22"],
		[1943, "1943-04-25"],
		[2000, "2000-04-23"],
		[2100, "2100-03-28"],
	])("falls in %i on %s", (year, date) => {
		expect(easterSunday(year).toString()).toBe(date);
	});
});

describe("frenchPublicHolidays", () => {
	it("gives the eleven days of every department, Easter's included", () => {
		expect(frenchPublicHolidays(2027, "75")).toEqual([
			{ date: "2027-01-01", key: "new_year" },
			{ date: "2027-03-29", key: "easter_monday" },
			{ date: "2027-05-01", key: "labour_day" },
			{ date: "2027-05-06", key: "ascension" },
			{ date: "2027-05-08", key: "victory_day" },
			{ date: "2027-05-17", key: "whit_monday" },
			{ date: "2027-07-14", key: "bastille_day" },
			{ date: "2027-08-15", key: "assumption" },
			{ date: "2027-11-01", key: "all_saints" },
			{ date: "2027-11-11", key: "armistice" },
			{ date: "2027-12-25", key: "christmas" },
		]);
		expect(frenchPublicHolidays(2027, null)).toEqual(frenchPublicHolidays(2027, "2A"));
	});

	it("moves Ascension and Whit Monday with Easter, across months", () => {
		// Easter on 25 April 2038, the latest: Whit Monday in June.
		const late = frenchPublicHolidays(2038, "13");
		expect(late).toContainEqual({ date: "2038-04-26", key: "easter_monday" });
		expect(late).toContainEqual({ date: "2038-06-03", key: "ascension" });
		expect(late).toContainEqual({ date: "2038-06-14", key: "whit_monday" });
		// Easter on 31 March 2024: its Monday in April.
		const early = frenchPublicHolidays(2024, "13");
		expect(early).toContainEqual({ date: "2024-04-01", key: "easter_monday" });
		expect(early).toContainEqual({ date: "2024-05-09", key: "ascension" });
		expect(early).toContainEqual({ date: "2024-05-20", key: "whit_monday" });
		// Ascension on 1 May 2008: two holidays, one day.
		expect(
			frenchPublicHolidays(2008, "13").filter((day) => day.date === "2008-05-01"),
		).toHaveLength(2);
	});

	it("adds Good Friday and 26 December in Alsace-Moselle only", () => {
		for (const department of ["57", "67", "68"]) {
			const days = frenchPublicHolidays(2026, department);
			expect(days).toHaveLength(13);
			expect(days).toContainEqual({ date: "2026-04-03", key: "good_friday" });
			expect(days).toContainEqual({ date: "2026-12-26", key: "st_stephen" });
		}
		// Easter on 28 March 2027: Good Friday in March.
		expect(frenchPublicHolidays(2027, "67")).toContainEqual({
			date: "2027-03-26",
			key: "good_friday",
		});
		for (const department of ["54", "88", "90", "75"]) {
			expect(frenchPublicHolidays(2026, department).map((day) => day.key)).not.toContain(
				"good_friday",
			);
		}
	});

	it("adds the abolition of slavery on each overseas department's own day", () => {
		const abolition = (department: string) =>
			frenchPublicHolidays(2027, department).find((day) => day.key === "abolition_of_slavery")
				?.date;
		expect(abolition("971")).toBe("2027-05-27");
		expect(abolition("972")).toBe("2027-05-22");
		expect(abolition("973")).toBe("2027-06-10");
		expect(abolition("974")).toBe("2027-12-20");
		expect(abolition("976")).toBe("2027-04-27");
		// The collectivities keep their own calendars; the mainland has none.
		for (const department of ["975", "977", "978", "75", "57"]) {
			expect(abolition(department)).toBeUndefined();
		}
	});
});

describe("publicHolidayOn", () => {
	it("names France's holidays at a place, and none elsewhere", () => {
		expect(publicHolidayOn("FR", "75", "2026-12-25")).toBe("christmas");
		expect(publicHolidayOn("FR", "75", "2026-12-26")).toBeNull();
		expect(publicHolidayOn("FR", "67", "2026-12-26")).toBe("st_stephen");
		expect(publicHolidayOn("FR", "974", "2026-12-20")).toBe("abolition_of_slavery");
		expect(publicHolidayOn("FR", null, "2027-01-01")).toBe("new_year");
		expect(publicHolidayOn("BE", null, "2026-12-25")).toBeNull();
		expect(publicHolidayOn("DE", "BY", "2027-01-01")).toBeNull();
	});
});
