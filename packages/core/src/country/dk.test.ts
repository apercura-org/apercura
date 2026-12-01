import { describe, expect, it } from "vitest";
import { formatPhoneDk, normalizeDkPostcode, toE164Dk } from "../phone-dk";
import { parseSearchPostcode, searchPostcodePrefix } from "../postcode";
import { slugifyDa } from "../slugify";
import {
	dkDisplayId,
	dkFacilitySlug,
	dkPharmacyKey,
	dkPharmacyNumberOf,
	dkUrlKey,
	isValidDkSourceId,
	parseDkFacilitySegment,
	parseDkKey,
	parseEstablishmentSegment,
	parseMtKey,
	parseNlKey,
} from "../slugs";
import { DK_PHARMACY } from "../taxonomy/dk";
import {
	DK_MUNICIPALITIES,
	DK_PERMISSION,
	DK_REGIONS,
	DK_SCHEME_IDS,
	denmark,
	dkRegionOfGeonames,
} from "./dk";
import { adapterOfSegment, countryAdapter } from "./index";

describe("the Danish adapter", () => {
	it("serves /dk in Danish, one time zone, pharmacies only", () => {
		expect(countryAdapter("DK")).toBe(denmark);
		expect(adapterOfSegment("dk")).toBe(denmark);
		expect(denmark.defaultLocale).toBe("da");
		expect(denmark.timeZoneOf("1086")).toBe("Europe/Copenhagen");
		expect(denmark.timeZoneOf("751")).toBe("Europe/Copenhagen");
		expect(() => denmark.timeZoneOf("411")).toThrow(RangeError);
		expect(() => denmark.timeZoneOf("1084")).toThrow(RangeError);
		expect(denmark.features).toEqual({ directory: true, booking: false, eIdentityClaim: false });
		expect(denmark.taxonomy.listingSlugFor(DK_PHARMACY, null)).toBe("apoteker");
		expect(DK_SCHEME_IDS).toEqual(["DK-LMST"]);
	});

	it("names its sources with the credit the Medicines Agency asks for", () => {
		expect(denmark.registries.map((source) => source.id)).toEqual([
			"dk-lmst-apoteker",
			"dk-geonames",
			"geonames",
		]);
		const list = denmark.registries.find((source) => source.id === "dk-lmst-apoteker");
		expect(list?.attribution).toBe("Kilde: Lægemiddelstyrelsen");
		expect(list?.licenceUrl).toBe("https://laegemiddelstyrelsen.dk/da/om/ophavsret-og-logo/");
		expect(DK_PERMISSION).toContain("hvis du udtrykkeligt angiver Lægemiddelstyrelsen som kilde");
	});

	it("knows the four regions of 2027 and the 98 municipalities", () => {
		expect(Object.keys(DK_REGIONS)).toEqual(["1081", "1082", "1083", "1086"]);
		expect(Object.keys(DK_MUNICIPALITIES)).toHaveLength(98);
		// The Capital Region and Region Zealand make Region Østdanmark.
		expect(dkRegionOfGeonames("17")).toBe("1086");
		expect(dkRegionOfGeonames("20")).toBe("1086");
		expect(dkRegionOfGeonames("19")).toBe("1081");
		expect(dkRegionOfGeonames("99")).toBeNull();
		expect(dkRegionOfGeonames(null)).toBeNull();
		expect(DK_MUNICIPALITIES["101"]).toBe("København");
		expect(DK_MUNICIPALITIES["411"]).toBeUndefined();
	});

	it("prints a Danish address with the postcode before the postal district", () => {
		expect(
			denmark.address.lines({
				street: "Lille Sct. Pedersstræde 10-12",
				postcode: "8800",
				city: "Viborg",
			}),
		).toEqual(["Lille Sct. Pedersstræde 10-12", "8800 Viborg"]);
		expect(denmark.address.postcode.test("8800")).toBe(true);
		expect(denmark.address.postcode.test("0800")).toBe(false);
	});
});

