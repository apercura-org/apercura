import { describe, expect, it } from "vitest";
import { countryAdapter } from "../country";
import { isCyListingSlug } from "../taxonomy/cy";
import { isEsListingSlug } from "../taxonomy/es";
import {
	CY_DUTY_TIME_ZONE,
	cyDutySlot,
	DUTY_BOARD_DAYS,
	DUTY_MARKETS,
	dutyBoard,
	dutyBoardWindow,
	dutyMarketOf,
	dutySearchKey,
	ES_DUTY_SOURCES,
	hasDutyAhead,
	isDutyCovered,
	isDutyPharmacy,
	isDutyPharmacyListing,
	isDutySearch,
	localDutySlot,
} from "./index";

const at = (iso: string) => Date.parse(iso);
const NICOSIA = CY_DUTY_TIME_ZONE;

/** A slot with a name, as a page reads it. */
const named = (name: string, slot: { startsAt: number; endsAt: number }) => ({ name, ...slot });

describe("the board of a page of pharmacies on duty", () => {
	// Monday 14 December 2026, winter: 13:30 to 22:00 in Nicosia (UTC+2).
	const monday = named("Monday", cyDutySlot("2026-12-14"));
	const tuesday = named("Tuesday", cyDutySlot("2026-12-15"));
	const sunday = named("Sunday", cyDutySlot("2026-12-20"));
	const later = named("Later", cyDutySlot("2026-12-21"));
	const slots = [later, sunday, tuesday, monday];

	it("puts the pharmacy on duty at the instant first, and every day ahead in order", () => {
		const board = dutyBoard(slots, at("2026-12-14T16:00:00Z"), NICOSIA);
		expect(board.today).toBe("2026-12-14");
		expect(board.now.map((slot) => slot.name)).toEqual(["Monday"]);
		expect(board.next.map((slot) => slot.name)).toEqual(["Tuesday"]);
		expect(board.days).toHaveLength(DUTY_BOARD_DAYS);
		expect(board.days.map((day) => day.date)).toEqual([
			"2026-12-14",
			"2026-12-15",
			"2026-12-16",
			"2026-12-17",
			"2026-12-18",
			"2026-12-19",
			"2026-12-20",
		]);
		expect(board.days[0]?.slots.map((slot) => slot.name)).toEqual(["Monday"]);
		expect(board.days[6]?.slots.map((slot) => slot.name)).toEqual(["Sunday"]);
		// The 21st is past the seventh day: not shown.
		expect(board.days.flatMap((day) => day.slots).map((slot) => slot.name)).not.toContain("Later");
	});

	it("says no one is on duty before the duty starts, and when it starts", () => {
		// 10:00 in Nicosia: the ordinary pharmacies are open, the duty starts at 13:30.
		const board = dutyBoard(slots, at("2026-12-14T08:00:00Z"), NICOSIA);
		expect(board.now).toEqual([]);
		expect(board.next.map((slot) => slot.name)).toEqual(["Monday"]);
		expect(board.next[0]?.startsAt).toBe(at("2026-12-14T11:30:00Z"));
	});

	it("drops a duty once it is over, at its end exactly", () => {
		const end = monday.endsAt;
		expect(dutyBoard(slots, end - 1, NICOSIA).now.map((slot) => slot.name)).toEqual(["Monday"]);
		const after = dutyBoard(slots, end, NICOSIA);
		expect(after.now).toEqual([]);
		expect(after.days[0]?.slots).toEqual([]);
		expect(after.next.map((slot) => slot.name)).toEqual(["Tuesday"]);
	});

	it("keeps a night duty past midnight on now, and on the day it started", () => {
		const night = named("Night", localDutySlot("2026-12-14", 20 * 60, 32 * 60, "night", NICOSIA));
		// 23:30 on the 14th: on now, and the 14th's.
		const evening = dutyBoard([night], at("2026-12-14T21:30:00Z"), NICOSIA);
		expect(evening.now.map((slot) => slot.name)).toEqual(["Night"]);
		expect(evening.days[0]?.slots.map((slot) => slot.name)).toEqual(["Night"]);
		// 02:00 on the 15th: still on now; the day it started is no longer shown.
		const small = dutyBoard([night], at("2026-12-15T00:00:00Z"), NICOSIA);
		expect(small.today).toBe("2026-12-15");
		expect(small.now.map((slot) => slot.name)).toEqual(["Night"]);
		expect(small.days.flatMap((day) => day.slots)).toEqual([]);
		expect(small.next).toEqual([]);
	});

	it("lists every slot starting at the next time", () => {
		const a = named("A", cyDutySlot("2026-12-15"));
		const b = named("B", cyDutySlot("2026-12-15"));
		const board = dutyBoard([b, a, sunday], at("2026-12-14T23:00:00Z"), NICOSIA);
		expect(board.next.map((slot) => slot.name).sort()).toEqual(["A", "B"]);
	});

	it("counts days through the end of daylight saving time", () => {
		// Europe/Nicosia goes back from 04:00 to 03:00 on Sunday 25 October 2026.
		const saturday = named("Saturday", cyDutySlot("2026-10-24"));
		const night = named("Night", localDutySlot("2026-10-24", 22 * 60, 33 * 60, "night", NICOSIA));
		const sundayOct = named("Sunday", cyDutySlot("2026-10-25"));
		// 22:00 to 09:00 across the change is 12 hours, not 11.
		expect(night.endsAt - night.startsAt).toBe(12 * 3_600_000);
		// 03:30 local, the hour that occurs twice (00:30 and 01:30 UTC): the night duty is on.
		for (const instant of ["2026-10-25T00:30:00Z", "2026-10-25T01:30:00Z"]) {
			const board = dutyBoard([saturday, night, sundayOct], at(instant), NICOSIA);
			expect(board.today).toBe("2026-10-25");
			expect(board.now.map((slot) => slot.name)).toEqual(["Night"]);
			expect(board.days[0]?.slots.map((slot) => slot.name)).toEqual(["Sunday"]);
			expect(board.days[1]?.date).toBe("2026-10-26");
		}
		// Sunday's duty starts at 08:00 local, UTC+2 since the change.
		expect(sundayOct.startsAt).toBe(at("2026-10-25T06:00:00Z"));
	});

	it("counts days through the start of daylight saving time", () => {
		// Europe/Nicosia goes forward from 03:00 to 04:00 on Sunday 29 March 2026.
		const night = named("Night", localDutySlot("2026-03-28", 22 * 60, 33 * 60, "night", NICOSIA));
		expect(night.endsAt - night.startsAt).toBe(10 * 3_600_000);
		// 23:30 on the 28th (UTC+2), then 04:30 on the 29th (UTC+3).
		const before = dutyBoard([night], at("2026-03-28T21:30:00Z"), NICOSIA);
		expect(before.today).toBe("2026-03-28");
		expect(before.days[0]?.slots.map((slot) => slot.name)).toEqual(["Night"]);
		const after = dutyBoard([night], at("2026-03-29T01:30:00Z"), NICOSIA);
		expect(after.today).toBe("2026-03-29");
		expect(after.now.map((slot) => slot.name)).toEqual(["Night"]);
		expect(after.days.map((day) => day.date).slice(0, 2)).toEqual(["2026-03-29", "2026-03-30"]);
	});

	it("reads its slots from the day before to the last day shown", () => {
		const window = dutyBoardWindow(at("2026-12-14T16:00:00Z"), NICOSIA);
		expect(window.firstDay).toBe("2026-12-13");
		expect(window.lastDay).toBe("2026-12-20");
		expect(new Date(window.from).toISOString()).toBe("2026-12-12T22:00:00.000Z");
		expect(new Date(window.to).toISOString()).toBe("2026-12-20T22:00:00.000Z");
	});

	it("is indexed only with a duty on now or on a day shown", () => {
		expect(hasDutyAhead(slots, at("2026-12-14T16:00:00Z"), NICOSIA)).toBe(true);
		// Before Sunday's duty starts, a week ahead: the only slot left is on the 21st.
		expect(hasDutyAhead([later], at("2026-12-14T08:00:00Z"), NICOSIA)).toBe(false);
		expect(hasDutyAhead([later], at("2026-12-15T08:00:00Z"), NICOSIA)).toBe(true);
		expect(hasDutyAhead([monday], monday.endsAt, NICOSIA)).toBe(false);
		expect(hasDutyAhead([], at("2026-12-14T16:00:00Z"), NICOSIA)).toBe(false);
	});
});

