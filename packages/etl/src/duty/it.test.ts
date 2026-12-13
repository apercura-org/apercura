import { dutyWindow } from "@apercura/core/duty";
import { describe, expect, it } from "vitest";
import {
	firenzeDutyGeojson,
	fvgDutyJson,
	IT_DUTY_PERSON,
	IT_FVG_DUTY,
} from "../../fixtures/generate-it";
import { itDutyPhone, itDutySlot, itDutyStreet, itDutyStreetKey } from "./it";
import {
	itFirenzeDutyDate,
	itFirenzeDutyHours,
	normalizeItFirenzeDuty,
	readItFirenzeDutyFile,
} from "./it-firenze";
import {
	IT_FVG_DUTY_LIMIT,
	itFvgDutyPeriods,
	itFvgDutyTime,
	normalizeItFvgDuty,
	readItFvgDutyAnswer,
} from "./it-fvg";

/** 14 December 2026 in Rome: the window runs from the 13th to the 28th. */
const WINDOW = dutyWindow(Date.parse("2026-12-14T10:00:00Z"), "Europe/Rome");
const iso = (at: number) => new Date(at).toISOString();
const json = (value: unknown) => Buffer.from(JSON.stringify(value));

describe("Italy's rotas: streets and telephones", () => {
	it("keys a rota's street and the ministry's address alike", () => {
		expect(itDutyStreetKey("Via della Prova 17R")).toBe("PROVA|17");
		expect(itDutyStreetKey("Via della Prova, 17/r")).toBe("PROVA|17");
		expect(itDutyStreetKey("VIA PROVA 17")).toBe("PROVA|17");
		// What a rota or the ministry adds after the number: the hamlet or the town.
		expect(itDutyStreetKey("Viale Capricorno 10 - Grado (Pineta)")).toBe(
			itDutyStreetKey("Viale Capricorno, 10"),
		);
		expect(itDutyStreetKey("Via Martiri Garibaldini, 3, Caneva di Sacile")).toBe(
			itDutyStreetKey("Piazza Martiri Garibaldini 3"),
		);
		expect(itDutyStreetKey("Via Plebiscito 50-52")).toBe(itDutyStreetKey("Via Plebiscito, 50/52"));
		// Another number, or none: never the same.
		expect(itDutyStreetKey("Via Grap 21")).not.toBe(itDutyStreetKey("Via Grap, 22"));
		expect(itDutyStreetKey("Piazza della Stazione")).toBe("");
	});

	it("prints a rota's street as the ministry's are", () => {
		expect(itDutyStreet("Via.J.F. Kennedy 34 - Grado")).toBe("Via J.F. Kennedy 34");
		expect(itDutyStreet("VIA DELLA PROVA 17R")).toMatch(/^Via della Prova 17R$/i);
		expect(itDutyStreet("  ")).toBeNull();
	});

	it("keeps a pharmacy's line, never a mobile number", () => {
		expect(itDutyPhone("0432 990001")).toEqual({ phone: "+390432990001", left: null });
		expect(itDutyPhone("333 9900002")).toEqual({ phone: null, left: "mobile" });
		expect(itDutyPhone("12")).toEqual({ phone: null, left: "invalid" });
		expect(itDutyPhone("")).toEqual({ phone: null, left: null });
	});

	it("makes slots in Rome's time", () => {
		const day = itDutySlot("2026-12-14", 9 * 60, 20 * 60);
		expect(day && [iso(day.startsAt), iso(day.endsAt), day.kind]).toEqual([
			"2026-12-14T08:00:00.000Z",
			"2026-12-14T19:00:00.000Z",
			"day",
		]);
		expect(itDutySlot("2026-12-19", 0, 24 * 60)?.kind).toBe("weekend");
		expect(itDutySlot("2026-12-14", 20 * 60, 9 * 60)?.kind).toBe("night");
	});
});

