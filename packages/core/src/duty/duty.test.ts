import { CalendarDate } from "@internationalized/date";
import { describe, expect, it } from "vitest";
import { cyprus } from "../country";
import { DUTY_CACHE_TAG_PREFIX, dutyCacheTag, isDutyCacheTag } from "../revalidation";
import {
	CY_DUTY_TIME_ZONE,
	cyDutySeason,
	cyDutySlot,
	DUTY_KINDS,
	dutyAddressKey,
	dutyKindOf,
	dutyRetentionCutoff,
	dutyWindow,
	isDutyKind,
	isOnDuty,
	localDutySlot,
	normalizeDutySlot,
	onDutyAt,
	startsInWindow,
	upcomingDuty,
} from "./index";

const at = (iso: string) => Date.parse(iso);

describe("duty slots", () => {
	it("knows the kinds the table's check allows", () => {
		expect(DUTY_KINDS).toEqual(["night", "weekend", "holiday", "day"]);
		expect(isDutyKind("night")).toBe(true);
		expect(isDutyKind("evening")).toBe(false);
	});

	it("builds a slot from local times, past midnight included", () => {
		const slot = localDutySlot("2026-12-14", 20 * 60, 32 * 60, "night", "Europe/Paris");
		expect(new Date(slot.startsAt).toISOString()).toBe("2026-12-14T19:00:00.000Z");
		expect(new Date(slot.endsAt).toISOString()).toBe("2026-12-15T07:00:00.000Z");
		expect(() => localDutySlot("2026-12-14", 600, 600, "day", "Europe/Paris")).toThrow(RangeError);
		expect(() => localDutySlot("2026-12-14", 600, 3000, "day", "Europe/Paris")).toThrow(RangeError);
		expect(() => localDutySlot("2026-02-30", 600, 700, "day", "Europe/Paris")).toThrow(RangeError);
		expect(() => localDutySlot("2026-12-14", 600, 700, "day", "Mars/Olympus")).toThrow(RangeError);
	});

	it("follows a daylight saving change inside a slot", () => {
		// Cyprus moves to summer time on the last Sunday of March, at 03:00 local time.
		const slot = localDutySlot("2027-03-27", 20 * 60, 32 * 60, "night", CY_DUTY_TIME_ZONE);
		expect((slot.endsAt - slot.startsAt) / 3_600_000).toBe(11);
	});

	it("rejects a slot it cannot trust", () => {
		const start = at("2026-12-14T11:30:00Z");
		expect(
			normalizeDutySlot({ startsAt: start, endsAt: start + 3_600_000, kind: "night" }),
		).toEqual({ startsAt: start, endsAt: start + 3_600_000, kind: "night" });
		expect(normalizeDutySlot({ startsAt: start, endsAt: start, kind: "night" })).toEqual({
			problem: "ends before it starts",
		});
		expect(normalizeDutySlot({ startsAt: Number.NaN, endsAt: start, kind: "night" })).toEqual({
			problem: "invalid time",
		});
		expect(
			normalizeDutySlot({ startsAt: start, endsAt: start + 49 * 3_600_000, kind: "night" }),
		).toEqual({ problem: "too long" });
		expect(normalizeDutySlot({ startsAt: start, endsAt: start + 1, kind: "evening" })).toEqual({
			problem: "unknown kind",
		});
	});

	it("says who is on duty at an instant, the end excluded", () => {
		const a = { id: "a", ...cyDutySlot("2026-12-14") };
		const b = { id: "b", ...cyDutySlot("2026-12-15") };
		const c = {
			id: "c",
			...localDutySlot("2026-12-14", 8 * 60, 23 * 60, "day", CY_DUTY_TIME_ZONE),
		};
		expect(isOnDuty(a, a.startsAt)).toBe(true);
		expect(isOnDuty(a, a.endsAt)).toBe(false);
		expect(isOnDuty(a, a.startsAt - 1)).toBe(false);
		// 18:00 in Nicosia on 14 December: a and c, the one ending last first.
		expect(onDutyAt([a, b, c], at("2026-12-14T16:00:00Z")).map((slot) => slot.id)).toEqual([
			"c",
			"a",
		]);
		expect(onDutyAt([a, b, c], at("2026-12-14T22:30:00Z"))).toEqual([]);
		expect(upcomingDuty([b, c, a], at("2026-12-14T16:00:00Z")).map((slot) => slot.id)).toEqual([
			"c",
			"a",
			"b",
		]);
		expect(upcomingDuty([b, c, a], at("2026-12-14T16:00:00Z"), 1).map((slot) => slot.id)).toEqual([
			"c",
		]);
	});

	it("keeps a window of whole local days, from yesterday to two weeks ahead", () => {
		// 00:30 on 14 December in Nicosia is still 13 December in UTC.
		const window = dutyWindow(at("2026-12-13T22:30:00Z"), CY_DUTY_TIME_ZONE);
		expect(window.firstDay).toBe("2026-12-13");
		expect(window.lastDay).toBe("2026-12-28");
		expect(new Date(window.from).toISOString()).toBe("2026-12-12T22:00:00.000Z");
		expect(new Date(window.to).toISOString()).toBe("2026-12-28T22:00:00.000Z");
		expect(startsInWindow(cyDutySlot("2026-12-13"), window)).toBe(true);
		expect(startsInWindow(cyDutySlot("2026-12-28"), window)).toBe(true);
		expect(startsInWindow(cyDutySlot("2026-12-12"), window)).toBe(false);
		expect(startsInWindow(cyDutySlot("2026-12-29"), window)).toBe(false);
		expect(dutyRetentionCutoff(at("2026-12-14T00:00:00Z"))).toBe(at("2026-12-07T00:00:00Z"));
	});

	it("compares addresses whatever their case, accents and spacing, never their number", () => {
		expect(dutyAddressKey("Οδός  Παραδείγματος 12")).toBe(dutyAddressKey("ΟΔΟΣ ΠΑΡΑΔΕΙΓΜΑΤΟΣ 12"));
		expect(dutyAddressKey("Οδός Παραδείγματος 12")).toBe("ODOS PARADEIGMATOS 12");
		expect(dutyAddressKey("Οδός Παραδείγματος 12")).not.toBe(
			dutyAddressKey("Οδός Παραδείγματος 14"),
		);
		expect(dutyAddressKey("Rue de l'Église 3")).toBe("RUE DE L EGLISE 3");
	});
});

