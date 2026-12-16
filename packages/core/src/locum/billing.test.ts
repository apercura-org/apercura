import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	billingStep,
	LOCUM_PARTIES,
	type LocumParty,
	owedTo,
	type StatementDay,
	type StatementTerms,
	settleStatement,
} from ".";

describe("owedTo", () => {
	it("is what the other side owes, and nothing the other way round", () => {
		const due = { dueCents: 12_345, dueFrom: "practice" };
		expect(owedTo("locum", due)).toBe(12_345);
		expect(owedTo("practice", due)).toBe(0);
		expect(owedTo("locum", { dueCents: 0, dueFrom: null })).toBe(0);
	});
});

describe("billingStep", () => {
	it("issues a note for a debt, and none without one", () => {
		expect(billingStep(10_000, [])).toBe("note");
		expect(billingStep(0, [])).toBe("none");
	});

	it("leaves a note whose amount is still right", () => {
		expect(billingStep(10_000, [10_000])).toBe("none");
	});

	it("cancels a note whose amount changed, up or down, or is no longer due", () => {
		for (const owed of [0, 9_999, 10_001]) expect(billingStep(owed, [10_000])).toBe("credit");
	});
});

/** A document of one side's series. */
type Document = { kind: "note" | "credit"; cents: number };

const net = (documents: readonly Document[]) =>
	documents.reduce((sum, { kind, cents }) => sum + (kind === "note" ? cents : -cents), 0);

const dayArbitrary = fc.record({
	feesCents: fc.integer({ min: 0, max: 5_000_000 }),
	travelCents: fc.integer({ min: 0, max: 100_000 }),
	part: fc.constantFrom("full", "morning", "afternoon") as fc.Arbitrary<StatementDay["part"]>,
});
/** What each accepted version of a statement may say, no worked day included. */
const versionArbitrary = fc.record({
	days: fc.array(dayArbitrary, { maxLength: 6 }),
	locumShareBps: fc.integer({ min: 0, max: 10_000 }),
	dailyMinimumCents: fc.option(fc.integer({ min: 0, max: 100_000 })),
});

describe("notes less credit notes", () => {
	it("are what the last accepted statement says is due, after any corrections", () => {
		fc.assert(
			fc.property(
				fc.constantFrom(...LOCUM_PARTIES),
				fc.array(fc.tuple(versionArbitrary, fc.boolean()), { minLength: 1, maxLength: 12 }),
				(collectedBy: LocumParty, versions) => {
					const issued: Record<LocumParty, Document[]> = { locum: [], practice: [] };
					const standing: Record<LocumParty, number[]> = { locum: [], practice: [] };
					for (const [index, [version, issuesNow]] of versions.entries()) {
						const terms: StatementTerms = {
							collectedBy,
							locumShareBps: version.locumShareBps,
							travelShareBps: version.locumShareBps,
							dailyMinimumCents: version.dailyMinimumCents,
						};
						const days = version.days.map((day, at) => ({
							...day,
							date: `2026-11-0${at + 1}`,
						}));
						const { due } = settleStatement(days, terms);
						const statement = { dueCents: due?.cents ?? 0, dueFrom: due?.from ?? null };
						// Nobody has to issue anything before the next correction, save for the last one.
						if (!issuesNow && index < versions.length - 1) continue;
						for (const side of LOCUM_PARTIES) {
							const owed = owedTo(side, statement);
							let steps = 0;
							for (
								let step = billingStep(owed, standing[side]);
								step !== "none";
								step = billingStep(owed, standing[side])
							) {
								const credited = standing[side][0] ?? 0;
								issued[side].push({ kind: step, cents: step === "note" ? owed : credited });
								standing[side] = step === "note" ? [owed] : standing[side].slice(1);
								steps += 1;
								// One credit note and one note at most for each correction.
								expect(steps).toBeLessThanOrEqual(2);
							}
							expect(net(issued[side])).toBe(owed);
						}
						expect(net(issued.locum) - net(issued.practice)).toBe(
							owedTo("locum", statement) - owedTo("practice", statement),
						);
					}
				},
			),
		);
	});
});
