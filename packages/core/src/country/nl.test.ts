import { describe, expect, it } from "vitest";
import { formatPhoneNl, normalizeNlPostcode, toE164Nl } from "../phone-nl";
import { parseSearchPostcode, searchPostcodePrefix } from "../postcode";
import {
	isValidNlSourceId,
	nlFacilitySlug,
	nlUrlKey,
	parseNlFacilitySegment,
	parseNlKey,
} from "../slugs";
import { NL_PHARMACY } from "../taxonomy/nl";
import { adapterOfSegment, countryAdapter } from "./index";
import { NL_PROVINCES, NL_SCHEME_IDS, netherlands, nlProvinceOfCode } from "./nl";

describe("the Dutch adapter", () => {
	it("serves /nl in Dutch, one time zone, facilities only", () => {
		expect(countryAdapter("NL")).toBe(netherlands);
		expect(adapterOfSegment("nl")).toBe(netherlands);
		expect(netherlands.defaultLocale).toBe("nl");
		expect(netherlands.timeZoneOf("27")).toBe("Europe/Amsterdam");
		expect(netherlands.timeZoneOf("0363")).toBe("Europe/Amsterdam");
		expect(() => netherlands.timeZoneOf("99")).toThrow(RangeError);
		expect(netherlands.features).toEqual({
			directory: true,
			booking: false,
			eIdentityClaim: false,
		});
		expect(netherlands.taxonomy.listingSlugFor(NL_PHARMACY, null)).toBe("apotheek");
		expect(NL_SCHEME_IDS).toEqual(["NL-KVK", "NL-IGJ", "NL-RIVM", "NL-HAP"]);
	});

	it("names its sources with the credits they ask for", () => {
		const ids = netherlands.registries.map((source) => source.id);
		expect(ids).toEqual([
			"nl-igj-apotheken",
			"nl-rivm-ziekenhuizen",
			"nl-rivm-huisartsenposten",
			"nl-cbs-gebieden",
			"nl-pdok-bag",
			"geonames",
		]);
		const rivm = netherlands.registries.find((source) => source.id === "nl-rivm-ziekenhuizen");
		expect(rivm?.attribution).toBe("Bron: VZinfo.nl, RIVM");
		expect(rivm?.asOf).toBe("2026-03");
		const posts = netherlands.registries.find((source) => source.id === "nl-rivm-huisartsenposten");
		expect(posts?.attribution).toMatch(/^Bron: VZinfo\.nl, RIVM/);
		expect(posts?.attribution).toContain("InEen");
		expect(posts?.asOf).toBe("2025-12");
		const igj = netherlands.registries.find((source) => source.id === "nl-igj-apotheken");
		expect(igj?.licence).toContain("CC0 1.0");
	});

	it("knows the twelve provinces by CBS's code", () => {
		expect(Object.keys(NL_PROVINCES)).toHaveLength(12);
		expect(nlProvinceOfCode("PV27")).toBe("27");
		expect(nlProvinceOfCode("21")).toBe("21");
		expect(NL_PROVINCES["21"]).toBe("Fryslân");
		expect(nlProvinceOfCode("PV99")).toBeNull();
		expect(nlProvinceOfCode(null)).toBeNull();
	});

	it("prints a Dutch address with the postcode before the town", () => {
		expect(
			netherlands.address.lines({
				street: "Drie Kolommenplein 1 A",
				postcode: "1431 LA",
				city: "Aalsmeer",
			}),
		).toEqual(["Drie Kolommenplein 1 A", "1431 LA Aalsmeer"]);
		expect(netherlands.address.postcode.test("1431 LA")).toBe(true);
		expect(netherlands.address.postcode.test("0431 LA")).toBe(false);
	});
});