describe("the kind of a duty", () => {
	it("a weekend's on Saturday and Sunday, else a night's past 20:00, else a day's", () => {
		expect(dutyKindOf("2026-12-19", 825)).toBe("weekend");
		expect(dutyKindOf("2026-12-20", 1260)).toBe("weekend");
		expect(dutyKindOf("2026-12-14", 825)).toBe("day");
		expect(dutyKindOf("2026-12-14", 1200)).toBe("day");
		expect(dutyKindOf("2026-12-14", 1260)).toBe("night");
		expect(dutyKindOf(new CalendarDate(2026, 12, 14), 570 + 1440)).toBe("night");
	});
});

describe("Cyprus's duty hours", () => {
	it("tells the decree's periods apart", () => {
		expect(cyDutySeason(new CalendarDate(2027, 4, 30))).toBe("winter");
		expect(cyDutySeason(new CalendarDate(2027, 5, 1))).toBe("summer");
		expect(cyDutySeason(new CalendarDate(2026, 9, 30))).toBe("summer");
		expect(cyDutySeason(new CalendarDate(2026, 10, 1))).toBe("winter");
	});

	const local = (instant: number) =>
		new Intl.DateTimeFormat("en-GB", {
			timeZone: CY_DUTY_TIME_ZONE,
			weekday: "short",
			hour: "2-digit",
			minute: "2-digit",
			hourCycle: "h23",
		}).format(instant);

	it.each([
		// Monday, Wednesday, Saturday and Sunday in winter.
		["2026-12-14", "Mon 13:30", "Mon 22:00", "night"],
		["2026-12-16", "Wed 13:30", "Wed 22:00", "night"],
		["2026-12-19", "Sat 13:30", "Sat 22:00", "weekend"],
		["2026-12-20", "Sun 08:00", "Sun 22:00", "weekend"],
		// The same in summer: until 23:00.
		["2027-05-03", "Mon 13:30", "Mon 23:00", "night"],
		["2027-05-09", "Sun 08:00", "Sun 23:00", "weekend"],
		// The winter notice's holidays keep Sunday's hours, on a weekday or a Saturday.
		["2026-12-24", "Thu 13:30", "Thu 22:00", "night"],
		["2026-12-25", "Fri 08:00", "Fri 22:00", "holiday"],
		["2026-12-26", "Sat 08:00", "Sat 22:00", "holiday"],
		["2027-01-06", "Wed 08:00", "Wed 22:00", "holiday"],
		// Past the notice's validity, no holiday is assumed.
		["2027-10-01", "Fri 13:30", "Fri 22:00", "night"],
	])("puts the pharmacy of %s on duty from %s to %s", (date, start, end, kind) => {
		const slot = cyDutySlot(date);
		expect(local(slot.startsAt)).toBe(start);
		expect(local(slot.endsAt)).toBe(end);
		expect(slot.kind).toBe(kind);
	});

	it.each([
		["2026-12-25", "2026-12-25T06:00:00.000Z", "2026-12-25T20:00:00.000Z"],
		["2026-12-26", "2026-12-26T06:00:00.000Z", "2026-12-26T20:00:00.000Z"],
	])("keeps the pharmacy of the holiday %s on duty from 08:00 to 22:00", (date, start, end) => {
		const slot = cyDutySlot(date);
		expect(new Date(slot.startsAt).toISOString()).toBe(start);
		expect(new Date(slot.endsAt).toISOString()).toBe(end);
		expect(slot.kind).toBe("holiday");
	});

	it("is a registry of the Cypriot market that builds no page", () => {
		const registry = cyprus.registries.find((source) => source.id === "cy-diimereyonta");
		expect(registry?.provides).toEqual(["duty"]);
		expect(registry?.asOf).toBeUndefined();
		expect(registry?.attribution).toBe(
			"Κατάλογος Διημερευόντων Φαρμακείων: Φαρμακευτικές Υπηρεσίες, Υπουργείο Υγείας, CC BY 4.0· με αλλαγές της Apercura",
		);
	});
});

describe("duty cache tags", () => {
	it("names a market's and a place's duty", () => {
		expect(dutyCacheTag("CY")).toBe("duty:cy");
		expect(dutyCacheTag("cy", 12)).toBe("duty:cy:12");
		expect(dutyCacheTag("CY", null)).toBe("duty:cy");
		expect(isDutyCacheTag("duty:cy:12")).toBe(true);
		expect(isDutyCacheTag("place:12")).toBe(false);
		expect(DUTY_CACHE_TAG_PREFIX).toBe("duty:");
	});
});
