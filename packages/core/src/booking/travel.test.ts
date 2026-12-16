import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MAX_TRAVEL_MIN } from "./home-visit";
import { occupancy, type TravelRange, travelConflict } from "./occupancy";
import { computeSlots } from "./slots";
import { makeInput, makeRule, makeSettings, makeType, utc } from "./test-helpers";
import {
	distanceConflict,
	distanceTravelMin,
	routeTravelMin,
	straightDistanceKm,
	type TravelPoint,
} from "./travel";
import type { BusyInterval } from "./types";

const MINUTE = 60_000;
const LYON: TravelPoint = { latitude: 45.758, longitude: 4.835 };
const VILLEURBANNE: TravelPoint = { latitude: 45.772, longitude: 4.89 };

const pointArb: fc.Arbitrary<TravelPoint> = fc.record({
	latitude: fc.double({ min: 41, max: 51, noNaN: true }),
	longitude: fc.double({ min: -5, max: 9, noNaN: true }),
});

describe("distanceTravelMin", () => {
	it("measures the straight line, the detour and the speed", () => {
		expect(straightDistanceKm(LYON, VILLEURBANNE)).toBeCloseTo(4.54, 1);
		// 4.5 km × 1.3 at 25 km/h is 14 min, at 50 km/h 7 min, both rounded up to 5.
		expect(distanceTravelMin(LYON, VILLEURBANNE, "town")).toBe(15);
		expect(distanceTravelMin(LYON, VILLEURBANNE, "country")).toBe(10);
	});

	it("leaves the floor within one commune, and above a short distance", () => {
		expect(distanceTravelMin(LYON, LYON, "town")).toBe(0);
		expect(distanceTravelMin(LYON, LYON, "town", 12)).toBe(12);
		expect(distanceTravelMin(LYON, VILLEURBANNE, "town", 30)).toBe(30);
	});

	it("refuses coordinates and floors that mean nothing", () => {
		expect(() => distanceTravelMin({ latitude: Number.NaN, longitude: 0 }, LYON, "town")).toThrow(
			RangeError,
		);
		expect(() => distanceTravelMin(LYON, LYON, "town", -1)).toThrow(RangeError);
		expect(() => routeTravelMin(-1)).toThrow(RangeError);
	});

	it("rounds a routing server's seconds the same way", () => {
		expect(routeTravelMin(0)).toBe(0);
		expect(routeTravelMin(601)).toBe(15);
		expect(routeTravelMin(60, 10)).toBe(10);
		expect(routeTravelMin(10 * 3600)).toBe(MAX_TRAVEL_MIN);
	});

	it("is symmetric, bounded, never under the floor and slower in town", () => {
		fc.assert(
			fc.property(
				pointArb,
				pointArb,
				fc.integer({ min: 0, max: MAX_TRAVEL_MIN }),
				(from, to, floor) => {
					const town = distanceTravelMin(from, to, "town", floor);
					expect(distanceTravelMin(to, from, "town", floor)).toBe(town);
					expect(town).toBeGreaterThanOrEqual(floor);
					expect(town).toBeLessThanOrEqual(MAX_TRAVEL_MIN);
					expect(town === floor || town % 5 === 0).toBe(true);
					expect(distanceTravelMin(from, to, "country", floor)).toBeLessThanOrEqual(town);
				},
			),
		);
	});
});

const rangeArb: fc.Arbitrary<TravelRange> = fc
	.record({
		start: fc.integer({ min: 0, max: 600 }),
		length: fc.integer({ min: 5, max: 90 }),
		travelMin: fc.constantFrom(0, 0, 10, 15, 30),
	})
	.map(({ start, length, travelMin }) => ({
		fromMs: start * MINUTE,
		untilMs: (start + length + travelMin) * MINUTE,
		travelMin,
	}));
const minutesArb = fc.integer({ min: 0, max: 48 }).map((n) => n * 5);

describe("distanceConflict", () => {
	it("asks for the travel of the direction driven", () => {
		const first = { fromMs: 0, untilMs: 35 * MINUTE, travelMin: 15 };
		const second = { fromMs: 45 * MINUTE, untilMs: 80 * MINUTE, travelMin: 15 };
		// 20 minutes of care, then 25 minutes until the next visit.
		expect(distanceConflict(first, second, { thereMin: 25, backMin: 60 })).toBe(false);
		expect(distanceConflict(first, second, { thereMin: 30, backMin: 0 })).toBe(true);
		expect(distanceConflict(second, first, { thereMin: 60, backMin: 25 })).toBe(false);
	});

	it("only ever refuses more than the fixed rule, and is symmetric", () => {
		fc.assert(
			fc.property(rangeArb, rangeArb, minutesArb, minutesArb, (a, b, thereMin, backMin) => {
				const conflict = distanceConflict(a, b, { thereMin, backMin });
				if (travelConflict(a, b)) {
					expect(conflict).toBe(true);
				}
				expect(distanceConflict(a, b)).toBe(travelConflict(a, b));
				expect(distanceConflict(b, a, { thereMin: backMin, backMin: thereMin })).toBe(conflict);
			}),
		);
	});

	it("accepts for every commune what it accepts for the farthest one", () => {
		fc.assert(
			fc.property(
				rangeArb,
				rangeArb,
				fc.array(fc.tuple(minutesArb, minutesArb), { minLength: 1, maxLength: 6 }),
				(a, b, travels) => {
					const farthest = {
						thereMin: Math.max(...travels.map(([there]) => there)),
						backMin: Math.max(...travels.map(([, back]) => back)),
					};
					if (!distanceConflict(a, b, farthest)) {
						for (const [thereMin, backMin] of travels) {
							expect(distanceConflict(a, b, { thereMin, backMin })).toBe(false);
						}
					}
				},
			),
		);
	});
});

describe("computeSlots with travel from the distance", () => {
	const base = utc("2026-01-05T07:00:00Z");
	const busyArb: fc.Arbitrary<BusyInterval> = fc
		.record({ range: rangeArb, thereMin: minutesArb, backMin: minutesArb, known: fc.boolean() })
		.map(({ range, thereMin, backMin, known }) => ({
			startMs: base + range.fromMs,
			endMs: base + range.untilMs,
			...(range.travelMin > 0 ? { travelMin: range.travelMin } : {}),
			...(known ? { travel: { thereMin, backMin } } : {}),
		}));

	it("offers exactly the starts of the fixed rule that the write check accepts", () => {
		fc.assert(
			fc.property(
				fc.array(busyArb, { maxLength: 6 }),
				fc.constantFrom(0, 15),
				(busy, travelMin) => {
					const type = makeType({ durationMin: 20, travelMin });
					const input = makeInput({
						rules: [makeRule(1, "08:00", "19:00")],
						settings: makeSettings({ stepMin: 5 }),
						type,
						busy,
					});
					const fixed = computeSlots({
						...input,
						busy: busy.map(({ travel: _, ...interval }) => interval),
					});
					const accepted = fixed.filter((start) =>
						busy.every(
							({ startMs, endMs, travelMin: kept = 0, travel }) =>
								!distanceConflict(
									{ ...occupancy(type, start), travelMin },
									{ fromMs: startMs, untilMs: endMs, travelMin: kept },
									travel,
								),
						),
					);
					expect(computeSlots(input)).toEqual(accepted);
				},
			),
			{ numRuns: 200 },
		);
	}, 30_000);
});
