import { describe, expect, it } from "vitest";
import { addLocalDays } from "~/lib/slot-format";
import { bookingLinkQuery, parseBookingPreselection, windowStartFor } from "./preselection";

const CALENDAR = "c14945b6-610a-43a0-b85e-ac411c3d750a";
const TYPE = "87e5bfdf-3395-4ee9-b98b-54c3890dbc42";

describe("a booking link's preselection", () => {
	it("round-trips a calendar, a reason and a time", () => {
		const startsAt = new Date("2026-12-15T08:30:00.000Z");
		const query = bookingLinkQuery({ calendarId: CALENDAR, typeId: TYPE, startsAt });
		expect(query).toBe(
			`?rdv=1&agenda=${CALENDAR}&motif=${TYPE}&creneau=2026-12-15T08%3A30%3A00.000Z`,
		);
		expect(parseBookingPreselection(query)).toEqual({
			calendarId: CALENDAR,
			typeId: TYPE,
			slotMs: startsAt.getTime(),
		});
	});

	it("opens the panel on a calendar alone, or a calendar and a reason", () => {
		expect(bookingLinkQuery({ calendarId: CALENDAR })).toBe(`?rdv=1&agenda=${CALENDAR}`);
		expect(parseBookingPreselection(`?rdv=1&agenda=${CALENDAR}&motif=${TYPE}`)).toEqual({
			calendarId: CALENDAR,
			typeId: TYPE,
			slotMs: null,
		});
	});

	it("ignores what is not a calendar id, a reason id or a UTC instant", () => {
		expect(parseBookingPreselection("?rdv=1")).toBeNull();
		expect(parseBookingPreselection("?rdv=1&agenda=1%20OR%201=1")).toBeNull();
		expect(parseBookingPreselection(`?agenda=${CALENDAR}&motif=x`)).toEqual({
			calendarId: CALENDAR,
			typeId: null,
			slotMs: null,
		});
		// A time without its reason means nothing; a local time or a date alone is not an instant.
		expect(parseBookingPreselection(`?agenda=${CALENDAR}&creneau=2026-12-15T08:30:00Z`)).toEqual({
			calendarId: CALENDAR,
			typeId: null,
			slotMs: null,
		});
		for (const value of ["2026-12-15T08:30:00", "2026-12-15", "tomorrow", "2026-13-45T99:99Z"]) {
			expect(
				parseBookingPreselection(`?agenda=${CALENDAR}&motif=${TYPE}&creneau=${value}`)?.slotMs,
			).toBeNull();
		}
	});

	it("finds the 14-day window of the grid that holds the time", () => {
		const today = "2026-12-14";
		expect(windowStartFor(today, "2026-12-14", 14, addLocalDays)).toBe("2026-12-14");
		expect(windowStartFor(today, "2026-12-27", 14, addLocalDays)).toBe("2026-12-14");
		expect(windowStartFor(today, "2026-12-28", 14, addLocalDays)).toBe("2026-12-28");
		expect(windowStartFor(today, "2027-01-30", 14, addLocalDays)).toBe("2027-01-25");
		// A past day, or one more than a year ahead, opens on today.
		expect(windowStartFor(today, "2026-12-01", 14, addLocalDays)).toBe(today);
		expect(windowStartFor(today, "2028-01-01", 14, addLocalDays)).toBe(today);
	});
});
