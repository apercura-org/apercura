import { describe, expect, it } from "vitest";
import { emergencyNumbersOf, emergencyNumbersText } from "./emergency-numbers";
import {
	absenceMessage,
	civilDateText,
	dayText,
	isWholeDay,
	pageAbsence,
	rangeText,
	timeText,
	weekdayLabel,
} from "./schedule-text";

describe("opening hours in words", () => {
	it("names the days with a capital, and writes times on 24 hours", () => {
		expect(weekdayLabel(1, "fr")).toBe("Lundi");
		expect(weekdayLabel(7, "de")).toBe("Sonntag");
		expect(rangeText({ start: "09:00", end: "12:30" }, "fr")).toBe("09:00–12:30");
		expect(rangeText({ start: "18:00", end: "24:00" }, "fr")).toBe("18:00–00:00");
	});

	it("tells a whole day from a range", () => {
		expect(isWholeDay([{ start: "00:00", end: "24:00" }])).toBe(true);
		expect(isWholeDay([{ start: "00:00", end: "12:00" }])).toBe(false);
		expect(isWholeDay([])).toBe(false);
	});
});

describe("an absence in words", () => {
	const august = { startsOn: "2027-08-02", endsOn: "2027-08-20" };

	it("says a person is away, and a practice closed", () => {
		expect(absenceMessage(august, "en", false).key).toBe("away");
		expect(absenceMessage(august, "en", true).key).toBe("closedDates");
		const day = { startsOn: "2027-08-02", endsOn: "2027-08-02" };
		expect(absenceMessage(day, "en", false).key).toBe("awayDay");
		expect(absenceMessage(day, "en", true).key).toBe("closedDay");
	});

	it("names the place it is about, which closes, only when the page has several", () => {
		const places = [
			{ siteId: 1, name: "Cabinet A" },
			{ siteId: 2, name: "Cabinet B" },
		];
		const page = { places, closes: false, locale: "en" };
		expect(pageAbsence({ ...august, siteId: 2 }, page)).toMatchObject({
			key: "closedDates",
			place: "Cabinet B",
		});
		expect(pageAbsence({ ...august, siteId: null }, page)).toMatchObject({
			key: "away",
			place: undefined,
		});
		expect(
			pageAbsence({ ...august, siteId: 1 }, { ...page, places: places.slice(0, 1) }),
		).toMatchObject({ key: "away", place: undefined });
	});

	it("gives the year once, unless the dates have two, or the only date needs it", () => {
		expect(absenceMessage(august, "fr", false).values).toEqual({
			from: "2 août",
			until: "20 août 2027",
		});
		const winter = { startsOn: "2027-12-24", endsOn: "2028-01-02" };
		expect(absenceMessage(winter, "fr", false).values).toEqual({
			from: "24 décembre 2027",
			until: "2 janvier 2028",
		});
		expect(
			absenceMessage({ startsOn: "2027-08-02", endsOn: "2027-08-02" }, "fr", false).values.from,
		).toBe("2 août 2027");
	});

	it("prints the civil day whatever the machine's time zone", () => {
		expect(civilDateText("2027-03-28", "en")).toContain("28");
		expect(civilDateText("2027-12-31", "en")).toContain("31");
	});

	it("writes the first day of a month as an ordinal in French, and only there", () => {
		// 1 January of the next year, as an expiry 13 days after 19 December reads.
		expect(civilDateText("2027-01-01", "fr")).toBe("1er janvier 2027");
		expect(civilDateText("2027-03-01", "fr")).toBe("1er mars 2027");
		expect(civilDateText("2027-08-01", "fr", false)).toBe("1er août");
		expect(civilDateText("2027-10-01", "fr-BE")).toBe("1er octobre 2027");
		expect(civilDateText("2027-06-01", "fr-CH")).toBe("1er juin 2027");
		expect(civilDateText("2027-01-11", "fr")).toBe("11 janvier 2027");
		expect(civilDateText("2027-01-21", "fr")).toBe("21 janvier 2027");
		expect(civilDateText("2027-01-01", "en")).toBe("1 January 2027");
		expect(civilDateText("2027-01-01", "de")).toBe("1. Januar 2027");
	});
});

describe("a day of the dated view in words", () => {
	it("names its weekday, short for the eye and in full for a screen reader", () => {
		expect(dayText("2026-12-21", "fr", "short")).toBe("lun. 21 déc.");
		expect(dayText("2026-12-21", "fr", "long")).toBe("lundi 21 décembre");
		expect(dayText("2027-01-01", "fr", "short")).toBe("ven. 1er janv.");
		expect(dayText("2027-01-01", "fr", "long")).toBe("vendredi 1er janvier");
		expect(dayText("2027-01-01", "en", "long")).toBe("Friday 1 January");
		expect(dayText("2027-01-01", "de", "long")).not.toContain("1er");
	});

	it("writes one time on 24 hours, the end of a day as midnight", () => {
		expect(timeText("09:05", "fr")).toBe("09:05");
		expect(timeText("24:00", "fr")).toBe("00:00");
	});
});

describe("the emergency numbers beside an absence", () => {
	it("gives France the 15, and never an unscheduled care line", () => {
		expect(emergencyNumbersOf("FR")).toContain("15");
		expect(emergencyNumbersOf("FR")).not.toContain("116117");
		expect(emergencyNumbersText("FR", "fr")).toMatch(/^15\b/);
	});

	it("gives every market at least one number", () => {
		for (const country of ["BE", "CH", "DE", "IE", "GB", "IT", "LU", "ES", "CY", "PL"]) {
			expect(emergencyNumbersOf(country).length, country).toBeGreaterThan(0);
		}
	});
});
