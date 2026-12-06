import { describe, expect, it } from "vitest";
import { formatPhoneIs, normalizeIsPostcode, toE164Is } from "../phone-is";
import { parseSearchPostcode, searchPostcodePrefix } from "../postcode";
import { slugifyIs } from "../slugify";
import {
	icelandFacilitySlug,
	icelandUrlKey,
	isValidIsSourceId,
	parseDkKey,
	parseEstablishmentSegment,
	parseIsFacilitySegment,
	parseIsKey,
	parseLvFacilitySegment,
	parseNlKey,
} from "../slugs";
import { IS_MEDICAL_CENTRE, IS_PHARMACY, IS_PHARMACY_BRANCH } from "../taxonomy/is";
import { adapterOfSegment, countryAdapter } from "./index";
import {
	IS_MUNICIPALITIES,
	IS_PERMISSION,
	IS_REGIONS,
	IS_SCHEME_IDS,
	iceland,
	isMunicipalityOf,
	isPostTownNominative,
	isRegionOfMunicipality,
} from "./is";

describe("the Icelandic adapter", () => {
	it("serves /is in Icelandic, one time zone, pharmacies, branches and medical centres", () => {
		expect(countryAdapter("IS")).toBe(iceland);
		expect(adapterOfSegment("is")).toBe(iceland);
		expect(iceland.defaultLocale).toBe("is");
		expect(iceland.timeZoneOf("1")).toBe("Atlantic/Reykjavik");
		expect(iceland.timeZoneOf("6000")).toBe("Atlantic/Reykjavik");
		expect(() => iceland.timeZoneOf("9")).toThrow(RangeError);
		expect(() => iceland.timeZoneOf("4604")).toThrow(RangeError);
		expect(iceland.features).toEqual({ directory: true, booking: false, eIdentityClaim: false });
		expect(iceland.taxonomy.listingSlugFor(IS_PHARMACY, null)).toBe("lyfjabudir");
		expect(iceland.taxonomy.listingSlugFor(IS_PHARMACY_BRANCH, null)).toBe("lyfjautibu");
		expect(iceland.taxonomy.listingSlugFor(IS_MEDICAL_CENTRE, null)).toBe("laeknastodvar");
		expect(IS_SCHEME_IDS).toEqual(["IS-APOTEK", "IS-UTIBU", "IS-LAEKNASTOD", "IS-OSM"]);
	});

	it("cites the Medicines Agency's lists by their subpages, as its disclaimer asks", () => {
		expect(iceland.registries.map((source) => source.id)).toEqual([
			"is-lyfjastofnun-apotek",
			"is-lyfjastofnun-laeknastodvar",
			"is-osm",
			"is-geonames",
			"geonames",
		]);
		const pharmacies = iceland.registries.find((source) => source.id === "is-lyfjastofnun-apotek");
		expect(pharmacies?.attribution).toBe("Heimild: Lyfjastofnun, island.is/s/lyfjastofnun/apotek");
		expect(pharmacies?.licenceUrl).toBe("https://island.is/s/lyfjastofnun/lagalegur-fyrirvari");
		expect(IS_PERMISSION).toContain("svo framarlega sem vísað er í heimildir");
	});

	it("knows the eight regions and the 62 municipalities, merged ones read as their survivor", () => {
		expect(Object.keys(IS_REGIONS)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8"]);
		expect(Object.keys(IS_MUNICIPALITIES)).toHaveLength(62);
		expect(IS_MUNICIPALITIES["0000"]).toBe("Reykjavík");
		expect(isRegionOfMunicipality("0000")).toBe("1");
		expect(isRegionOfMunicipality("1000")).toBe("1");
		expect(isRegionOfMunicipality("6000")).toBe("6");
		expect(isRegionOfMunicipality("8000")).toBe("8");
		expect(isMunicipalityOf("4604")).toBe("4607");
		expect(isMunicipalityOf("5611")).toBe("5613");
		expect(isRegionOfMunicipality("4604")).toBe("4");
		expect(isMunicipalityOf("9999")).toBeNull();
		expect(isMunicipalityOf(null)).toBeNull();
	});

	it("prints an Icelandic address with the postcode before the post town, in the nominative", () => {
		expect(
			iceland.address.lines({ street: "Hafnarstræti 97", postcode: "600", city: "Akureyri" }),
		).toEqual(["Hafnarstræti 97", "600 Akureyri"]);
		expect(iceland.address.postcode.test("101")).toBe(true);
		expect(iceland.address.postcode.test("010")).toBe(false);
		expect(isPostTownNominative("Kópavogi")).toBe("Kópavogur");
		expect(isPostTownNominative(" Selfossi ")).toBe("Selfoss");
		expect(isPostTownNominative("Reykjanesbæ")).toBe("Reykjanesbær");
		expect(isPostTownNominative("Höfn í Hornafirði")).toBe("Höfn í Hornafirði");
		expect(isPostTownNominative("Reykjavík")).toBe("Reykjavík");
	});
});

describe("Icelandic phone numbers and postcodes", () => {
	it("normalizes published numbers to E.164 and prints them as three and four digits", () => {
		expect(toE164Is("534 3080")).toBe("+3545343080");
		expect(toE164Is("575-1700")).toBe("+3545751700");
		expect(toE164Is("5524045")).toBe("+3545524045");
		expect(toE164Is("+354 534 3080")).toBe("+3545343080");
		expect(toE164Is("00354 5343080")).toBe("+3545343080");
		expect(toE164Is("544 4114, 1770")).toBe("+3545444114");
		expect(toE164Is("123 4567")).toBeNull();
		expect(toE164Is("53430")).toBeNull();
		expect(toE164Is("")).toBeNull();
		expect(toE164Is(null)).toBeNull();
		expect(formatPhoneIs("+3545343080")).toBe("534 3080");
		expect(formatPhoneIs("+4533123456")).toBe("+4533123456");
	});

	it("writes a postcode as three digits", () => {
		expect(normalizeIsPostcode(" 101 ")).toBe("101");
		expect(normalizeIsPostcode("IS-600")).toBe("600");
		expect(normalizeIsPostcode("IS 600")).toBe("600");
		expect(normalizeIsPostcode("010")).toBeNull();
		expect(normalizeIsPostcode("1010")).toBeNull();
		expect(normalizeIsPostcode("")).toBeNull();
		expect(normalizeIsPostcode("600 Akureyri")).toBeNull();
	});

	it("reads a postcode typed in the search, and its start", () => {
		expect(parseSearchPostcode("IS", "600")).toEqual({ code: "600" });
		expect(parseSearchPostcode("IS", "Akureyri")).toBeNull();
		expect(searchPostcodePrefix("IS", "60")).toBe("60");
		expect(searchPostcodePrefix("IS", "600")).toBeNull();
		// Another market's postcode is never read as an Icelandic one, nor Iceland's as theirs.
		expect(parseSearchPostcode("IS", "8800")).toBeNull();
		expect(parseSearchPostcode("IS", "75008")).toBeNull();
		expect(parseSearchPostcode("DK", "600")).toBeNull();
		expect(parseSearchPostcode("FR", "600")).toBeNull();
	});
});

describe("Icelandic keys", () => {
	it("keys a place by its kind's letter and ten hexadecimal digits", () => {
		expect(isValidIsSourceId("IS-APOTEK", "3fa9c01b2e")).toBe(true);
		expect(isValidIsSourceId("IS-UTIBU", "3fa9c01b2e")).toBe(true);
		expect(isValidIsSourceId("IS-LAEKNASTOD", "3FA9C01B2E")).toBe(false);
		expect(isValidIsSourceId("IS-APOTEK", "3fa9c01b2")).toBe(false);
		expect(isValidIsSourceId("IS-XX", "3fa9c01b2e")).toBe(false);
		expect(icelandUrlKey("IS-UTIBU", "3fa9c01b2e")).toBe("u3fa9c01b2e");
	});

	it("writes a page's URL with þ as th, ð as d and the accents dropped", () => {
		expect(slugifyIs("Þórshöfn Garðabær Höfn")).toBe("thorshofn-gardabaer-hofn");
		expect(icelandFacilitySlug("Apótekarinn Höfða", "IS-APOTEK", "3fa9c01b2e")).toBe(
			"apotekarinn-hofda-a3fa9c01b2e",
		);
		expect(
			icelandFacilitySlug("Lyfja Grafarholti - lyfjaútibú B Höfn", "IS-UTIBU", "0123456789"),
		).toBe("lyfja-grafarholti-lyfjautibu-b-hofn-u0123456789");
		expect(icelandFacilitySlug("Læknastöðin ehf.", "IS-LAEKNASTOD", "abcdef0123")).toBe(
			"laeknastodin-ehf-labcdef0123",
		);
	});

	it("reads the key a page URL ends with, and nothing else", () => {
		expect(parseIsKey("U3FA9C01B2E")).toEqual({ idScheme: "IS-UTIBU", nationalId: "3fa9c01b2e" });
		expect(parseIsKey("a3fa9c01b2")).toBeNull();
		expect(parseIsKey("ap3")).toBeNull();
		expect(parseIsFacilitySegment("apotekarinn-hofda-a3fa9c01b2e")).toEqual({
			idScheme: "IS-APOTEK",
			nationalId: "3fa9c01b2e",
			namePart: "apotekarinn-hofda",
		});
		expect(parseIsFacilitySegment("l3fa9c01b2e")?.namePart).toBe("");
		expect(parseIsFacilitySegment("apotekarinn-hofda")).toBeNull();
		expect(parseIsFacilitySegment("Apotekarinn-a3fa9c01b2e")).toBeNull();
		// Another market's parser never reads an Icelandic key, nor Iceland's another's.
		expect(parseDkKey("a3fa9c01b2e")).toBeNull();
		expect(parseNlKey("a3fa9c01b2e")).toBeNull();
		expect(parseLvFacilitySegment("apotekarinn-hofda-a3fa9c01b2e")).toBeNull();
		expect(parseEstablishmentSegment("apotekarinn-hofda-a3fa9c01b2e")).toBeNull();
		expect(parseIsKey("ap3f1")).toBeNull();
		expect(parseIsKey("a000018005195")).toBeNull();
	});
});
