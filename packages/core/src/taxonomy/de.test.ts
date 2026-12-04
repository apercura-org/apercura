import { describe, expect, it } from "vitest";
import { allAtListingSlugs } from "./at";
import { equivalentListing } from "./care-kinds";
import { allCzListingSlugs } from "./cz";
import {
	allDeListingSlugs,
	allDeTaxonomySlugs,
	DE_CARE_HOME,
	DE_CHILDRENS_HOSPITAL,
	DE_DENTAL_PRACTICE,
	DE_GP_PRACTICE,
	DE_GYNAECOLOGY_PRACTICE,
	DE_HOSPICE,
	DE_HOSPITAL,
	DE_KIND_SLUGS,
	DE_MEDICAL_PRACTICE,
	DE_PHARMACY,
	DE_PRACTICE_KINDS,
	DE_PROFESSIONS,
	DE_PSYCHIATRIC_HOSPITAL,
	DE_REHAB_CLINIC,
	DE_RESERVED_SEGMENTS,
	deHospitalKind,
	deKindSlugOf,
	deListingSlugFor,
	deProfessionOfListingSlug,
	isDeListingSlug,
	isDePractice,
} from "./de";
import { allEsTaxonomySlugs } from "./es";
import { allListingSlugs } from "./fr";
import { allGbListingSlugs } from "./gb";

