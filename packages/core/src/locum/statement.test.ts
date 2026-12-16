import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	isValidSiren,
	LOCUM_PROFESSIONS,
	type LocumDay,
	STATEMENT_DAY_MAX_CENTS,
	STATEMENT_STATUSES,
	type StatementDay,
	type StatementEvent,
	type StatementTerms,
	settleStatement,
	statementAfter,
	statementPeriods,
	USUAL_COLLECTOR,
} from ".";

const day = (over: Partial<StatementDay> = {}): StatementDay => ({
	date: "2026-11-02",
	part: "full",
	feesCents: 50_000,
	travelCents: 0,
	...over,
});
const terms = (over: Partial<StatementTerms> = {}): StatementTerms => ({
	collectedBy: "locum",
	locumShareBps: 7_500,
	travelShareBps: null,
	dailyMinimumCents: null,
	...over,
});

describe("settleStatement", () => {
	it("says who owes whom, whoever collected", () => {
		const days = [day(), day({ date: "2026-11-03" })];
		expect(settleStatement(days, terms())).toMatchObject({
			fees: { totalCents: 100_000, locumCents: 75_000, ownerCents: 25_000 },
			travel: null,
			topUpCents: 0,
			due: { cents: 25_000, from: "locum", to: "practice" },
		});
		expect(settleStatement(days, terms({ collectedBy: "practice" })).due).toEqual({
			cents: 75_000,
			from: "practice",
			to: "locum",
		});
	});

	it("rounds the share once, on the total of the period", () => {
		const days = [1, 2, 3].map((date) => day({ date: `2026-11-0${date}`, feesCents: 1 }));
		// 1.5 cents, half up; line by line it would be 3.
		expect(settleStatement(days, terms({ locumShareBps: 5_000 })).fees.locumCents).toBe(2);
	});

	it("counts travel allowances apart, with their own share", () => {
		const settled = settleStatement(
			[day({ travelCents: 2_000 })],
			terms({ travelShareBps: 10_000 }),
		);
		expect(settled.travel).toEqual({ totalCents: 2_000, locumCents: 2_000, ownerCents: 0 });
		expect(settled.due).toEqual({ cents: 12_500, from: "locum", to: "practice" });
		expect(() => settleStatement([day({ travelCents: 1 })], terms())).toThrow(RangeError);
	});

	it("guarantees the daily amount day by day, half of it for half a day", () => {
		const days = [
			day({ date: "2026-11-02", feesCents: 100_000 }),
			day({ date: "2026-11-03", feesCents: 20_000 }),
			day({ date: "2026-11-04", feesCents: 0, part: "morning" }),
		];
		const settled = settleStatement(days, terms({ dailyMinimumCents: 30_000 }));
		// 75,000 + 30,000 (not 15,000) + 15,000: the good day does not pay for the poor ones.
		expect(settled.topUpCents).toBe(30_000);
		expect(settled.total.locumCents).toBe(120_000);
	});

	it("pays the daily amount alone when no share was agreed", () => {
		const settled = settleStatement(
			[day(), day({ date: "2026-11-03", part: "afternoon" })],
			terms({ locumShareBps: null, dailyMinimumCents: 30_001, collectedBy: "practice" }),
		);
		// One and a half times 300.01, half a cent going up.
		expect(settled.due).toEqual({ cents: 45_002, from: "practice", to: "locum" });
	});

	it("turns the debt round when the guarantee exceeds what the locum collected", () => {
		const settled = settleStatement(
			[day({ feesCents: 10_000 })],
			terms({ dailyMinimumCents: 30_000 }),
		);
		expect(settled.due).toEqual({ cents: 20_000, from: "practice", to: "locum" });
	});

	it("owes nothing without fees, or when all of them stay where they are", () => {
		expect(settleStatement([], terms()).due).toBeNull();
		expect(settleStatement([day()], terms({ locumShareBps: 10_000 })).due).toBeNull();
	});

	it("always adds up, and never leaves the locum under the guarantee", () => {
		const cents = fc.integer({ min: 0, max: STATEMENT_DAY_MAX_CENTS });
		fc.assert(
			fc.property(
				fc.array(
					fc.record({
						date: fc.constant("2026-11-02"),
						part: fc.constantFrom("full" as const, "morning" as const, "afternoon" as const),
						feesCents: cents,
						travelCents: cents,
					}),
					{ maxLength: 184 },
				),
				fc.record({
					collectedBy: fc.constantFrom("locum" as const, "practice" as const),
					locumShareBps: fc.option(fc.integer({ min: 0, max: 10_000 })),
					travelShareBps: fc.integer({ min: 0, max: 10_000 }),
					dailyMinimumCents: fc.option(fc.integer({ min: 1, max: 1_000_000 })),
				}),
				(days, agreed) => {
					const settled = settleStatement(days, agreed);
					const { total, due } = settled;
					expect(total.locumCents + total.ownerCents).toBe(total.totalCents);
					// What the collector holds, less what it owes or plus what it is owed.
					const signed = due ? (due.from === agreed.collectedBy ? due.cents : -due.cents) : 0;
					expect(total.totalCents - signed).toBe(
						agreed.collectedBy === "locum" ? total.locumCents : total.ownerCents,
					);
					const guarantee = days.reduce(
						(sum, { part }) => sum + (agreed.dailyMinimumCents ?? 0) / (part === "full" ? 1 : 2),
						0,
					);
					expect(settled.topUpCents).toBeGreaterThanOrEqual(0);
					expect(settled.fees.locumCents + settled.topUpCents).toBeGreaterThanOrEqual(
						Math.floor(guarantee),
					);
				},
			),
		);
	});
});