describe("Dutch phone numbers and postcodes", () => {
	it("normalizes published numbers to E.164 and prints them the Dutch way", () => {
		expect(toE164Nl("020-1234567")).toBe("+31201234567");
		expect(toE164Nl("+31 (0)6 1234 5678")).toBe("+31612345678");
		expect(toE164Nl("0031 598 123456")).toBe("+31598123456");
		expect(toE164Nl("1234567")).toBeNull();
		expect(toE164Nl("")).toBeNull();
		expect(formatPhoneNl("+31201234567")).toBe("020 123 4567");
		expect(formatPhoneNl("+31612345678")).toBe("06 1234 5678");
		expect(formatPhoneNl("+31598123456")).toBe("0598 123 456");
		expect(formatPhoneNl("+33472000000")).toBe("+33472000000");
	});

	it("writes a postcode as four digits, a space and two capitals", () => {
		expect(normalizeNlPostcode("1431LA")).toBe("1431 LA");
		expect(normalizeNlPostcode(" 1431  la ")).toBe("1431 LA");
		expect(normalizeNlPostcode("X")).toBeNull();
		expect(normalizeNlPostcode("")).toBeNull();
		expect(normalizeNlPostcode("0431 LA")).toBeNull();
	});

	it("reads a postcode typed in the search, its area and its start", () => {
		expect(parseSearchPostcode("NL", "1431 la")).toEqual({ code: "1431 LA", area: "1431" });
		expect(parseSearchPostcode("NL", "1431LA")).toEqual({ code: "1431 LA", area: "1431" });
		expect(parseSearchPostcode("NL", "1431")).toEqual({ code: "1431", area: "1431" });
		expect(parseSearchPostcode("NL", "Aalsmeer")).toBeNull();
		expect(parseSearchPostcode("NL", "LA")).toBeNull();
		expect(searchPostcodePrefix("NL", "14")).toBe("14");
		expect(searchPostcodePrefix("NL", "1431L")).toBe("1431 L");
		expect(searchPostcodePrefix("NL", "1431 LA")).toBeNull();
		// Another market's postcode is never read as a Dutch one.
		expect(parseSearchPostcode("NL", "75008")).toBeNull();
	});
});

describe("Dutch keys", () => {
	it("keys a pharmacy by its KvK establishment number, else by a derived key, a hospital by RIVM's number", () => {
		expect(isValidNlSourceId("NL-KVK", "000018005195")).toBe(true);
		expect(isValidNlSourceId("NL-KVK", "18005195")).toBe(false);
		expect(isValidNlSourceId("NL-IGJ", "3fa9c01b2e")).toBe(true);
		expect(isValidNlSourceId("NL-RIVM", "101804")).toBe(true);
		expect(isValidNlSourceId("NL-XX", "101804")).toBe(false);
		expect(nlUrlKey("NL-KVK", "000018005195")).toBe("a000018005195");
		expect(nlFacilitySlug("Apotheek Groen Aalsmeer", "NL-KVK", "000018005195")).toBe(
			"apotheek-groen-aalsmeer-a000018005195",
		);
		expect(nlFacilitySlug("Apotheek Prinses Máxima Centrum", "NL-IGJ", "3fa9c01b2e")).toBe(
			"apotheek-prinses-maxima-centrum-x3fa9c01b2e",
		);
		expect(nlFacilitySlug("Admiraal De Ruyter Ziekenhuis Goes", "NL-RIVM", "101804")).toBe(
			"admiraal-de-ruyter-ziekenhuis-goes-z101804",
		);
		// A GP out-of-hours post: its number on RIVM's map.
		expect(isValidNlSourceId("NL-HAP", "7")).toBe(true);
		expect(isValidNlSourceId("NL-HAP", "135")).toBe(true);
		expect(isValidNlSourceId("NL-HAP", "07")).toBe(false);
		expect(isValidNlSourceId("NL-HAP", "12345")).toBe(false);
		expect(nlFacilitySlug("Huisartsenpost ’s-Hertogenbosch", "NL-HAP", "67")).toBe(
			"huisartsenpost-s-hertogenbosch-h67",
		);
	});

	it("reads the key a page URL ends with, and nothing else", () => {
		expect(parseNlKey("A000018005195")).toEqual({
			idScheme: "NL-KVK",
			nationalId: "000018005195",
		});
		expect(parseNlKey("z101804")).toEqual({ idScheme: "NL-RIVM", nationalId: "101804" });
		expect(parseNlKey("x3fa9c01b2e")).toEqual({ idScheme: "NL-IGJ", nationalId: "3fa9c01b2e" });
		expect(parseNlKey("z1018")).toBeNull();
		expect(parseNlKey("h67")).toEqual({ idScheme: "NL-HAP", nationalId: "67" });
		expect(parseNlKey("h0")).toBeNull();
		expect(parseNlFacilitySegment("apotheek-groen-aalsmeer-a000018005195")).toEqual({
			idScheme: "NL-KVK",
			nationalId: "000018005195",
			namePart: "apotheek-groen-aalsmeer",
		});
		expect(parseNlFacilitySegment("z101804")?.namePart).toBe("");
		expect(parseNlFacilitySegment("apotheek-groen")).toBeNull();
		expect(parseNlFacilitySegment("Apotheek-z101804")).toBeNull();
	});
});