describe("the German taxonomy", () => {
	it("lists a hospital site by its departments", () => {
		expect(deHospitalKind(["0100", "1500", "2400"], "Klinikum Musterstadt")).toBe(DE_HOSPITAL);
		expect(deHospitalKind(["2900", "3100"], "Klinikum Musterstadt")).toBe(DE_PSYCHIATRIC_HOSPITAL);
		expect(deHospitalKind(["3000", "3060"], "Klinikum Musterstadt")).toBe(DE_PSYCHIATRIC_HOSPITAL);
		expect(deHospitalKind(["1000", "1200", "1300", "3610"], "Klinikum")).toBe(
			DE_CHILDRENS_HOSPITAL,
		);
		// A hospital with a psychiatric and a children's department is a hospital.
		expect(deHospitalKind(["1000", "2900"], "Kinderklinik")).toBe(DE_HOSPITAL);
	});

	it("lists a psychiatric hospital with its neurology, and a children's hospital by its name (#357)", () => {
		// Asklepios Fachklinikum Teupitz: Neurologie, Allgemeine Psychiatrie.
		expect(deHospitalKind(["2800", "2900"], "Asklepios Fachklinikum Teupitz | ")).toBe(
			DE_PSYCHIATRIC_HOSPITAL,
		);
		// Neurology alone, or beside another department, is no psychiatric hospital.
		expect(deHospitalKind(["2800"], "Klinikum Musterstadt")).toBe(DE_HOSPITAL);
		expect(deHospitalKind(["0100", "2800", "2900"], "Klinikum Musterstadt")).toBe(DE_HOSPITAL);
		// AKK Altonaer Kinderkrankenhaus: children's departments beside surgical ones and child
		// psychiatry, none an adult's.
		const akk = ["1000", "1200", "1300", "1700", "2200", "2300", "2600", "3000", "3600"];
		expect(deHospitalKind(akk, "AKK Altonaer Kinderkrankenhaus | ")).toBe(DE_CHILDRENS_HOSPITAL);
		// The same departments under another name, and a children's clinic beside an adults'
		// hospital (internal medicine, general surgery), stay hospitals.
		expect(deHospitalKind(akk, "Klinikum Musterstadt")).toBe(DE_HOSPITAL);
		expect(
			deHospitalKind(
				["0100", "0300", "1000", "1500", "1600", "1700", "1900", "2200"],
				"Bergmannsheil und Kinderklinik Buer | ",
			),
		).toBe(DE_HOSPITAL);
	});

	it("tells a site without departments by its names", () => {
		expect(deHospitalKind([], "Psychiatrische Tagesklinik Musterstadt")).toBe(
			DE_PSYCHIATRIC_HOSPITAL,
		);
		expect(deHospitalKind([], "Musterkliniken | Regio PIA KJP Musterstadt")).toBe(
			DE_PSYCHIATRIC_HOSPITAL,
		);
		expect(deHospitalKind([], "Klinik für Kinder- und Jugendpsychiatrie")).toBe(
			DE_PSYCHIATRIC_HOSPITAL,
		);
		expect(deHospitalKind([], "Kinderkrankenhaus am See")).toBe(DE_CHILDRENS_HOSPITAL);
		expect(deHospitalKind([], "Tagesklinik für Allergie und Hautkrankheiten")).toBe(DE_HOSPITAL);
	});

	it("lists every kind under its own listing", () => {
		expect(deListingSlugFor(DE_HOSPITAL, null)).toBe("krankenhaeuser");
		expect(deListingSlugFor(DE_PSYCHIATRIC_HOSPITAL)).toBe("psychiatrische-kliniken");
		expect(deListingSlugFor(DE_CHILDRENS_HOSPITAL)).toBe("kinderkliniken");
		expect(deListingSlugFor(DE_REHAB_CLINIC)).toBe("reha-kliniken");
		expect(deListingSlugFor(DE_PHARMACY, "2900")).toBe("apotheken");
		expect(deListingSlugFor(DE_CARE_HOME)).toBe("pflegeheime");
		expect(deListingSlugFor(DE_HOSPICE)).toBe("hospize");
		expect(deKindSlugOf(DE_CARE_HOME)).toBe("pflegeheim");
		expect(deProfessionOfListingSlug("hospize")).toBe(DE_HOSPICE);
		// A search typed on another market's pages lands on Germany's care homes and hospices.
		expect(equivalentListing("pflegeheim", "CH", "DE")).toBe("pflegeheime");
		expect(equivalentListing("care-homes", "GB", "DE")).toBe("pflegeheime");
		expect(equivalentListing("hospices", "GB", "DE")).toBe("hospize");
		expect(equivalentListing("pflegeheime", "DE", "FR")).toBe("ehpad");
		expect(deListingSlugFor("XX")).toBeNull();
	});

	it("lists OpenStreetMap's practices by field, and leads other markets' kinds to them (#376)", () => {
		expect(deListingSlugFor(DE_GP_PRACTICE)).toBe("hausarztpraxen");
		expect(deListingSlugFor(DE_DENTAL_PRACTICE)).toBe("zahnarztpraxen");
		expect(deListingSlugFor(DE_MEDICAL_PRACTICE)).toBe("arztpraxen");
		expect(deKindSlugOf(DE_GYNAECOLOGY_PRACTICE)).toBe("frauenarztpraxis");
		expect(DE_PRACTICE_KINDS.every((code) => isDePractice(code) && DE_PROFESSIONS[code])).toBe(
			true,
		);
		expect(isDePractice(DE_HOSPITAL)).toBe(false);
		expect(equivalentListing("medecin-generaliste", "FR", "DE")).toBe("hausarztpraxen");
		expect(equivalentListing("allgemeinmedizin", "AT", "DE")).toBe("hausarztpraxen");
		expect(equivalentListing("dental-practices", "GB", "DE")).toBe("zahnarztpraxen");
		expect(equivalentListing("gynecologue", "FR", "DE")).toBe("frauenarztpraxen");
		expect(equivalentListing("zahnarztpraxen", "DE", "AT")).toBe("zahnaerzte");
		expect(equivalentListing("internistische-praxen", "DE", "FR")).toBe("interniste");
	});

	it("never shares a listing or kind slug with another market, Austria's German ones included", () => {
		const others = new Set([
			...allListingSlugs(),
			...allAtListingSlugs(),
			...allGbListingSlugs(),
			...allCzListingSlugs(),
			...allEsTaxonomySlugs(),
		]);
		expect([...allDeTaxonomySlugs()].filter((slug) => others.has(slug))).toEqual([]);
		for (const slug of allDeListingSlugs()) {
			expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
			expect(isDeListingSlug(slug)).toBe(true);
		}
		for (const segment of DE_RESERVED_SEGMENTS) expect(isDeListingSlug(segment)).toBe(false);
		// A kind is named in the singular, never as a listing.
		for (const slug of Object.values(DE_KIND_SLUGS)) expect(isDeListingSlug(slug)).toBe(false);
		expect(isDeListingSlug("allgemeinmedizin")).toBe(false);
		expect(deProfessionOfListingSlug("apotheken")).toBe(DE_PHARMACY);
		expect(deProfessionOfListingSlug("kardiologie")).toBeUndefined();
		expect(deKindSlugOf(DE_REHAB_CLINIC)).toBe("reha-klinik");
		expect(deKindSlugOf(null)).toBeNull();
		expect(Object.keys(DE_KIND_SLUGS).sort()).toEqual(Object.keys(DE_PROFESSIONS).sort());
	});
});
