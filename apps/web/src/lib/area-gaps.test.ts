import { describe, expect, it } from "vitest";
import { AREA_GAPS, areaGapNamed, areaGapOf, listingAreaGapOf } from "./area-gaps";

const commune = (code: string, departmentCode: string) => ({
	kind: "commune",
	code,
	departmentCode,
});

describe("the areas a market's sources leave out (#347)", () => {
	it("knows the towns of the north of Cyprus by any of their names, in Cyprus only", () => {
		for (const name of ["Kyrenia", "Κερύνεια", "Keryneia", "GIRNE", "Güzelyurt", "Μόρφου"]) {
			expect(areaGapNamed(name, "CY")?.id, name).toBe("cyNorth");
			expect(areaGapNamed(name)?.id, name).toBe("cyNorth");
		}
		expect(areaGapNamed("Kyrenia", "FR")).toBeNull();
		// Famagusta leads to the district of Αμμόχωστος, whose free part is covered.
		expect(areaGapNamed("Famagusta", "CY")).toBeNull();
		expect(areaGapNamed("Λεμεσός", "CY")).toBeNull();
		expect(areaGapNamed("", "CY")).toBeNull();
	});

	it("leaves out every kind in Åland, by its department", () => {
		const mariehamn = commune("478", "91");
		expect(areaGapOf("FI", mariehamn, "sairaalat")?.id).toBe("aland");
		expect(areaGapOf("FI", mariehamn, null)?.id).toBe("aland");
		expect(
			areaGapOf("FI", { kind: "department", code: "91", departmentCode: "91" }, null)?.id,
		).toBe("aland");
		expect(areaGapOf("FI", commune("091", "90"), "sairaalat")).toBeNull();
		expect(areaGapNamed("Ahvenanmaa", "FI")?.id).toBe("aland");
	});

	it("leaves out Brussels' kinds of regional lists, and answers a name there", () => {
		const ixelles = commune("21009", "04000");
		expect(areaGapOf("BE", ixelles, "ziekenhuizen")?.id).toBe("beBrussels");
		expect(areaGapOf("BE", ixelles, null)?.id).toBe("beBrussels");
		// INAMI's maisons médicales are national: Brussels' are listed.
		expect(areaGapOf("BE", ixelles, "wijkgezondheidscentra")).toBeNull();
		expect(areaGapOf("BE", commune("44021", "40000"), "ziekenhuizen")).toBeNull();
	});

	it("leaves out the German-speaking Community's care homes only", () => {
		const eupen = commune("63023", "60000");
		expect(areaGapOf("BE", eupen, "woonzorgcentra")?.id).toBe("beGermanCommunity");
		expect(areaGapOf("BE", eupen, "wijkgezondheidscentra")).toBeNull();
		expect(areaGapOf("BE", commune("62063", "60000"), "woonzorgcentra")).toBeNull();
	});

	it("names on a listing page the gaps of its place, or of a department's communes", () => {
		const liege = { kind: "department", code: "60000", departmentCode: "60000" };
		expect(listingAreaGapOf("BE", liege, "woonzorgcentra")?.id).toBe("beGermanCommunity");
		expect(listingAreaGapOf("BE", liege, "wijkgezondheidscentra")).toBeNull();
		const brussels = { kind: "department", code: "04000", departmentCode: "04000" };
		expect(listingAreaGapOf("BE", brussels, "ziekenhuizen")?.id).toBe("beBrussels");
		expect(listingAreaGapOf("BE", commune("21015", "04000"), "ziekenhuizen")?.id).toBe(
			"beBrussels",
		);
		// An area left out whole has no listing page to say it on.
		expect(listingAreaGapOf("FI", commune("478", "91"), "sairaalat")).toBeNull();
	});

	it("says where every gap lies", () => {
		for (const gap of AREA_GAPS) {
			expect(gap.departments || gap.communes || gap.names, gap.id).toBeTruthy();
		}
	});
});
