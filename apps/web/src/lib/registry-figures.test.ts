import { FR_PROFESSIONS } from "@apercura/core/taxonomy";
import { describe, expect, it } from "vitest";
import { countedProfessions, FIGURE_PROFESSIONS, shapeRegistryFigures } from "./registry-figures";

describe("register figures", () => {
	it("count every enabled profession, each with a label on the home page", () => {
		const enabled = Object.entries(FR_PROFESSIONS)
			.filter(([, entry]) => entry.enabled)
			.map(([code]) => code);
		// Enabling a profession must give it a line on the home page.
		expect(Object.keys(FIGURE_PROFESSIONS).sort()).toEqual(enabled.sort());
		// The health professions first, the protected titles last.
		expect(countedProfessions()).toEqual([
			"10",
			"40",
			"50",
			"60",
			"70",
			"80",
			"91",
			"92",
			"82",
			"94",
			"95",
			"96",
			"93",
			"71",
			"72",
			"73",
		]);
	});

	it("print the professions in order, with nurses and physiotherapists, their total and the addresses", () => {
		const figures = shapeRegistryFigures(
			[
				{ professionCode: "60", practitioners: 7, withAddress: 6 },
				{ professionCode: "10", practitioners: 120, withAddress: 100 },
				{ professionCode: "50", practitioners: 4, withAddress: 4 },
				{ professionCode: "70", practitioners: 9, withAddress: 8 },
				// Not counted on the home page (not enabled).
				{ professionCode: "21", practitioners: 99, withAddress: 99 },
			],
			"2026-11-25",
		);
		expect(figures).toEqual({
			professions: [
				{ key: "doctors", count: 120 },
				{ key: "dentists", count: 0 },
				{ key: "midwives", count: 4 },
				{ key: "nurses", count: 7 },
				{ key: "physiotherapists", count: 9 },
				{ key: "chiropodists", count: 0 },
				{ key: "speechTherapists", count: 0 },
				{ key: "orthoptists", count: 0 },
				{ key: "footOrthotists", count: 0 },
				{ key: "occupationalTherapists", count: 0 },
				{ key: "dietitians", count: 0 },
				{ key: "psychomotorTherapists", count: 0 },
				{ key: "psychologists", count: 0 },
				{ key: "osteopaths", count: 0 },
				{ key: "psychotherapists", count: 0 },
				{ key: "chiropractors", count: 0 },
			],
			total: 140,
			withAddress: 118,
			importedAt: "2026-11-25",
		});
	});

	it("count a total that is the sum of the professions, of which the addresses are a share (#290)", () => {
		const figures = shapeRegistryFigures(
			[
				{ professionCode: "10", practitioners: 216_218, withAddress: 214_000 },
				{ professionCode: "40", practitioners: 48_931, withAddress: 48_900 },
			],
			"2026-11-25",
		);
		expect(figures?.total).toBe(216_218 + 48_931);
		expect(figures?.withAddress).toBeLessThanOrEqual(figures?.total ?? 0);
	});

	it("reads counts that the database returns as strings (bigint)", () => {
		const figures = shapeRegistryFigures(
			[
				{
					professionCode: "10",
					practitioners: "12" as unknown as number,
					withAddress: "3" as unknown as number,
				},
			],
			"2026-11-25",
		);
		expect(figures?.professions[0]).toEqual({ key: "doctors", count: 12 });
		expect(figures?.total).toBe(12);
		expect(figures?.withAddress).toBe(3);
	});

	it("print nothing before the first import or on an empty directory", () => {
		expect(
			shapeRegistryFigures([{ professionCode: "10", practitioners: 5, withAddress: 5 }], null),
		).toBeNull();
		expect(shapeRegistryFigures([], "2026-11-25")).toBeNull();
	});
});
