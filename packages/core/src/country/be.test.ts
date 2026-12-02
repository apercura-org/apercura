import { describe, expect, it } from "vitest";
import { formatPhoneBe, isBeMobile, normalizeBePostcode, toE164Be } from "../phone-be";
import { parseSearchPostcode, searchPostcodePrefix } from "../postcode";
import {
	beDisplayId,
	beFacilitySlug,
	beUrlKey,
	isValidBeSourceId,
	parseBeFacilitySegment,
	parseBeKey,
	parseNlFacilitySegment,
} from "../slugs";
import { BE_CARE_HOME, BE_HOSPITAL } from "../taxonomy/be";
import {
	BE_BRUSSELS_MUNICIPALITIES,
	BE_PROVINCES,
	BE_SCHEME_IDS,
	belgium,
	beProvinceOfGeonames,
} from "./be";
import { adapterOfSegment, countryAdapter } from "./index";

describe("the Belgian adapter", () => {
	it("serves /be in Dutch first, one time zone, facilities only", () => {
		expect(countryAdapter("BE")).toBe(belgium);
		expect(adapterOfSegment("be")).toBe(belgium);
		expect(belgium.defaultLocale).toBe("nl");
		expect(belgium.timeZoneOf("10000")).toBe("Europe/Brussels");
		expect(belgium.timeZoneOf("04000")).toBe("Europe/Brussels");
		expect(belgium.timeZoneOf("44021")).toBe("Europe/Brussels");
		expect(() => belgium.timeZoneOf("VAN")).toThrow(RangeError);
		expect(belgium.features).toEqual({ directory: true, booking: false, eIdentityClaim: false });
		expect(belgium.taxonomy.listingSlugFor(BE_CARE_HOME, null)).toBe("woonzorgcentra");
		expect(belgium.taxonomy.listingSlugFor(BE_HOSPITAL, null)).toBe("ziekenhuizen");
		expect(BE_SCHEME_IDS).toEqual(["BE-VAZG", "BE-AVIQ", "BE-RIZIV"]);
	});

	it("names its sources with the credits they ask for", () => {
		expect(belgium.registries.map((source) => source.id)).toEqual([
			"be-vazg-zorg",
			"be-aviq-aines",
			"be-inami-mm",
			"be-geonames",
			"geonames",
		]);
		// INAMI's terms: free re-use, the source named.
		const inami = belgium.registries.find((source) => source.id === "be-inami-mm");
		expect(inami?.licence).toContain("moyennant mention de la source");
		expect(inami?.licenceUrl).toBe("https://www.inami.fgov.be/fr/disclaimer");
		expect(inami?.attributions?.fr).toMatch(/^Source : INAMI/);
		expect(inami?.attributions?.nl).toMatch(/^Bron: RIZIV/);
		const flanders = belgium.registries.find((source) => source.id === "be-vazg-zorg");
		expect(flanders?.attribution).toBe("Bron: VAZG");
		expect(flanders?.licence).toContain("Modellicentie voor gratis hergebruik");
		const wallonia = belgium.registries.find((source) => source.id === "be-aviq-aines");
		expect(wallonia?.licence).toContain("CC BY 4.0");
		expect(wallonia?.attributions?.fr).toContain("AViQ");
		expect(wallonia?.attributions?.nl).toContain("bewerkt door Apercura");
	});

	it("knows the ten provinces and the Brussels-Capital Region by their NIS code", () => {
		expect(Object.keys(BE_PROVINCES)).toHaveLength(11);
		expect(beProvinceOfGeonames("VAN")).toBe("10000");
		expect(beProvinceOfGeonames("wlg")).toBe("60000");
		expect(beProvinceOfGeonames("BRU")).toBe("04000");
		expect(beProvinceOfGeonames("XX")).toBeNull();
		expect(beProvinceOfGeonames(null)).toBeNull();
		expect(new Set(Object.values(BE_PROVINCES).map((province) => province.slug)).size).toBe(11);
		expect(Object.keys(BE_BRUSSELS_MUNICIPALITIES)).toHaveLength(19);
		expect(BE_BRUSSELS_MUNICIPALITIES["21004"]).toBe("Bruxelles / Brussel");
	});

	it("prints a Belgian address with the postcode before the municipality", () => {
		expect(
			belgium.address.lines({ street: "Groenebriel 1", postcode: "9000", city: "Gent" }),
		).toEqual(["Groenebriel 1", "9000 Gent"]);
	});
});

