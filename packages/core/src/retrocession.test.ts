import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	computeRetrocession,
	FULL_SHARE_BPS,
	parseAmountCents,
	parseDays,
	parseShareBps,
	RETROCESSION_LIMITS,
	splitFees,
} from "./retrocession";

const cents = fc.integer({ min: 0, max: RETROCESSION_LIMITS.amountCents });
const share = fc.integer({ min: 0, max: FULL_SHARE_BPS });
const days = fc.integer({ min: 0, max: RETROCESSION_LIMITS.days });

describe("splitFees", () => {
	it("rounds the locum's share half up and gives the owner the rest", () => {
		// 803.8875 euros.
		expect(splitFees(123_675, 6_500)).toEqual({
			totalCents: 123_675,
			locumCents: 80_389,
			ownerCents: 43_286,
		});
		// Exactly half a cent goes up; just under half goes down.
		expect(splitFees(1, 5_000).locumCents).toBe(1);
		expect(splitFees(3, 5_000).locumCents).toBe(2);
		expect(splitFees(1, 4_999).locumCents).toBe(0);
	});

	it("handles nothing, 0 % and 100 %", () => {
		expect(splitFees(0, 6_500)).toEqual({ totalCents: 0, locumCents: 0, ownerCents: 0 });
		expect(splitFees(99_999, 0)).toEqual({ totalCents: 99_999, locumCents: 0, ownerCents: 99_999 });
		expect(splitFees(99_999, FULL_SHARE_BPS)).toEqual({
			totalCents: 99_999,
			locumCents: 99_999,
			ownerCents: 0,
		});
	});

	it("stays exact where the product leaves the safe integers", () => {
		// In floating point, the product would be rounded before the division.
		expect(splitFees(Number.MAX_SAFE_INTEGER, 5_000)).toEqual({
			totalCents: 9_007_199_254_740_991,
			locumCents: 4_503_599_627_370_496,
			ownerCents: 4_503_599_627_370_495,
		});
	});

	it("refuses what is no amount or no share", () => {
		for (const total of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
			expect(() => splitFees(total, 5_000)).toThrow(RangeError);
		}
		for (const bps of [-1, 0.5, FULL_SHARE_BPS + 1, Number.NaN]) {
			expect(() => splitFees(100, bps)).toThrow(RangeError);
		}
	});
});

describe("computeRetrocession", () => {
	it("rounds once, on the total of the period, not line by line", () => {
		// Three days of 0.01 at 50 %: 0.02 on the total, where line by line would give 0.03.
		const result = computeRetrocession({ feeLinesCents: [1, 1, 1], locumShareBps: 5_000 });
		expect(result.fees).toEqual({ totalCents: 3, locumCents: 2, ownerCents: 1 });
		expect(result).toMatchObject({ travel: null, daily: null, total: result.fees });
	});

	it("counts travel allowances apart, with their own share", () => {
		const result = computeRetrocession({
			feeLinesCents: [100_000],
			locumShareBps: 6_000,
			travel: { totalCents: 5_400, locumShareBps: FULL_SHARE_BPS },
		});
		expect(result.travel).toEqual({ totalCents: 5_400, locumCents: 5_400, ownerCents: 0 });
		expect(result.total).toEqual({ totalCents: 105_400, locumCents: 65_400, ownerCents: 40_000 });
	});

	it("moves the fixed daily amount from one party to the other, never into the total", () => {
		const base = { feeLinesCents: [100_000], locumShareBps: 6_000 };
		const daily = { amountCents: 2_000, days: 5 };
		expect(computeRetrocession({ ...base, daily: { ...daily, paidTo: "owner" } }).total).toEqual({
			totalCents: 100_000,
			locumCents: 50_000,
			ownerCents: 50_000,
		});
		expect(computeRetrocession({ ...base, daily: { ...daily, paidTo: "locum" } }).total).toEqual({
			totalCents: 100_000,
			locumCents: 70_000,
			ownerCents: 30_000,
		});
	});

	it("leaves a party owing when the fixed amount exceeds its shares", () => {
		const { total } = computeRetrocession({
			feeLinesCents: [10_000],
			locumShareBps: 5_000,
			daily: { amountCents: 8_000, days: 1, paidTo: "owner" },
		});
		expect(total).toEqual({ totalCents: 10_000, locumCents: -3_000, ownerCents: 13_000 });
	});

	it("gives nothing to nobody without fees", () => {
		expect(computeRetrocession({ feeLinesCents: [], locumShareBps: 5_000 }).total).toEqual({
			totalCents: 0,
			locumCents: 0,
			ownerCents: 0,
		});
	});

	it("refuses inputs out of the limits", () => {
		const input = { feeLinesCents: [100], locumShareBps: 5_000 };
		const over = RETROCESSION_LIMITS.amountCents + 1;
		const manyLines = Array.from({ length: RETROCESSION_LIMITS.days + 1 }, () => 1);
		for (const wrong of [
			{ ...input, feeLinesCents: [-1] },
			{ ...input, feeLinesCents: [over] },
			{ ...input, feeLinesCents: manyLines },
			{ ...input, travel: { totalCents: over, locumShareBps: 0 } },
			{ ...input, daily: { amountCents: over, days: 1, paidTo: "owner" as const } },
			{ ...input, daily: { amountCents: 1, days: 367, paidTo: "owner" as const } },
		]) {
			expect(() => computeRetrocession(wrong)).toThrow(RangeError);
		}
	});

	it("always gives two amounts that add up to the total, to the cent", () => {
		fc.assert(
			fc.property(
				fc.array(cents, { maxLength: RETROCESSION_LIMITS.days }),
				share,
				fc.option(fc.record({ totalCents: cents, locumShareBps: share }), { nil: undefined }),
				fc.option(
					fc.record({
						amountCents: cents,
						days,
						paidTo: fc.constantFrom("locum" as const, "owner" as const),
					}),
					{ nil: undefined },
				),
				(feeLinesCents, locumShareBps, travel, daily) => {
					const result = computeRetrocession({ feeLinesCents, locumShareBps, travel, daily });
					for (const split of [result.fees, result.travel, result.total]) {
						if (!split) continue;
						expect(split.locumCents + split.ownerCents).toBe(split.totalCents);
						expect(Number.isSafeInteger(split.locumCents)).toBe(true);
					}
				},
			),
		);
	});
});

