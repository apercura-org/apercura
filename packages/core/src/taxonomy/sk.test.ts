import { describe, expect, it } from "vitest";
import { allAtListingSlugs } from "./at";
import { allBeListingSlugs } from "./be";
import { equivalentListing } from "./care-kinds";
import { allChListingSlugs } from "./ch";
import { allCyTaxonomySlugs } from "./cy";
import { allCzListingSlugs } from "./cz";
import { allDeTaxonomySlugs } from "./de";
import { allEeTaxonomySlugs } from "./ee";
import { allEsTaxonomySlugs } from "./es";
import { allFiTaxonomySlugs } from "./fi";
import { allListingSlugs } from "./fr";
import { allGbListingSlugs } from "./gb";
import { allHrListingSlugs } from "./hr";
import { allIeListingSlugs } from "./ie";
import { allItListingSlugs } from "./it";
import { allLtListingSlugs } from "./lt";
import { allLvListingSlugs } from "./lv";
import { allMtListingSlugs } from "./mt";
import { allNlTaxonomySlugs } from "./nl";
import { allNoTaxonomySlugs } from "./no";
import { allPlListingSlugs } from "./pl";
import { allSeTaxonomySlugs } from "./se";
import { allSiListingSlugs } from "./si";
import {
	allSkListingSlugs,
	allSkTaxonomySlugs,
	isSkLeftOutKind,
	isSkListingSlug,
	SK_DEFAULT_PROFESSIONS,
	SK_DENTIST,
	SK_DIAGNOSTICS,
	SK_EMERGENCY,
	SK_GP,
	SK_GYNAECOLOGY,
	SK_HOSPICE,
	SK_HOSPITAL,
	SK_HOSPITAL_PHARMACY,
	SK_KIND_SLUGS,
	SK_MEDICAL_SUPPLIES,
	SK_OPHTHALMOLOGY,
	SK_ORTHODONTICS,
	SK_PAEDIATRIC_GP,
	SK_PHARMACY,
	SK_PHARMACY_BRANCH,
	SK_PROFESSIONS,
	SK_PSYCHIATRY,
	SK_RESERVED_SEGMENTS,
	SK_SPECIALIST,
	skKindSlugOf,
	skListingSlugFor,
	skProfessionOfFacilityKind,
	skProfessionOfListingSlug,
	skProfessionOfPharmacyType,
} from "./sk";

