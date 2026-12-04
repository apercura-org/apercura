import { describe, expect, it } from "vitest";
import { parseSearchQuery } from "./directory";
import {
	isPlaceLookupText,
	isPlaceNameText,
	leadingSearchPostcode,
	parseSearchPostcode,
	postcodeNamedByTown,
	postcodePointCodes,
	postcodePrefixes,
	searchPostcodeOf,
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

describe("postcodes searched around their point (#366)", () => {
	// Each market's format, with or without spaces, in any case, alone or before its town.
	const cases: [string, string, string | null][] = [
		["DE", "20144", "20144"],
		["DE", "20144 Hamburg", "20144"],
		["DE", "d-20144", "20144"],
		["PL", "00-001", "00-001"],
		["PL", "00001 Warszawa", "00-001"],
		["LV", "LV-1050", "LV-1050"],
		["LV", "lv1050 Rīga", "LV-1050"],
		["LT", "01100 Vilnius", "LT-01100"],
		["SK", "811 01", "811 01"],
		["SK", "81101", "811 01"],
		["SK", "811 01 Bratislava", "811 01"],
		["CZ", "110 00 Praha 1", "110 00"],
		["SE", "111 20 Stockholm", "111 20"],
		["GB", "SW1A 1AA", "SW1A 1AA"],
		["GB", "sw1a1aa", "SW1A 1AA"],
		["GB", "SW1A 1AA London", "SW1A 1AA"],
		["GB", "SW1A London", "SW1A"],
		["IE", "D02", "D02"],
		["IE", "D02 X285 Dublin", "D02 X285"],
		["MT", "VLT 1000", "VLT 1000"],
		["MT", "vlt1000 Valletta", "VLT 1000"],
		["NL", "1012 AB Amsterdam", "1012 AB"],
		["SI", "1000 Ljubljana", "1000"],
		["HR", "10000 Zagreb", "10000"],
		["NO", "0150 Oslo", "0150"],
		["IS", "101 Reykjavík", "101"],
		["FR", "69003 Lyon", "69003"],
		// No postcode: a name, figures with no word after them, another market's format.
		["DE", "Hamburg", null],
		["DE", "20144 2", null],
		["DE", "Hamburg 20144", null],
		["FR", "1000 Ljubljana", null],
		["SI", "8 Mai", null],
	];
	for (const [country, typed, code] of cases) {
		it(`reads “${typed}” in ${country} as ${code ?? "no postcode"}`, () => {
			expect(searchPostcodeOf(country, typed)?.code ?? null).toBe(code);
			expect(parseSearchQuery({ ou: typed }, country).postcode).toBe(code ?? undefined);
		});
	}

	it("keeps “Où ?” as typed beside a postcode followed by its town", () => {
		expect(parseSearchQuery({ ou: "20144 Hamburg" }, "DE")).toEqual({
			who: "",
			where: "20144 Hamburg",
			postcode: "20144",
		});
		expect(leadingSearchPostcode("DE", "20144")).toBeNull();
	});

	it("looks a point up under the postcode, then the areas holding it", () => {
		const codes = (country: string, typed: string) => {
			const postcode = parseSearchPostcode(country, typed);
			return postcode ? postcodePointCodes(country, postcode) : null;
		};
		expect(codes("GB", "SW1A 1AA")).toEqual(["SW1A 1AA", "SW1A 1", "SW1A"]);
		expect(codes("GB", "TR18 4EL")).toEqual(["TR18 4EL", "TR18 4", "TR18"]);
		expect(codes("GB", "SW1A")).toEqual(["SW1A"]);
		expect(codes("IE", "D02 X285")).toEqual(["D02 X285", "D02"]);
		expect(codes("MT", "VLT 1000")).toEqual(["VLT 1000", "VLT"]);
		expect(codes("NL", "1012 AB")).toEqual(["1012 AB", "1012"]);
		expect(codes("NL", "1012")).toEqual(["1012"]);
		expect(codes("DE", "20144")).toEqual(["20144"]);
		expect(codes("LV", "LV-1050")).toEqual(["LV-1050"]);
	});

	it("falls back on the codes sharing the longest start, down to two figures", () => {
		expect(postcodePrefixes("PL", "00-001")).toEqual(["00-00", "00-0", "00"]);
		expect(postcodePrefixes("DE", "20144")).toEqual(["2014", "201", "20"]);
		expect(postcodePrefixes("SK", "811 01")).toEqual(["811 0", "811", "81"]);
		expect(postcodePrefixes("SE", "111 20")).toEqual(["111 2", "111", "11"]);
		expect(postcodePrefixes("LV", "LV-1050")).toEqual(["LV-105", "LV-10"]);
		expect(postcodePrefixes("LT", "LT-01100")).toEqual(["LT-0110", "LT-011", "LT-01"]);
		expect(postcodePrefixes("CY", "1010")).toEqual(["101", "10"]);
		expect(postcodePrefixes("DE", "20")).toEqual([]);
		// Area codes widen to their area instead (`postcodePointCodes`).
		expect(postcodePrefixes("GB", "SW1A 1AA")).toEqual([]);
		expect(postcodePrefixes("IE", "D02 X285")).toEqual([]);
		expect(postcodePrefixes("MT", "VLT 1000")).toEqual([]);
	});
});

describe("a postcode named after its town or its place (#378)", () => {
	const named = (
		town: string | null,
		name: string,
		departmentName: string | null,
		ownCode = false,
	) => postcodeNamedByTown({ town, place: { name, departmentName }, ownCode });

	it("names a code after its city where the place is one of the city's districts", () => {
		// Croatia: Zagreb's districts are communes of the City of Zagreb; 10000 is all of theirs.
		expect(named("Zagreb", "Gornji grad - Medveščak", "Grad Zagreb")).toBe(true);
		expect(named("Zagreb", "Novi Zagreb - zapad", "Grad Zagreb")).toBe(true);
		// A post office of a district of Zagreb names its codes.
		expect(named("Zagreb-Sloboština", "Novi Zagreb - istok", "Grad Zagreb")).toBe(true);
		// Estonia: Tallinn's districts are settlements of the municipality of Tallinn.
		expect(named("Tallinn", "Kesklinna linnaosa", "Tallinn")).toBe(true);
		expect(named("Kohtla-Järve", "Järve linnaosa", "Kohtla-Järve linn")).toBe(true);
		// A village of a town's municipality, which the town's post office serves.
		expect(named("Narva-Jõesuu", "Meriküla", "Narva-Jõesuu linn")).toBe(true);
		// A neighbour of a city that is a department of its own: München-Laim's 80689.
		expect(named("München", "Neuried", "München")).toBe(true);
	});

	it("keeps a district's name where the code is its own", () => {
		// France: 69003 is Lyon 3e's own (GeoNames names it "Lyon").
		expect(named("Lyon", "Lyon 3e Arrondissement", "Rhône", true)).toBe(false);
		expect(named("Paris", "Paris 1er Arrondissement", "Paris", true)).toBe(false);
		expect(named("Zagreb", "Gornji grad - Medveščak", "Grad Zagreb", true)).toBe(false);
		// Austria: 1010 is Innere Stadt's; GeoNames writes it with a comma.
		expect(named("Wien, Innere Stadt", "Wien-Innere Stadt", "Wien", true)).toBe(false);
	});

	it("keeps the place where either name holds the other", () => {
		expect(named("Wien, Innere Stadt", "Wien-Innere Stadt", "Wien")).toBe(false);
		expect(named("Wien", "Wien-Rudolfsheim-Fünfhaus", "Wien")).toBe(false);
		// Czechia: GeoNames' "Praha 1-Vinohrady" is Praha 1's, "Brno-Staré Brno" Brno's.
		expect(named("Praha 1-Vinohrady", "Praha 1", "Praha")).toBe(false);
		expect(named("Brno-Staré Brno", "Brno", "Brno-město")).toBe(false);
		// Slovakia: a borough of Košice is named after Košice already.
		expect(named("Košice", "Košice-Staré Mesto", "Košice I")).toBe(false);
		expect(named("Bratislava-Staré Mesto", "Bratislava-Staré Mesto", "Bratislava I")).toBe(false);
		// Estonia: a town is a settlement of its municipality, named with its kind.
		expect(named("Tartu", "Tartu linn", "Tartu linn")).toBe(false);
		expect(named("Väike-Rakke", "Väike-Rakke küla", "Väike-Maarja vald")).toBe(false);
		// Germany: a city named in full, or in its two languages.
		expect(named("Offenbach", "Offenbach am Main", "Offenbach am Main")).toBe(false);
		expect(named("Cottbus", "Cottbus/Chóśebuz", "Cottbus/Chóśebuz")).toBe(false);
		// Spain, Italy: accents, languages, a word between.
		expect(named("Valencia", "València", "Valencia/València")).toBe(false);
		expect(named("Alicante/Alacant", "Alacant/Alicante", "Alacant/Alicante")).toBe(false);
		expect(named("Reggio Calabria", "Reggio di Calabria", "Reggio Calabria")).toBe(false);
	});

	it("keeps the place where the town is no city its department is", () => {
		expect(named("Nové Město", "Praha 2", "Praha")).toBe(false);
		expect(named("Lučko", "Brezovica", "Grad Zagreb")).toBe(false);
		expect(named("Jüri", "Jüri alevik", "Rae vald")).toBe(false);
		expect(named("Trnitá", "Brno", "Brno-město")).toBe(false);
		expect(named("Belgrade", "Namur", "Namur")).toBe(false);
		expect(named("Zagreb", "Velika Gorica", null)).toBe(false);
		expect(named(null, "Gornji grad - Medveščak", "Grad Zagreb")).toBe(false);
		expect(postcodeNamedByTown({ town: "Zagreb", place: null, ownCode: false })).toBe(false);
	});
});
