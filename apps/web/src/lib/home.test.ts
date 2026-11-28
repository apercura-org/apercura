import { austria, ireland, sweden, switzerland, unitedKingdom } from "@apercura/core/country";
import { describe, expect, it } from "vitest";
import { listingRows, sourceLine } from "./home";

describe("listingRows", () => {
	it("gives kinds that share a listing one row, in the codes' order", () => {
		const listings: Record<string, string> = { A: "centres", B: "centres", C: "dentists" };
		const rows = listingRows(
			["A", "C", "B"],
			(code) => listings[code] ?? null,
			// A listing without a label reads as its code.
			(slug) => (slug === "centres" ? "Health centres" : null),
		);
		expect(rows).toEqual([
			{ key: "A", label: "Health centres", codes: ["A", "B"] },
			{ key: "C", label: "C", codes: ["C"] },
		]);
	});
});

describe("sourceLine", () => {
	it("names a market's lists, or their publishers where several share one", () => {
		expect(sourceLine("AT", austria.registries)).toContain(", ");
		const uk = sourceLine("GB", unitedKingdom.registries);
		expect(uk.split("; ")).toHaveLength(new Set(uk.split("; ")).size);
		expect(uk).toContain("Public Health Scotland");
	});

	it("credits only the lists Switzerland actually imported", () => {
		const [first] = switzerland.registries.filter((registry) =>
			registry.provides.includes("practitioners"),
		);
		expect(sourceLine("CH", switzerland.registries, [first?.id ?? ""])).toBe(first?.publisher);
		expect(sourceLine("CH", switzerland.registries, [])).toBe("");
	});

	it("credits Sweden's lists by publisher, never Statistics Sweden's places", () => {
		expect(sourceLine("SE", sweden.registries)).toBe("Läkemedelsverket; Västra Götalandsregionen");
	});

	it("credits Ireland's lists by publisher, the HSE's two layers once, never the places", () => {
		expect(sourceLine("IE", ireland.registries)).toBe(
			"Pharmaceutical Society of Ireland (PSI); Health Information and Quality Authority (HIQA); Health Service Executive (HSE), published on GeoHive",
		);
	});
});
