import { describe, expect, it } from "vitest";
import {
	isTerritorySlug,
	parseTerritoryCodes,
	statedCount,
	summarizeMissions,
	territoryTextBlocks,
} from "./index";

describe("the codes of a territory", () => {
	it("tells departments from towns, Corsica and overseas included", () => {
		expect(parseTerritoryCodes("29, 2a;974\n29019  2A004 97411")).toEqual({
			codes: [
				{ kind: "department", code: "29" },
				{ kind: "department", code: "2A" },
				{ kind: "department", code: "974" },
				{ kind: "town", code: "29019" },
				{ kind: "town", code: "2A004" },
				{ kind: "town", code: "97411" },
			],
			invalid: [],
		});
	});

	it("keeps a code once and says which ones are none", () => {
		expect(parseTerritoryCodes("01001 01001 1 Brest 290190 2C")).toEqual({
			codes: [{ kind: "town", code: "01001" }],
			invalid: ["1", "BREST", "290190", "2C"],
		});
		expect(parseTerritoryCodes(" \n,")).toEqual({ codes: [], invalid: [] });
	});
});

describe("the address of a territory", () => {
	it("is a slug", () => {
		expect(isTerritorySlug("pays-de-l-exemple")).toBe(true);
		for (const slug of [
			"ab",
			"-pays",
			"pays-",
			"pays--exemple",
			"Pays",
			"pays/exemple",
			"é".repeat(5),
		]) {
			expect(isTerritorySlug(slug), slug).toBe(false);
		}
		expect(isTerritorySlug("a".repeat(61))).toBe(false);
	});
});

describe("small counts", () => {
	it("prints none and five, never one to four", () => {
		expect([0, 1, 4, 5, 12].map(statedCount)).toEqual([0, "few", "few", 5, 12]);
	});
});

describe("the open replacements of an area", () => {
	const mission = (practice: number, startsOn: string, endsOn = startsOn) => ({
		organizationId: `org-${practice}`,
		startsOn,
		endsOn,
	});

	it("says nothing of the days while they could point at a practice", () => {
		expect(summarizeMissions([])).toEqual({ count: 0, dates: [] });
		expect(summarizeMissions([mission(1, "2027-01-04")])).toEqual({ count: "few", dates: [] });
		// Many missions of a few practices are still those of a few practices.
		const sameFew = Array.from({ length: 8 }, (_, index) => mission(index % 4, "2027-01-04"));
		expect(summarizeMissions(sameFew)).toEqual({ count: 8, dates: [] });
	});

	it("groups the same days, the first to start first", () => {
		expect(
			summarizeMissions([
				mission(1, "2027-02-01", "2027-02-05"),
				mission(2, "2027-01-04"),
				mission(3, "2027-01-04"),
				mission(4, "2027-01-04", "2027-01-08"),
				mission(5, "2027-01-04"),
			]),
		).toEqual({
			count: 5,
			dates: [
				{ startsOn: "2027-01-04", endsOn: "2027-01-04", missions: 3 },
				{ startsOn: "2027-01-04", endsOn: "2027-01-08", missions: 1 },
				{ startsOn: "2027-02-01", endsOn: "2027-02-05", missions: 1 },
			],
		});
	});
});

describe("the text of a territory", () => {
	const plain = (text: string) => ({ text, strong: false });
	const strong = (text: string) => ({ text, strong: true });

	it("reads headings, paragraphs, lists and bold", () => {
		expect(
			territoryTextBlocks(
				"## Vivre ici\nUne aide à **l’installation**\net un logement.\n\n- Un local\n- **Deux** ans d’appui\nEt ensuite.",
			),
		).toEqual([
			{ kind: "heading", spans: [plain("Vivre ici")] },
			{
				kind: "paragraph",
				lines: [[plain("Une aide à "), strong("l’installation")], [plain("et un logement.")]],
			},
			{
				kind: "list",
				items: [[plain("Un local")], [strong("Deux"), plain(" ans d’appui")]],
			},
			{ kind: "paragraph", lines: [[plain("Et ensuite.")]] },
		]);
	});

	it("prints anything else as typed", () => {
		expect(territoryTextBlocks("")).toEqual([]);
		expect(territoryTextBlocks("a ** b\n#sans espace\n-5 degrés")).toEqual([
			{
				kind: "paragraph",
				lines: [[plain("a ** b")], [plain("#sans espace")], [plain("-5 degrés")]],
			},
		]);
	});
});
