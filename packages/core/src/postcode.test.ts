import { describe, expect, it } from "vitest";
import { parseSearchQuery } from "./directory";
import {
	isPlaceLookupText,
	isPlaceNameText,
	parseSearchPostcode,
	searchPostcodePrefix,
} from "./postcode";

describe("postcodes typed in a search, per market", () => {
	const cases: [string, string, string | null][] = [
		// Four figures.
		["CH", "8001", "8001"],
		["CH", "CH-8001", "8001"],
		["CH", "0801", null],
		["CH", "80011", null],
		["AT", "1090", "1090"],
		["AT", "A-1090", "1090"],
		["AT", "109", null],
		["NO", "0150", "0150"],
		["NO", "N-5003", "5003"],
		["NO", "01500", null],
		["SI", "2270", "2270"],
		["SI", "SI-1000", "1000"],
		["SI", "0270", null],
		["HR", "10000", "10000"],
		["HR", "HR-21000", "21000"],
		["HR", "1000", null],
		["HR", "01000", null],
		["CY", "5281", "5281"],
		["CY", "52811", null],
		["DK", "8800", "8800"],
		["DK", "DK-8800", "8800"],
		["DK", "dk 1264", "1264"],
		["DK", "0800", null],
		["DK", "88001", null],
		["DK", "880", null],
		["IS", "101", "101"],
		["IS", "IS-600", "600"],
		["IS", "is 203", "203"],
		["IS", "010", null],
		["IS", "1010", null],
		["IS", "60", null],
		// Five figures.
		["FR", "75008", "75008"],
		["FR", "7500", null],
		["DE", "10117", "10117"],
		["DE", "D-10117", "10117"],
		["DE", "1011", null],
		["IT", "00184", "00184"],
		["IT", "184", null],
		["ES", "28001", "28001"],
		["ES", "2800", null],
		["FI", "33100", "33100"],
		["FI", "FI-00100", "00100"],
		["FI", "3310", null],
		["EE", "10117", "10117"],
		["EE", "01011", null],
		// Sweden: five figures, also written in two groups.
		["SE", "75008", "750 08"],
		["SE", "411 22", "411 22"],
		["SE", "SE-411 22", "411 22"],
		["SE", "011 22", null],
		["SE", "4112", null],
		// Poland, Czechia.
		["PL", "33-390", "33-390"],
		["PL", "33390", "33-390"],
		["PL", "33-39", null],
		["CZ", "385 01", "385 01"],
		["CZ", "38501", "385 01"],
		["CZ", "885 01", null],
		// Latvia, Lithuania: the country letters, or the figures alone.
		["LV", "LV-1050", "LV-1050"],
		["LV", "lv1050", "LV-1050"],
		["LV", "1050", "LV-1050"],
		["LV", "LV-9050", null],
		["LT", "LT-01100", "LT-01100"],
		["LT", "01100", "LT-01100"],
		["LT", "LT-0110", null],
		// The UK, Ireland, Malta.
		["GB", "TR18 4EL", "TR18 4EL"],
		["GB", "tr184el", "TR18 4EL"],
		["GB", "SW1A 1AA", "SW1A 1AA"],
		["GB", "TR18", "TR18"],
		["GB", "Truro", null],
		["GB", "TR18 4E", null],
		["IE", "D02 X285", "D02 X285"],
		["IE", "d02x285", "D02 X285"],
		["IE", "D02", "D02"],
		["IE", "D6W", "D6W"],
		["IE", "Cork", null],
		["IE", "B02 X285", null],
		["MT", "MRS 2202", "MRS 2202"],
		["MT", "mrs2202", "MRS 2202"],
		["MT", "MRS", null],
		["MT", "Rabat", null],
	];
	for (const [country, typed, code] of cases) {
		it(`reads “${typed}” in ${country} as ${code ?? "no postcode"}`, () => {
			expect(parseSearchPostcode(country, typed)?.code ?? null).toBe(code);
		});
	}

	it("gives the area of the postcodes that have one", () => {
		expect(parseSearchPostcode("GB", "TR18 4EL")).toEqual({ code: "TR18 4EL", area: "TR18" });
		expect(parseSearchPostcode("GB", "TR18")).toEqual({ code: "TR18", area: "TR18" });
		expect(parseSearchPostcode("IE", "D02 X285")).toEqual({ code: "D02 X285", area: "D02" });
		expect(parseSearchPostcode("MT", "MRS 2202")).toEqual({ code: "MRS 2202", area: "MRS" });
		expect(parseSearchPostcode("FI", "33100")).toEqual({ code: "33100" });
	});

	it("never reads a text of another script, a name or an unknown market as a postcode", () => {
		expect(parseSearchPostcode("EE", "Нарва")).toBeNull();
		expect(parseSearchPostcode("FR", "Paris")).toBeNull();
		expect(parseSearchPostcode("XX", "75008")).toBeNull();
		expect(parseSearchPostcode("FR", "")).toBeNull();
	});
});