describe("Belgian phone numbers and postcodes", () => {
	it("normalizes published numbers to E.164", () => {
		expect(toE164Be("+32-71-655437")).toBe("+3271655437");
		expect(toE164Be("071/65.54.37")).toBe("+3271655437");
		expect(toE164Be("02 123 45 67")).toBe("+3221234567");
		expect(toE164Be("+32 (0)2 123 45 67")).toBe("+3221234567");
		expect(toE164Be("0032 9 123 45 67")).toBe("+3291234567");
		expect(toE164Be("0470 12 34 56")).toBe("+32470123456");
		expect(toE164Be("071 65 54 37 - 071 65 54 38")).toBe("+3271655437");
		expect(toE164Be("+33 1 23 45 67 89")).toBe("+33123456789");
		expect(toE164Be("12345")).toBeNull();
		expect(toE164Be("")).toBeNull();
		expect(toE164Be(null)).toBeNull();
	});

	it("tells a mobile from a fixed line", () => {
		expect(isBeMobile("+32470123456")).toBe(true);
		expect(isBeMobile("+3271655437")).toBe(false);
		expect(isBeMobile("+3241234567")).toBe(false);
	});

	it("prints numbers the Belgian way", () => {
		expect(formatPhoneBe("+3221234567")).toBe("02 123 45 67");
		expect(formatPhoneBe("+3291234567")).toBe("09 123 45 67");
		expect(formatPhoneBe("+3271655437")).toBe("071 65 54 37");
		expect(formatPhoneBe("+32470123456")).toBe("0470 12 34 56");
		expect(formatPhoneBe("+3280012345")).toBe("0800 12345");
		expect(formatPhoneBe("+33123456789")).toBe("+33123456789");
	});

	it("reads postcodes as published", () => {
		expect(normalizeBePostcode("9000")).toBe("9000");
		expect(normalizeBePostcode(5650)).toBe("5650");
		expect(normalizeBePostcode("B-1000")).toBe("1000");
		expect(normalizeBePostcode("BE 1000")).toBe("1000");
		expect(normalizeBePostcode("0999")).toBeNull();
		expect(normalizeBePostcode("10000")).toBeNull();
		expect(normalizeBePostcode(null)).toBeNull();
	});

	it("reads a four-digit postcode in the search only on Belgium's pages", () => {
		expect(parseSearchPostcode("BE", "9000")).toEqual({ code: "9000" });
		expect(parseSearchPostcode("BE", "B-1000")).toEqual({ code: "1000" });
		expect(parseSearchPostcode("BE", "BE 4000")).toEqual({ code: "4000" });
		expect(parseSearchPostcode("BE", "0999")).toBeNull();
		expect(parseSearchPostcode("BE", "75008")).toBeNull();
		expect(searchPostcodePrefix("BE", "90")).toBe("90");
		// The same four digits are Austria's, Switzerland's or the Netherlands' on their pages.
		expect(parseSearchPostcode("AT", "9000")).toEqual({ code: "9000" });
		expect(parseSearchPostcode("CH", "9000")).toEqual({ code: "9000" });
		expect(parseSearchPostcode("NL", "9000")).toEqual({ code: "9000", area: "9000" });
		expect(parseSearchPostcode("FR", "9000")).toBeNull();
	});
});

describe("Belgian page keys", () => {
	it("keys a Flemish site and a Walloon care home apart", () => {
		expect(isValidBeSourceId("BE-VAZG", "10265")).toBe(true);
		expect(isValidBeSourceId("BE-VAZG", "10265s3fa9c0")).toBe(true);
		expect(isValidBeSourceId("BE-VAZG", "0265")).toBe(false);
		expect(isValidBeSourceId("BE-AVIQ", "193088113")).toBe(true);
		expect(isValidBeSourceId("BE-AVIQ", "MR/193088113")).toBe(false);
		expect(isValidBeSourceId("BE-XX", "1")).toBe(false);
		expect(beUrlKey("BE-VAZG", "10265")).toBe("v10265");
		expect(beUrlKey("BE-AVIQ", "193088113")).toBe("w193088113");
	});

	it("builds and reads page slugs", () => {
		expect(beFacilitySlug("Résidence des Saules", "BE-AVIQ", "193088113")).toBe(
			"residence-des-saules-w193088113",
		);
		expect(beFacilitySlug("Campus Elim", "BE-VAZG", "10265s3fa9c0")).toBe(
			"campus-elim-v10265s3fa9c0",
		);
		expect(parseBeFacilitySegment("campus-elim-v10265s3fa9c0")).toEqual({
			idScheme: "BE-VAZG",
			nationalId: "10265s3fa9c0",
			namePart: "campus-elim",
		});
		expect(parseBeFacilitySegment("w193088113")).toEqual({
			idScheme: "BE-AVIQ",
			nationalId: "193088113",
			namePart: "",
		});
		expect(parseBeKey("V10265")).toEqual({ idScheme: "BE-VAZG", nationalId: "10265" });
		expect(beFacilitySlug("Maison Médicale du Midi", "BE-RIZIV", "82653106")).toBe(
			"maison-medicale-du-midi-r82653106",
		);
		expect(parseBeKey("r82653106")).toEqual({ idScheme: "BE-RIZIV", nationalId: "82653106" });
		expect(parseBeKey("r8265310")).toBeNull();
		expect(parseBeFacilitySegment("residence-193088113")).toBeNull();
		expect(parseBeFacilitySegment("Campus-v10265")).toBeNull();
		// A Dutch page key is never a Belgian one, nor the reverse.
		expect(parseBeFacilitySegment("voorbeeldapotheek-a990000000001")).toBeNull();
		expect(parseNlFacilitySegment("campus-elim-v10265")).toBeNull();
	});

	it("prints the number each publisher prints", () => {
		expect(beDisplayId("BE-VAZG", "10265")).toBe("VAZG10265");
		expect(beDisplayId("BE-VAZG", "10265s3fa9c0")).toBe("VAZG10265");
		expect(beDisplayId("BE-AVIQ", "193088113")).toBe("193088113");
		expect(beDisplayId("BE-RIZIV", "82653106")).toBe("82653106");
	});
});
