import { describe, expect, it } from "vitest";
import {
	formatPhoneSk,
	isSkMobile,
	normalizeSkPostcode,
	phonesSk,
	SK_POSTCODE,
	toE164Sk,
} from "../phone-sk";
import { parseSearchPostcode, searchPostcodePrefix } from "../postcode";
import {
	isValidSkSourceId,
	parseBeFacilitySegment,
	parseSkFacilitySegment,
	parseSkKey,
	skFacilitySlug,
	skUrlKey,
} from "../slugs";
import { SK_GP, SK_PHARMACY } from "../taxonomy/sk";
import { adapterOfSegment, countryAdapter } from "./index";
import {
	SK_COVERED_REGIONS,
	SK_REGIONS,
	SK_SCHEME_IDS,
	SK_TTSK_FACILITIES_AS_OF,
	skRegionOfDistrict,
	slovakia,
} from "./sk";

describe("the Slovak adapter", () => {
	it("serves /sk in Slovak, one time zone, facilities only", () => {
		expect(countryAdapter("SK")).toBe(slovakia);
		expect(adapterOfSegment("sk")).toBe(slovakia);
		expect(slovakia.defaultLocale).toBe("sk");
		expect(slovakia.timeZoneOf("SK032")).toBe("Europe/Bratislava");
		expect(slovakia.timeZoneOf("604")).toBe("Europe/Bratislava");
		expect(slovakia.timeZoneOf("518263")).toBe("Europe/Bratislava");
		expect(() => slovakia.timeZoneOf("BB")).toThrow(RangeError);
		expect(slovakia.features).toEqual({ directory: true, booking: false, eIdentityClaim: false });
		expect(slovakia.taxonomy.listingSlugFor(SK_GP, null)).toBe("vseobecni-lekari-pre-dospelych");
		expect(slovakia.taxonomy.listingSlugFor(SK_PHARMACY, null)).toBe("lekarne");
		expect(SK_SCHEME_IDS).toEqual(["SK-BBSK", "SK-BBSK-LEK", "SK-TTSK", "SK-TTSK-LEK"]);
	});

	it("names its four regional layers under CC BY, Trnava's with its date", () => {
		expect(slovakia.registries.map((source) => source.id)).toEqual([
			"sk-bbsk-zariadenia",
			"sk-bbsk-lekarne",
			"sk-ttsk-zariadenia",
			"sk-ttsk-lekarne",
			"sk-geonames",
			"geonames",
		]);
		for (const source of slovakia.registries) {
			expect(source.licence).toContain("CC BY 4.0");
			expect(source.attribution).toBeTruthy();
		}
		const bbsk = slovakia.registries.find((source) => source.id === "sk-bbsk-zariadenia");
		expect(bbsk?.attribution).toContain("Banskobystrický samosprávny kraj");
		expect(bbsk?.asOf).toBeUndefined();
		const ttsk = slovakia.registries.find((source) => source.id === "sk-ttsk-zariadenia");
		expect(ttsk?.attribution).toContain("Trnavský samosprávny kraj");
		expect(ttsk?.asOf).toBe(SK_TTSK_FACILITIES_AS_OF);
	});

	it("knows the eight regions, two of them covered", () => {
		expect(Object.keys(SK_REGIONS)).toHaveLength(8);
		expect(SK_REGIONS.SK032?.name).toBe("Banskobystrický kraj");
		expect(skRegionOfDistrict("604")).toBe("SK032");
		expect(skRegionOfDistrict("207")).toBe("SK021");
		expect(skRegionOfDistrict("101")).toBe("SK010");
		expect(skRegionOfDistrict("811")).toBe("SK042");
		expect(skRegionOfDistrict("901")).toBeNull();
		expect(SK_COVERED_REGIONS).toEqual(["SK032", "SK021"]);
	});
});

describe("Slovak page keys", () => {
	it("ends a page URL with its list's letters and key", () => {
		expect(skUrlKey("SK-BBSK", "3fa9c01b2e")).toBe("b3fa9c01b2e");
		expect(skUrlKey("SK-BBSK-LEK", "14019")).toBe("bl14019");
		expect(skUrlKey("SK-TTSK", "26863")).toBe("t26863");
		expect(skUrlKey("SK-TTSK-LEK", "11719")).toBe("tl11719");
		expect(skFacilitySlug("Lekáreň PRI STANICI", "SK-TTSK-LEK", "11719")).toBe(
			"lekaren-pri-stanici-tl11719",
		);
		expect(skFacilitySlug("Chirurgická ambulancia, Ľubietová", "SK-BBSK", "0a1b2c3d4e")).toBe(
			"chirurgicka-ambulancia-lubietova-b0a1b2c3d4e",
		);
	});

	it("reads each key back, the two-letter lists first", () => {
		expect(parseSkKey("bl14019")).toEqual({ idScheme: "SK-BBSK-LEK", nationalId: "14019" });
		expect(parseSkKey("tl11719")).toEqual({ idScheme: "SK-TTSK-LEK", nationalId: "11719" });
		expect(parseSkKey("t26863")).toEqual({ idScheme: "SK-TTSK", nationalId: "26863" });
		expect(parseSkKey("B3FA9C01B2E")).toEqual({ idScheme: "SK-BBSK", nationalId: "3fa9c01b2e" });
		expect(parseSkKey("b123")).toBeNull();
		expect(parseSkKey("v10265")).toBeNull();
		expect(parseSkFacilitySegment("lekaren-pri-stanici-tl11719")).toEqual({
			idScheme: "SK-TTSK-LEK",
			nationalId: "11719",
			namePart: "lekaren-pri-stanici",
		});
		expect(parseSkFacilitySegment("Lekaren-tl11719")).toBeNull();
		expect(isValidSkSourceId("SK-TTSK", "26863")).toBe(true);
		expect(isValidSkSourceId("SK-TTSK", "026863")).toBe(false);
		expect(isValidSkSourceId("SK-XX", "1")).toBe(false);
	});

	it("never reads as a Belgian page", () => {
		expect(parseBeFacilitySegment("lekaren-pri-stanici-tl11719")).toBeNull();
	});
});