describe("the Slovak taxonomy", () => {
	it("gives every kind a listing and a kind of its own", () => {
		expect([...SK_DEFAULT_PROFESSIONS].sort()).toEqual(Object.keys(SK_PROFESSIONS).sort());
		expect(Object.keys(SK_KIND_SLUGS).sort()).toEqual(Object.keys(SK_PROFESSIONS).sort());
		expect(skListingSlugFor(SK_DENTIST)).toBe("zubne-ambulancie");
		expect(skListingSlugFor(SK_ORTHODONTICS)).toBe("zubne-ambulancie");
		expect(skListingSlugFor("XX")).toBeNull();
		expect(skKindSlugOf(SK_GP)).toBe("vseobecna-ambulancia-pre-dospelych");
		expect(skKindSlugOf(null)).toBeNull();
		expect(skProfessionOfListingSlug("zubne-ambulancie")).toBe(SK_DENTIST);
		expect(skProfessionOfListingSlug("lekarna")).toBeUndefined();
	});

	it("reads the registers' kinds of facility", () => {
		const gp = "ambulancia všeobecnej ambulantnej zdravotnej starostlivosti";
		expect(
			skProfessionOfFacilityKind(gp, "Všeobecná ambulancia pre dospelých, MUDr. A, Zvolen, (X)"),
		).toBe(SK_GP);
		expect(
			skProfessionOfFacilityKind(gp, "Všeobecná ambulancia pre deti a dorast, Brezno, (X)"),
		).toBe(SK_PAEDIATRIC_GP);
		expect(skProfessionOfFacilityKind(gp, "Detská a dorastová ambulancia, Šamorín, (X)")).toBe(
			SK_PAEDIATRIC_GP,
		);
		expect(skProfessionOfFacilityKind(gp, "MUDr. X s.r.o., Zvolen", "detský VLPDD")).toBe(
			SK_PAEDIATRIC_GP,
		);
		expect(skProfessionOfFacilityKind(gp, "Ambulancia všeobecného lekára, Trnava")).toBe(SK_GP);
		expect(skProfessionOfFacilityKind("ambulancia zubného lekárstva", "X")).toBe(SK_DENTIST);
		expect(skProfessionOfFacilityKind("Oftalmologická ambulancia", "X")).toBe(SK_OPHTHALMOLOGY);
		expect(skProfessionOfFacilityKind("ambulancia detskej psychiatrie", "X")).toBe(SK_PSYCHIATRY);
		expect(skProfessionOfFacilityKind("primárna gynekologicko-pôrodnícka ambulancia", "X")).toBe(
			SK_GYNAECOLOGY,
		);
		expect(
			skProfessionOfFacilityKind(
				"ambulancia pevnej ambulantnej pohotovostnej služby pre deti a dorast",
				"X",
			),
		).toBe(SK_EMERGENCY);
		expect(
			skProfessionOfFacilityKind("zariadenie spoločných vyšetrovacích a liečebných zložiek", "X"),
		).toBe(SK_DIAGNOSTICS);
		expect(skProfessionOfFacilityKind("všeobecná nemocnica", "X")).toBe(SK_HOSPITAL);
		expect(skProfessionOfFacilityKind("mobilný hospic", "X")).toBe(SK_HOSPICE);
		// Every other outpatient practice is a specialist one; the dash of a kind is any dash.
		expect(skProfessionOfFacilityKind("ambulancia lekárskej genetiky", "X")).toBe(SK_SPECIALIST);
		expect(
			skProfessionOfFacilityKind(
				"ambulancia anestéziológie a intenzívnej medicíny len v nemocnici, v ktorej sa poskytuje ústavná zdravotná starostlivosť",
				"X",
			),
		).toBe(SK_SPECIALIST);
	});

	it("leaves out what is not a place a patient goes to", () => {
		expect(skProfessionOfFacilityKind("ambulancia rýchlej zdravotnej pomoci", "X")).toBeNull();
		expect(skProfessionOfFacilityKind("ambulancia rýchlej zdravotnej pomoci „S“", "X")).toBeNull();
		expect(skProfessionOfFacilityKind("mobilné odberové miesto", "X")).toBeNull();
		expect(skProfessionOfFacilityKind("dispečing dopravnej zdravotnej služby", "X")).toBeNull();
		expect(isSkLeftOutKind("tkanivové zariadenie")).toBe(true);
		expect(isSkLeftOutKind("hospic")).toBe(false);
		expect(skProfessionOfFacilityKind("niečo nové", "X")).toBeNull();
	});

	it("reads the registers' types of pharmacy", () => {
		expect(skProfessionOfPharmacyType("verejná lekáreň")).toBe(SK_PHARMACY);
		expect(skProfessionOfPharmacyType("pobočka verejnej lekárne")).toBe(SK_PHARMACY_BRANCH);
		expect(skProfessionOfPharmacyType("nemocničná lekáreň s výdajom verejnosti")).toBe(
			SK_HOSPITAL_PHARMACY,
		);
		expect(
			skProfessionOfPharmacyType("výdajňa ortopedicko-protetických zdravotníckych pomôcok"),
		).toBe(SK_MEDICAL_SUPPLIES);
		expect(skProfessionOfPharmacyType("výdajňa zdravotníckych pomôcok")).toBe(SK_MEDICAL_SUPPLIES);
		expect(skProfessionOfPharmacyType("internetová lekáreň")).toBeNull();
	});

	it("never shares a listing slug with another market", () => {
		const others = new Set([
			...allListingSlugs(),
			...allAtListingSlugs(),
			...allGbListingSlugs(),
			...allCzListingSlugs(),
			...allEsTaxonomySlugs(),
			...allItListingSlugs(),
			...allDeTaxonomySlugs(),
			...allChListingSlugs(),
			...allEeTaxonomySlugs(),
			...allPlListingSlugs(),
			...allNoTaxonomySlugs(),
			...allIeListingSlugs(),
			...allFiTaxonomySlugs(),
			...allLtListingSlugs(),
			...allSiListingSlugs(),
			...allCyTaxonomySlugs(),
			...allLvListingSlugs(),
			...allSeTaxonomySlugs(),
			...allMtListingSlugs(),
			...allHrListingSlugs(),
			...allNlTaxonomySlugs(),
			...allBeListingSlugs(),
		]);
		expect([...allSkTaxonomySlugs()].filter((slug) => others.has(slug))).toEqual([]);
		for (const slug of allSkListingSlugs()) {
			expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
			expect(isSkListingSlug(slug)).toBe(true);
		}
		for (const segment of SK_RESERVED_SEGMENTS) expect(isSkListingSlug(segment)).toBe(false);
	});

	it("leads a search for a GP, a dentist or a pharmacy from another market to Slovakia's", () => {
		expect(equivalentListing("prakticky-lekar", "CZ", "SK")).toBe("vseobecni-lekari-pre-dospelych");
		expect(equivalentListing("zubni-lekar", "CZ", "SK")).toBe("zubne-ambulancie");
		expect(equivalentListing("lekarna", "CZ", "SK")).toBe("lekarne");
		expect(equivalentListing("lekarne", "SK", "CZ")).toBe("lekarna");
	});
});