describe("Friuli Venezia Giulia's rota", () => {
	it("reads the fields read only, never the sign, the company name or the authority", () => {
		const read = readItFvgDutyAnswer(json(fvgDutyJson()));
		expect(read).toHaveLength(3);
		expect(JSON.stringify(read)).not.toContain(IT_DUTY_PERSON);
		expect(JSON.stringify(read)).not.toContain("ASU");
		expect(Object.keys(read[0]?.fields ?? {})).toEqual(
			expect.arrayContaining(["id", "municipality", "town", "street", "phone", "orari_1_tipo"]),
		);
		expect(() => readItFvgDutyAnswer(json({ rows: [] }))).toThrow(/no array/);
		expect(() => readItFvgDutyAnswer(json([{ nome: "x" }]))).toThrow(/no field/);
		const full = Array.from({ length: IT_FVG_DUTY_LIMIT }, () => fvgDutyJson()[0]);
		expect(() => readItFvgDutyAnswer(json(full))).toThrow(/a page is missing/);
	});

	it("reads local times, a day's end at 23:59 as midnight, and joins a night", () => {
		expect(itFvgDutyTime("2026-12-14T19:30:00.000")).toEqual({ date: "2026-12-14", minutes: 1170 });
		expect(itFvgDutyTime("14/12/2026 19:30")).toBeNull();
		const [night] = readItFvgDutyAnswer(json(fvgDutyJson()));
		expect(itFvgDutyPeriods(night?.fields ?? {})).toEqual([
			{ date: "2026-12-14", start: 1170, end: 1440 + 510 },
		]);
		// A period on duty that cannot be read.
		expect(
			itFvgDutyPeriods({ orari_0_da: "2026-12-14T19:30", orari_0_a: "", orari_0_tipo: "turno" }),
		).toBeNull();
	});

	it("makes a slot of each pharmacy's duty, none of its own hours", () => {
		const normalized = normalizeItFvgDuty(
			{ records: readItFvgDutyAnswer(json(fvgDutyJson())) },
			WINDOW,
		);
		expect(normalized.quarantined).toEqual([]);
		expect(normalized.skipped).toEqual({ "not on duty": 1 });
		expect(
			normalized.slots.map((slot) => [slot.sourceKey, iso(slot.startsAt), iso(slot.endsAt)]),
		).toEqual([
			[IT_FVG_DUTY.night, "2026-12-14T18:30:00.000Z", "2026-12-15T07:30:00.000Z"],
			[IT_FVG_DUTY.lunch, "2026-12-15T11:30:00.000Z", "2026-12-15T14:00:00.000Z"],
		]);
		const [night, lunch] = normalized.slots;
		expect(night).toMatchObject({
			officialId: null,
			placeCode: "030129",
			town: "Udine",
			street: "Via Fittizia 12",
			name: "Farmacia Via Fittizia 12, Udine",
			phone: "+390432990001",
			kind: "night",
		});
		expect(lunch?.phone).toBeNull();
		expect(normalized.counters.mobilePhones).toBe(1);
	});
});

describe("Florence's rota", () => {
	it("reads the street, the number, the date and the hours, never the name", () => {
		const read = readItFirenzeDutyFile(json(firenzeDutyGeojson()));
		expect(read).toHaveLength(3);
		expect(Object.keys(read[0]?.fields ?? {}).sort()).toEqual(
			["date", "hours", "number", "street", "suffix"].sort(),
		);
		expect(JSON.stringify(read)).not.toContain(IT_DUTY_PERSON);
		expect(() => readItFirenzeDutyFile(json([]))).toThrow(/FeatureCollection/);
	});

	it("reads its dates and hours", () => {
		expect(itFirenzeDutyDate("13-12-2026")).toBe("2026-12-13");
		expect(itFirenzeDutyDate("31-02-2026")).toBeNull();
		expect(itFirenzeDutyHours("H24")).toEqual([{ start: 0, end: 1440 }]);
		expect(itFirenzeDutyHours("9.00/20.00")).toEqual([{ start: 540, end: 1200 }]);
		expect(itFirenzeDutyHours("20.00/9.00")).toEqual([{ start: 1200, end: 540 + 1440 }]);
		expect(itFirenzeDutyHours("9.00/13.00 - 15.30/20.00")).toEqual([
			{ start: 540, end: 780 },
			{ start: 930, end: 1200 },
		]);
		expect(itFirenzeDutyHours("chiuso")).toBeNull();
	});

	it("makes a slot of each pharmacy in the city, keyed by its address", () => {
		const records = readItFirenzeDutyFile(
			json({
				...firenzeDutyGeojson(),
				features: [
					...(firenzeDutyGeojson() as { features: object[] }).features,
					{ type: "Feature", properties: { VIA: "Via Ignota", NCIVICO: "1", ORARIO_TURNO: "?" } },
				],
			}),
		);
		const normalized = normalizeItFirenzeDuty({ records }, WINDOW);
		expect(normalized.slots).toHaveLength(3);
		expect(normalized.quarantined.map((item) => item.reason)).toEqual(["no date"]);
		const [all] = normalized.slots;
		expect(all).toMatchObject({
			sourceKey: "PROVA|17",
			placeCode: "048017",
			town: "Firenze",
			name: "Farmacia Via della Prova 17R, Firenze",
			phone: null,
		});
		expect(all && [iso(all.startsAt), iso(all.endsAt)]).toEqual([
			"2026-12-13T23:00:00.000Z",
			"2026-12-14T23:00:00.000Z",
		]);
	});
});