describe("Slovak phone numbers", () => {
	it("normalizes published numbers to E.164", () => {
		expect(toE164Sk("+421 455459074")).toBe("+421455459074");
		expect(toE164Sk("02/77270107, 048/8775007")).toBe("+421277270107");
		expect(phonesSk("02/77270107, 048/8775007")).toEqual(["+421277270107", "+421488775007"]);
		expect(toE164Sk("0917020184")).toBe("+421917020184");
		expect(toE164Sk("00421 2 1234 5678")).toBe("+421212345678");
		expect(toE164Sk("045672272")).toBeNull();
		expect(toE164Sk("+420 777 123 456")).toBe("+420777123456");
		expect(toE164Sk("")).toBeNull();
	});

	it("splits a list on punctuation, line breaks and lone separator words", () => {
		expect(phonesSk("048/415 51 90 a 0905 123 456")).toEqual(["+421484155190", "+421905123456"]);
		expect(phonesSk("02 1234 5678  alebo  033 123 45 67")).toEqual([
			"+421212345678",
			"+421331234567",
		]);
		expect(phonesSk("048 415 51 90 / 033 123 45 67 - 02 1234 5678")).toEqual([
			"+421484155190",
			"+421331234567",
			"+421212345678",
		]);
		expect(phonesSk("048 415 51 90; 033 123 45 67\n02 1234 5678")).toHaveLength(3);
		expect(phonesSk("048 415 51 90 A 0905 123 456")).toHaveLength(2);
	});

	it("reads an adversarial text in linear time", () => {
		// Long runs of spaces around (and without) a separator word: quadratic with a regex such
		// as `\s+a\s+`, a single pass here.
		const spaces = " ".repeat(200_000);
		const texts = [
			`0${spaces}x`,
			`0${spaces}a${spaces}`,
			`${"a ".repeat(100_000)}!`,
			"\t".repeat(200_000),
		];
		const start = performance.now();
		for (const text of texts) expect(phonesSk(text)).toEqual([]);
		expect(performance.now() - start).toBeLessThan(1_000);
	});

	it("tells a mobile from a fixed line", () => {
		expect(isSkMobile("+421917020184")).toBe(true);
		expect(isSkMobile("+421455459074")).toBe(false);
	});

	it("prints numbers the Slovak way", () => {
		expect(formatPhoneSk("+421455459074")).toBe("045 545 90 74");
		expect(formatPhoneSk("+421277270107")).toBe("02 7727 0107");
		expect(formatPhoneSk("+421917020184")).toBe("0917 020 184");
		expect(formatPhoneSk("+33472000000")).toBe("+33472000000");
	});
});

describe("Slovak postcodes", () => {
	it("writes them `974 01`", () => {
		expect(normalizeSkPostcode("97401")).toBe("974 01");
		expect(normalizeSkPostcode("974 01")).toBe("974 01");
		expect(normalizeSkPostcode("SK-010 01")).toBe("010 01");
		expect(normalizeSkPostcode(96212)).toBe("962 12");
		expect(normalizeSkPostcode("1234")).toBeNull();
		expect(normalizeSkPostcode("12345")).toBeNull();
		expect(SK_POSTCODE.test("974 01")).toBe(true);
		expect(SK_POSTCODE.test("97401")).toBe(false);
	});

	it("reads one in the search only on Slovak pages", () => {
		expect(parseSearchPostcode("SK", "97401")).toEqual({ code: "974 01" });
		expect(parseSearchPostcode("SK", "974 01")).toEqual({ code: "974 01" });
		expect(parseSearchPostcode("SK", "010 01")).toEqual({ code: "010 01" });
		expect(parseSearchPostcode("SK", "75008")).toBeNull();
		expect(searchPostcodePrefix("SK", "974")).toBe("974");
		expect(searchPostcodePrefix("SK", "9740")).toBe("974 0");
		// The same digits are a Czech postcode on Czech pages, never moved to Slovakia.
		expect(parseSearchPostcode("CZ", "97401")).toBeNull();
	});
});
