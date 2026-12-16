import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { fitsCap, periodAt, totalCents, type UsageRate, usageCents } from "./index";

/** Synthetic prices, none of which is the platform's. */
const flat = (unitAmount: string): UsageRate => ({
	mode: "graduated",
	tiers: [{ upTo: null, unitAmount, flatAmount: "0" }],
});
const included: UsageRate = {
	mode: "graduated",
	tiers: [
		{ upTo: 100, unitAmount: "0", flatAmount: "0" },
		{ upTo: null, unitAmount: "15", flatAmount: "0" },
	],
};

describe("what usage costs", () => {
	it("multiplies a price without steps, and rounds the line to the cent as Stripe does", () => {
		expect(usageCents(flat("12"), 3)).toBe(36);
		expect(usageCents(flat("7.5"), 1)).toBe(8);
		expect(usageCents(flat("7.5"), 2)).toBe(15);
		expect(usageCents(flat("0.0001"), 4_999)).toBe(0);
		expect(usageCents(flat("12"), 0)).toBe(0);
	});

	it("charges each unit at its own step", () => {
		expect(usageCents(included, 100)).toBe(0);
		expect(usageCents(included, 101)).toBe(15);
		const steps: UsageRate = {
			mode: "graduated",
			tiers: [
				{ upTo: 10, unitAmount: "20", flatAmount: "100" },
				{ upTo: 20, unitAmount: "10", flatAmount: "0" },
				{ upTo: null, unitAmount: "5", flatAmount: "50" },
			],
		};
		expect(usageCents(steps, 10)).toBe(300);
		expect(usageCents(steps, 20)).toBe(400);
		expect(usageCents(steps, 22)).toBe(460);
	});

	it("charges every unit at the step the total falls in", () => {
		const volume: UsageRate = {
			mode: "volume",
			tiers: [
				{ upTo: 10, unitAmount: "20", flatAmount: "0" },
				{ upTo: null, unitAmount: "10", flatAmount: "5" },
			],
		};
		expect(usageCents(volume, 10)).toBe(200);
		expect(usageCents(volume, 11)).toBe(115);
	});

	it("refuses an amount it cannot read rather than billing a wrong one", () => {
		expect(() => usageCents(flat("12,5"), 1)).toThrow(/Not an amount/);
		expect(() => usageCents(flat("-1"), 1)).toThrow(/Not an amount/);
	});

	it("is exact whatever the quantity, and never goes down with steps of their own", () => {
		fc.assert(
			fc.property(fc.integer({ min: 0, max: 100_000 }), (quantity) => {
				expect(usageCents(flat("3"), quantity)).toBe(3 * quantity);
				expect(usageCents(included, quantity + 1)).toBeGreaterThanOrEqual(
					usageCents(included, quantity),
				);
			}),
		);
	});
});

describe("the spending cap", () => {
	const rates = { voice_minute: flat("15"), sms: flat("8") };

	it("adds up every kind, and counts a kind without a price as included", () => {
		expect(totalCents(rates, { voice_minute: 2, sms: 1 })).toBe(38);
		expect(totalCents({ sms: flat("8") }, { voice_minute: 50, sms: 1 })).toBe(8);
	});

	it("lets the last unit that fits through, and not the next one", () => {
		const totals = { voice_minute: 2 };
		expect(fitsCap(rates, totals, { kind: "sms", quantity: 1 }, 38)).toBe(true);
		expect(fitsCap(rates, totals, { kind: "sms", quantity: 2 }, 38)).toBe(false);
		expect(fitsCap(rates, totals, { kind: "sms", quantity: 1_000 }, null)).toBe(true);
	});

	it("keeps the included units at a cap of zero, or one lowered under what was spent", () => {
		expect(
			fitsCap({ voice_minute: included }, {}, { kind: "voice_minute", quantity: 100 }, 0),
		).toBe(true);
		expect(
			fitsCap({ voice_minute: included }, {}, { kind: "voice_minute", quantity: 101 }, 0),
		).toBe(false);
		const both = { voice_minute: included, sms: flat("8") };
		expect(fitsCap(both, { sms: 10 }, { kind: "voice_minute", quantity: 1 }, 50)).toBe(true);
		expect(fitsCap(both, { sms: 10 }, { kind: "sms", quantity: 1 }, 50)).toBe(false);
	});
});

describe("the period", () => {
	const stored = { start: new Date("2027-01-03T10:00:00Z"), end: new Date("2027-02-03T10:00:00Z") };

	it("is the stored one until it ends, then starts where it ended", () => {
		expect(periodAt(stored, stored.end.getTime() - 1)).toEqual(stored);
		expect(periodAt(stored, stored.end.getTime())).toEqual({ start: stored.end, end: null });
	});
});