describe("Danish phone numbers and postcodes", () => {
	it("normalizes published numbers to E.164 and prints them in pairs", () => {
		expect(toE164Dk("33 12 34 56")).toBe("+4533123456");
		expect(toE164Dk("+45 3312 3456")).toBe("+4533123456");
		expect(toE164Dk("0045 20-12-34-56")).toBe("+4520123456");
		expect(toE164Dk("33 12 34 56 / 20 12 34 56")).toBe("+4533123456");
		expect(toE164Dk("1234567")).toBeNull();
		expect(toE164Dk("13 12 34 56")).toBeNull();
		expect(toE164Dk("")).toBeNull();
		expect(formatPhoneDk("+4533123456")).toBe("33 12 34 56");
		expect(formatPhoneDk("+33472000000")).toBe("+33472000000");
	});

	it("writes a postcode as four digits", () => {
		expect(normalizeDkPostcode(" 8800 ")).toBe("8800");
		expect(normalizeDkPostcode("DK-8800")).toBe("8800");
		expect(normalizeDkPostcode("3900")).toBe("3900");
		expect(normalizeDkPostcode("100")).toBeNull();
		expect(normalizeDkPostcode("")).toBeNull();
		expect(normalizeDkPostcode("DK 8800")).toBe("8800");
		expect(normalizeDkPostcode("dk - 8800")).toBe("8800");
		expect(normalizeDkPostcode("DK8800")).toBe("8800");
		expect(normalizeDkPostcode("DK--8800")).toBeNull();
		expect(normalizeDkPostcode("DK-0800")).toBeNull();
		expect(normalizeDkPostcode("SE-8800")).toBeNull();
		expect(normalizeDkPostcode("8800 Viborg")).toBeNull();
	});

	it("reads a long adversarial postcode in linear time", () => {
		// Spaces around a dash after "DK", then a character that fails: a backtracking pattern of
		// optional spaces would take quadratic time on it.
		const spaces = " ".repeat(50_000);
		const started = performance.now();
		expect(normalizeDkPostcode(`DK${spaces}-${spaces}x`)).toBeNull();
		expect(normalizeDkPostcode(`DK${spaces}${spaces}8800!`)).toBeNull();
		expect(normalizeDkPostcode(`DK${spaces}-${spaces}8800`)).toBe("8800");
		expect(performance.now() - started).toBeLessThan(100);
	});

	it("reads a postcode typed in the search, and its start", () => {
		expect(parseSearchPostcode("DK", "8800")).toEqual({ code: "8800" });
		expect(parseSearchPostcode("DK", "Viborg")).toBeNull();
		expect(searchPostcodePrefix("DK", "88")).toBe("88");
		expect(searchPostcodePrefix("DK", "8800")).toBeNull();
		// Another market's postcode is never read as a Danish one.
		expect(parseSearchPostcode("DK", "75008")).toBeNull();
	});
});

describe("Danish keys", () => {
	it("keys a pharmacy by its number, a branch by both", () => {
		expect(dkPharmacyKey("3", "")).toBe("3");
		expect(dkPharmacyKey(3, null)).toBe("3");
		expect(dkPharmacyKey("003", "01")).toBe("3f1");
		expect(dkPharmacyKey("370", "2")).toBe("370f2");
		expect(dkPharmacyKey("", "1")).toBeNull();
		expect(dkPharmacyKey("x", "")).toBeNull();
		expect(dkPharmacyKey("3", "x")).toBeNull();
		expect(dkPharmacyNumberOf("3f1")).toBe("3");
		expect(dkDisplayId("3f1")).toBe("3-1");
		expect(dkDisplayId("3")).toBe("3");
		expect(isValidDkSourceId("DK-LMST", "3f1")).toBe(true);
		expect(isValidDkSourceId("DK-LMST", "03")).toBe(false);
		expect(isValidDkSourceId("DK-XX", "3")).toBe(false);
	});

	it("writes a page's URL with the Danish letters spelled out", () => {
		expect(slugifyDa("Høje-Taastrup Tårnby Næstved")).toBe("hoeje-taastrup-taarnby-naestved");
		expect(dkUrlKey("3f1")).toBe("ap3f1");
		expect(dkFacilitySlug("Viborg Svane Apotek", "3")).toBe("viborg-svane-apotek-ap3");
		expect(dkFacilitySlug("Viborg Rådhus Apotek", "3f1")).toBe("viborg-raadhus-apotek-ap3f1");
		expect(dkFacilitySlug("Kolding Løve Apotek", "5")).toBe("kolding-loeve-apotek-ap5");
	});

	it("reads the key a page URL ends with, and nothing else", () => {
		expect(parseDkKey("AP3F1")).toEqual({ idScheme: "DK-LMST", nationalId: "3f1" });
		expect(parseDkKey("ap0")).toBeNull();
		expect(parseDkKey("dl001")).toBeNull();
		expect(parseDkFacilitySegment("viborg-svane-apotek-ap3")).toEqual({
			idScheme: "DK-LMST",
			nationalId: "3",
			namePart: "viborg-svane-apotek",
		});
		expect(parseDkFacilitySegment("ap3f1")?.namePart).toBe("");
		expect(parseDkFacilitySegment("viborg-svane-apotek")).toBeNull();
		expect(parseDkFacilitySegment("Viborg-ap3")).toBeNull();
		// Another market's parser never reads a Danish key, nor Denmark's another's.
		expect(parseMtKey("ap3")).toBeNull();
		expect(parseNlKey("ap3")).toBeNull();
		expect(parseEstablishmentSegment("viborg-svane-apotek-ap3")).toBeNull();
		expect(parseDkKey("a000018005195")).toBeNull();
	});
});