describe("parseAmountCents", () => {
	it.each([
		["1234,56", 123_456],
		["1234.56", 123_456],
		["1 234,56", 123_456],
		["1 234,56 €", 123_456],
		["1 234 567", 123_456_700],
		// The no-break and narrow no-break spaces of a figure copied from a document.
		["1\u00a0234,56\u00a0€", 123_456],
		["1\u202f234,56\u202f€", 123_456],
		["  80 ", 8_000],
		["80€", 8_000],
		["0", 0],
		["0,5", 50],
		["0,05", 5],
		["1,15", 115],
		["4,35", 435],
	])("reads %j", (text, value) => {
		expect(parseAmountCents(text)).toEqual({ ok: true, value });
	});

	it.each([
		"abc",
		"-5",
		"1,234",
		"1.234",
		"1.234,56",
		"1,2,3",
		"12 34",
		"1e3",
		",5",
		"5,",
		"€",
		"80 %",
	])("refuses %j", (text) => {
		expect(parseAmountCents(text)).toEqual({ ok: false, reason: "invalid" });
	});

	it("tells an empty field and an amount too large apart", () => {
		expect(parseAmountCents("  ")).toEqual({ ok: false, reason: "empty" });
		expect(parseAmountCents("10 000 000")).toEqual({ ok: true, value: 1_000_000_000 });
		expect(parseAmountCents("10 000 000,01")).toEqual({ ok: false, reason: "too_large" });
		expect(parseAmountCents("9".repeat(400))).toEqual({ ok: false, reason: "too_large" });
	});
});

describe("parseShareBps", () => {
	it.each([
		["0", 0],
		["65", 6_500],
		["72,5", 7_250],
		["33.33 %", 3_333],
		["100", FULL_SHARE_BPS],
	])("reads %j", (text, value) => {
		expect(parseShareBps(text)).toEqual({ ok: true, value });
	});

	it("refuses more than 100 %, a negative share and a third decimal", () => {
		expect(parseShareBps("100,01")).toEqual({ ok: false, reason: "too_large" });
		expect(parseShareBps("-1")).toEqual({ ok: false, reason: "invalid" });
		expect(parseShareBps("33,333")).toEqual({ ok: false, reason: "invalid" });
		expect(parseShareBps("")).toEqual({ ok: false, reason: "empty" });
	});
});

describe("parseDays", () => {
	it("reads whole days of a period only", () => {
		expect(parseDays(" 12 ")).toEqual({ ok: true, value: 12 });
		expect(parseDays("366")).toEqual({ ok: true, value: 366 });
		expect(parseDays("367")).toEqual({ ok: false, reason: "too_large" });
		for (const text of ["0", "1,5", "-2", "two"]) {
			expect(parseDays(text)).toEqual({ ok: false, reason: "invalid" });
		}
		expect(parseDays("")).toEqual({ ok: false, reason: "empty" });
	});
});