describe("the markets with a rota", () => {
	it("each name a rota their registry lists, a pharmacy and its listing", () => {
		for (const [country, market] of Object.entries(DUTY_MARKETS)) {
			const adapter = countryAdapter(country);
			for (const source of market.sources) {
				const registry = adapter.registries.find((entry) => entry.id === source);
				expect(registry?.provides, source).toContain("duty");
				expect(registry?.attribution, source).toBeTruthy();
			}
			expect(adapter.timeZones).toContain(market.timeZone);
			expect(market.emergencyNumbers[0]).toBe("112");
		}
		expect(isCyListingSlug("farmakeia")).toBe(true);
		expect(isEsListingSlug("farmacias")).toBe(true);
	});

	it("tells a market's pharmacies and listings from the others", () => {
		expect(dutyMarketOf("cy")?.sources).toEqual(["cy-diimereyonta"]);
		expect(dutyMarketOf("FR")).toBeNull();
		expect(isDutyPharmacy("CY", "CY_PHARMACY")).toBe(true);
		expect(isDutyPharmacy("CY", "CY_HOSPITAL")).toBe(false);
		expect(isDutyPharmacy("FR", "CY_PHARMACY")).toBe(false);
		expect(isDutyPharmacyListing("CY", "farmakeia")).toBe(true);
		expect(isDutyPharmacyListing("CY", "nosokomeia")).toBe(false);
		expect(isDutyPharmacyListing("FR", "pharmacies")).toBe(false);
		expect(isDutyPharmacyListing("IT", "farmacie")).toBe(true);
		expect(isDutyPharmacy("ES", "ES_PHARMACY")).toBe(true);
		expect(isDutyPharmacyListing("ES", "farmacias")).toBe(true);
	});

	it("covers Spain where a rota is only: its provinces", () => {
		expect(dutyMarketOf("ES")?.sources).toEqual(Object.keys(ES_DUTY_SOURCES));
		expect(dutyMarketOf("ES")?.departments).toEqual(["28", "31", "12", "50"]);
		expect(isDutyCovered("ES", "28")).toBe(true);
		expect(isDutyCovered("ES", "50")).toBe(true);
		expect(isDutyCovered("ES", "46")).toBe(false);
		expect(isDutyCovered("ES", null)).toBe(false);
		// Cyprus's rota covers the whole country; no market, no rota.
		expect(isDutyCovered("CY", "4")).toBe(true);
		expect(isDutyCovered("CY", null)).toBe(true);
		expect(isDutyCovered("FR", "75")).toBe(false);
		// Italy's: Friuli Venezia Giulia's four provinces and Florence's metropolitan city.
		expect(dutyMarketOf("IT")?.departments).toEqual(["030", "031", "032", "093", "248"]);
		expect(isDutyCovered("IT", "248")).toBe(true);
		expect(isDutyCovered("IT", "258")).toBe(false);
	});
});

describe("a search for a pharmacy on duty", () => {
	it("reads the words people use, whatever the case, accents and hyphens", () => {
		for (const query of [
			"pharmacie de garde",
			"Pharmacie  de GARDE",
			"pharmacie-de-garde",
			"farmacia di turno",
			"Farmacias de guardia",
			"Notdienstapotheke",
			"Apotheken-Notdienst",
			"on-duty pharmacy",
			"Pharmacy on duty",
			"Εφημερεύοντα φαρμακεία",
			"διημερευον φαρμακειο",
			"διανυκτερεύον φαρμακείο",
		]) {
			expect(isDutySearch(query), query).toBe(true);
		}
	});

	it("never reads a pharmacy, a place or a longer query as one", () => {
		for (const query of ["pharmacie", "φαρμακείο", "pharmacie de garde Lyon", "garde", "", null]) {
			expect(isDutySearch(query), String(query)).toBe(false);
		}
		expect(dutySearchKey("  Εφημερεύον  Φαρμακείο ")).toBe("εφημερευον φαρμακειο");
	});
});