describe("postcodes being typed", () => {
	it("lays the figures typed out in the market's written form", () => {
		expect(searchPostcodePrefix("FR", "690")).toBe("690");
		expect(searchPostcodePrefix("FI", "331")).toBe("331");
		expect(searchPostcodePrefix("SE", "4112")).toBe("411 2");
		expect(searchPostcodePrefix("PL", "333")).toBe("33-3");
		expect(searchPostcodePrefix("CZ", "385")).toBe("385");
		expect(searchPostcodePrefix("LV", "LV-10")).toBe("LV-10");
		expect(searchPostcodePrefix("LT", "011")).toBe("LT-011");
	});

	it("is no prefix for one figure, a whole postcode, a name or a market without one", () => {
		expect(searchPostcodePrefix("FR", "6")).toBeNull();
		expect(searchPostcodePrefix("FR", "69001")).toBeNull();
		expect(searchPostcodePrefix("FI", "Tampere")).toBeNull();
		expect(searchPostcodePrefix("GB", "TR1")).toBeNull();
	});
});

describe("place names", () => {
	it("are looked up in Latin, Greek or Cyrillic letters, never in another script", () => {
		expect(isPlaceNameText("Tallinn")).toBe(true);
		expect(isPlaceNameText("Λεμεσός")).toBe(true);
		expect(isPlaceNameText("Kraków")).toBe(true);
		// Cyrillic is looked up among the places' other names (`directory.place_name_key`).
		expect(isPlaceNameText("Нарва")).toBe(true);
		expect(isPlaceNameText("Вильнюс")).toBe(true);
		expect(isPlaceNameText("ナルヴァ")).toBe(false);
		expect(isPlaceNameText("75008")).toBe(false);
		expect(isPlaceLookupText("75008")).toBe(true);
		expect(isPlaceLookupText("Рига")).toBe(true);
		expect(isPlaceLookupText("リガ")).toBe(false);
	});
});

describe("the search query's postcode", () => {
	it("is read in the market searched only", () => {
		expect(parseSearchQuery({ ou: "33100" }, "FI").postcode).toBe("33100");
		expect(parseSearchQuery({ ou: "75008" }, "SE").postcode).toBe("750 08");
		expect(parseSearchQuery({ ou: "01100" }, "LT").postcode).toBe("LT-01100");
		expect(parseSearchQuery({ ou: "2270" }, "SI").postcode).toBe("2270");
		expect(parseSearchQuery({ ou: "5281" }, "CY").postcode).toBe("5281");
		// A Danish postcode is read in Denmark only, never in France or Finland (#230).
		expect(parseSearchQuery({ ou: "8800" }, "DK").postcode).toBe("8800");
		expect(parseSearchQuery({ ou: "8800" }, "FR").postcode).toBeUndefined();
		expect(parseSearchQuery({ ou: "33100" }, "DK").postcode).toBeUndefined();
		// An Icelandic postcode is read in Iceland only (#294).
		expect(parseSearchQuery({ ou: "600" }, "IS").postcode).toBe("600");
		expect(parseSearchQuery({ ou: "600" }, "FR").postcode).toBeUndefined();
		expect(parseSearchQuery({ ou: "8800" }, "IS").postcode).toBeUndefined();
		expect(parseSearchQuery({ ou: "2270" }, "FR").postcode).toBeUndefined();
		expect(parseSearchQuery({ ou: "33-390" }, "FR").postcode).toBeUndefined();
		expect(parseSearchQuery({ ou: "75008" }).postcode).toBe("75008");
	});

	it("keeps “Où ?” as typed beside it", () => {
		expect(parseSearchQuery({ ou: "tr18 4el" }, "GB")).toEqual({
			who: "",
			where: "tr18 4el",
			postcode: "TR18 4EL",
		});
	});
});