describe("statementPeriods", () => {
	const on = (date: string): LocumDay => ({ date, part: "full" });

	it("gives the engagement alone within one month", () => {
		expect(statementPeriods([on("2026-11-12"), on("2026-11-02")])).toEqual([
			{ month: null, from: "2026-11-02", to: "2026-11-12" },
		]);
	});

	it("adds each month with a day in it, from its first day to its last", () => {
		expect(
			statementPeriods([on("2026-11-30"), on("2026-12-01"), on("2026-12-04"), on("2027-02-01")]),
		).toEqual([
			{ month: null, from: "2026-11-30", to: "2027-02-01" },
			{ month: "2026-11", from: "2026-11-30", to: "2026-11-30" },
			{ month: "2026-12", from: "2026-12-01", to: "2026-12-04" },
			{ month: "2027-02", from: "2027-02-01", to: "2027-02-01" },
		]);
	});
});

describe("statementAfter", () => {
	it("allows the transitions of the workflow and no other", () => {
		const events: StatementEvent[] = ["edit", "send", "revise", "accept", "contest", "supersede"];
		const allowed = STATEMENT_STATUSES.flatMap((status) =>
			events.flatMap((event) => {
				const next = statementAfter(status, event);
				return next ? [`${status} ${event} ${next}`] : [];
			}),
		);
		expect(allowed).toEqual([
			"draft edit draft",
			"draft send sent",
			"sent revise draft",
			"sent accept accepted",
			"sent contest contested",
			"contested revise draft",
			"accepted supersede superseded",
		]);
	});
});

describe("isValidSiren", () => {
	it("checks the length, the digits and the check digit", () => {
		// 100000009: made up, with the check digit the rule gives.
		expect(isValidSiren("100000009")).toBe(true);
		for (const wrong of ["100000008", "10000000", "1000000090", "10000000A", "100 000 009", ""]) {
			expect(isValidSiren(wrong)).toBe(false);
		}
	});
});

it("suggests who collects for every profession, and nothing for midwives", () => {
	expect(LOCUM_PROFESSIONS.map((code) => USUAL_COLLECTOR[code])).toEqual([
		"locum",
		"practice",
		null,
		"practice",
		"practice",
	]);
});
