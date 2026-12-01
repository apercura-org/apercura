import { describe, expect, it } from "vitest";
import { claimPolicyOf } from "../claims";
import { formatPhoneHr, normalizeHrPostcode, toE164Hr } from "../phone-hr";
import {
	HR_FACILITY_ID_SCHEMES,
	HR_ID_SCHEME,
	hrFacilitySlug,
	hrPractitionerSlug,
	isValidHrSourceId,
	parseAtPractitionerSegment,
	parseCyFacilitySegment,
	parseCzFacilitySegment,
	parseHrKey,
	parseHrPractitionerSegment,
	parseNlFacilitySegment,
	parsePractitionerSegment,
	parseSiPractitionerSegment,
	slugifyHr,
} from "../slugs";
import { isHrListingSlug } from "../taxonomy/hr";
import {
	adapterOfSegment,
	croatia,
	HR_COUNTIES,
	HR_DOCTOR_LIST_IDS,
	HR_FACILITY_LIST_IDS,
	HR_LIST_IDS,
	HR_STREET_SOURCE_IDS,
	HZZO_LISTS_PAGE,
} from "./index";

describe("the Croatian adapter", () => {
	it("is a Croatian-language directory market without booking or e-identity claims", () => {
		expect(croatia.code).toBe("HR");
		expect(croatia.segment).toBe("hr");
		expect(croatia.defaultLocale).toBe("hr");
		expect(croatia.features).toEqual({ directory: true, booking: false, eIdentityClaim: false });
		expect(adapterOfSegment("hr")).toBe(croatia);
		expect(claimPolicyOf("HR").methods).toEqual(["document"]);
	});

	it("claims no health-data hosting certification", () => {
		expect(croatia.healthDataHosting.regime).not.toBe("HDS");
		expect(croatia.healthDataHosting.basis).toMatch(/^No hosting certification/);
	});

	it("has one time zone and refuses codes that are not counties or GeoNames places", () => {
		expect(croatia.timeZones).toEqual(["Europe/Zagreb"]);
		for (const code of ["1", "17", "21", "3190259"]) {
			expect(croatia.timeZoneOf(code)).toBe("Europe/Zagreb");
		}
		for (const code of ["0", "22", "HR01", ""]) {
			expect(() => croatia.timeZoneOf(code), code).toThrow(RangeError);
		}
	});

	it("knows the twenty counties and the City of Zagreb", () => {
		expect(Object.keys(HR_COUNTIES)).toHaveLength(21);
		expect(HR_COUNTIES["17"]).toBe("Splitsko-dalmatinska");
		expect(HR_COUNTIES["21"]).toBe("Grad Zagreb");
	});

	it("names the insurer's lists under its Otvorena dozvola, and GeoNames under CC BY 4.0", () => {
		expect(croatia.registries.map((source) => source.id)).toEqual([
			...HR_LIST_IDS,
			"hr-geonames",
			...HR_STREET_SOURCE_IDS,
		]);
		// Zagreb's streets: the DGU's addresses and the City's districts, under the Government's
		// Otvorena dozvola, with the sentence it asks for.
		for (const id of HR_STREET_SOURCE_IDS) {
			const source = croatia.registries.find((item) => item.id === id);
			expect(source?.provides).toEqual(["places"]);
			expect(source?.licenceUrl).toBe("https://data.gov.hr/otvorena-dozvola");
			expect(source?.attribution).toBe(
				"Sadrži informacije tijela javne vlasti u skladu s Otvorenom dozvolom",
			);
		}
		expect(HR_LIST_IDS).toEqual([...HR_DOCTOR_LIST_IDS, ...HR_FACILITY_LIST_IDS]);
		for (const id of HR_LIST_IDS) {
			const list = croatia.registries.find((source) => source.id === id);
			expect(list?.provides).toEqual(
				(HR_FACILITY_LIST_IDS as readonly string[]).includes(id)
					? ["establishments", "activities"]
					: ["practitioners", "activities"],
			);
			expect(list?.url).toBe(HZZO_LISTS_PAGE);
			expect(list?.licence).toContain("Otvorena dozvola");
			expect(list?.attribution).toBe(
				"Sadrži informacije tijela javne vlasti u skladu s Otvorenom dozvolom",
			);
		}
		const places = croatia.registries.find((source) => source.id === "hr-geonames");
		expect(places?.provides).toEqual(["places"]);
		expect(places?.licence).toContain("CC BY 4.0");
	});

	it("keys a doctor by the insurer's seven-digit code, in a segment no other market parses", () => {
		expect(croatia.practitionerIds.map((scheme) => scheme.id)).toEqual([
			HR_ID_SCHEME,
			...HR_FACILITY_ID_SCHEMES,
		]);
		expect(isValidHrSourceId("0185671")).toBe(true);
		expect(isValidHrSourceId("185671")).toBe(false);
		expect(isValidHrSourceId("01856710")).toBe(false);
		const slug = hrPractitionerSlug("Biserka", "Hirkić", "0189227");
		expect(slug).toBe("biserka-hirkic-hr0189227");
		expect(parseHrPractitionerSegment(slug)).toEqual({
			idScheme: HR_ID_SCHEME,
			nationalId: "0189227",
			namePart: "biserka-hirkic",
		});
		expect(parseHrPractitionerSegment("hr0189227")?.namePart).toBe("");
		expect(parseHrPractitionerSegment("biserka-hirkic-0189227")).toBeNull();
		expect(parseHrPractitionerSegment("biserka-hirkic-hr189227")).toBeNull();
		expect(parseCzFacilitySegment(slug)).toBeNull();
		expect(parseAtPractitionerSegment(slug)).toBeNull();
		expect(parsePractitionerSegment(slug)).toBeNull();
		expect(parseSiPractitionerSegment(slug)).toBeNull();
		expect(hrPractitionerSlug("", "", "0000007")).toBe("hr0000007");
	});

	it("keys an establishment by its code after a letter naming its list, never as a doctor", () => {
		expect(HR_FACILITY_ID_SCHEMES).toEqual([
			"HR-HZZO-SKZZ",
			"HR-HZZO-FIZIO",
			"HR-HZZO-NJEGA",
			"HR-HZZO-LAB",
			"HR-HZZO-LJEK",
			"HR-HZZO-BOL",
		]);
		expect(parseHrKey("hrp3fa9c01b2e")).toEqual({
			idScheme: "HR-HZZO-LJEK",
			nationalId: "3fa9c01b2e",
		});
		expect(parseHrKey("HRB3FA9C01B2E")?.idScheme).toBe("HR-HZZO-BOL");
		expect(parseHrKey("hrp3fa9c01b2")).toBeNull();
		const slug = hrFacilitySlug("Poliklinika Đurđević", "HR-HZZO-SKZZ", "000103942");
		expect(slug).toBe("poliklinika-durdevic-hrs000103942");
		expect(parseHrPractitionerSegment(slug)).toEqual({
			idScheme: "HR-HZZO-SKZZ",
			nationalId: "000103942",
			namePart: "poliklinika-durdevic",
		});
		expect(parseHrKey("HRN200420046")).toEqual({
			idScheme: "HR-HZZO-NJEGA",
			nationalId: "200420046",
		});
		expect(parseHrKey("hrf200220020")?.idScheme).toBe("HR-HZZO-FIZIO");
		expect(parseHrKey("hrl900019050")?.idScheme).toBe("HR-HZZO-LAB");
		expect(parseHrKey("hr0185671")?.idScheme).toBe(HR_ID_SCHEME);
		// A doctor's seven digits after a list's letter, or nine after `hr`, are nobody's key.
		expect(parseHrKey("hrs0185671")).toBeNull();
		expect(parseHrKey("hr000103942")).toBeNull();
		expect(parseHrKey("hrx000103942")).toBeNull();
		expect(parseHrPractitionerSegment("poliklinika-hrs00010394")).toBeNull();
		expect(hrFacilitySlug("", "HR-HZZO-LAB", "900019050")).toBe("hrl900019050");
		for (const parse of [
			parseCzFacilitySegment,
			parseAtPractitionerSegment,
			parsePractitionerSegment,
			parseSiPractitionerSegment,
			parseCyFacilitySegment,
			parseNlFacilitySegment,
		]) {
			expect(parse(slug), parse.name).toBeNull();
		}
	});

	it("writes Croatian letters without their marks, đ as d", () => {
		expect(slugifyHr("Đurđica Šimić Žagar")).toBe("durdica-simic-zagar");
		expect(slugifyHr("Splitsko-dalmatinska")).toBe("splitsko-dalmatinska");
		expect(slugifyHr("Ćosić")).toBe("cosic");
	});

	it("normalizes and prints Croatian phone numbers", () => {
		expect(toE164Hr("01 234 5678")).toBe("+38512345678");
		expect(toE164Hr("+385 1 234 5678")).toBe("+38512345678");
		expect(toE164Hr("00385 91 123 4567")).toBe("+385911234567");
		expect(toE164Hr("021/123-456")).toBe("+38521123456");
		expect(toE164Hr("0800 1234")).toBe("+3858001234");
		expect(toE164Hr("+43 1 234567")).toBe("+431234567");
		expect(toE164Hr("12345")).toBeNull();
		expect(toE164Hr("")).toBeNull();
		expect(formatPhoneHr("+38512345678")).toBe("01 234 5678");
		expect(formatPhoneHr("+38521123456")).toBe("021 123 456");
		expect(formatPhoneHr("+385911234567")).toBe("091 123 4567");
		expect(formatPhoneHr("+3858001234")).toBe("0800 1234");
		expect(formatPhoneHr("+431234567")).toBe("+431234567");
	});

	it("reads five-digit postcodes and prints an address street first", () => {
		expect(normalizeHrPostcode("10000")).toBe("10000");
		expect(normalizeHrPostcode("HR-21000")).toBe("21000");
		expect(normalizeHrPostcode("21000.0")).toBe("21000");
		expect(normalizeHrPostcode("1000")).toBeNull();
		expect(normalizeHrPostcode("01000")).toBeNull();
		expect(
			croatia.address.lines({ street: "Antuna Mihanovića 8", postcode: "43000", city: "Bjelovar" }),
		).toEqual(["Antuna Mihanovića 8", "43000 Bjelovar"]);
		expect(croatia.address.lines({ street: null, postcode: null, city: "Nova Rača" })).toEqual([
			"Nova Rača",
		]);
		expect(isHrListingSlug("dentalna-medicina")).toBe(true);
	});

	it("names the market's own legal bases", () => {
		const bases = croatia.legalPages.map((page) => page.basis).join(" ");
		expect(bases).toContain("Zakon o elektroničkoj trgovini");
		expect(bases).toContain("NN 42/18");
		expect(bases).not.toMatch(/LCEN|DSGVO|CNIL|ZEPT/);
		expect(croatia.legalPages.map((page) => page.id)).toEqual([
			"legal-notice",
			"privacy",
			"terms",
			"accessibility",
		]);
	});
});
