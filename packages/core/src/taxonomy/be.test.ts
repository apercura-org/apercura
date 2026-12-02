import { describe, expect, it } from "vitest";
import { allAtListingSlugs } from "./at";
import {
	allBeListingSlugs,
	BE_CARE_HOME,
	BE_COMMUNITY_HEALTH_CENTRE,
	BE_DEFAULT_PROFESSIONS,
	BE_HOME_NURSING,
	BE_HOSPITAL,
	BE_MENTAL_HEALTH_CENTRE,
	BE_PROFESSIONS,
	BE_PSYCHIATRIC_CARE_HOME,
	BE_PSYCHIATRIC_HOSPITAL,
	BE_RESERVED_SEGMENTS,
	beListingSlugFor,
	beProfessionOfListingSlug,
	isBeListingSlug,
} from "./be";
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

describe("the Belgian taxonomy", () => {
	it("lists every kind under its own listing", () => {
		expect(beListingSlugFor(BE_HOSPITAL, null)).toBe("ziekenhuizen");
		expect(beListingSlugFor(BE_PSYCHIATRIC_HOSPITAL)).toBe("psychiatrische-ziekenhuizen");
		expect(beListingSlugFor(BE_CARE_HOME)).toBe("woonzorgcentra");
		expect(beListingSlugFor(BE_PSYCHIATRIC_CARE_HOME)).toBe("psychiatrische-verzorgingstehuizen");
		expect(beListingSlugFor(BE_MENTAL_HEALTH_CENTRE)).toBe("geestelijke-gezondheidszorg");
		expect(beListingSlugFor(BE_HOME_NURSING)).toBe("thuisverpleging");
		expect(beListingSlugFor(BE_COMMUNITY_HEALTH_CENTRE)).toBe("wijkgezondheidscentra");
		expect(beListingSlugFor("XX")).toBeNull();
		expect([...BE_DEFAULT_PROFESSIONS].sort()).toEqual(Object.keys(BE_PROFESSIONS).sort());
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
		]);
		expect([...allBeListingSlugs()].filter((slug) => others.has(slug))).toEqual([]);
		for (const slug of allBeListingSlugs()) {
			expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
			expect(isBeListingSlug(slug)).toBe(true);
		}
		for (const segment of BE_RESERVED_SEGMENTS) expect(isBeListingSlug(segment)).toBe(false);
		expect(beProfessionOfListingSlug("woonzorgcentra")).toBe(BE_CARE_HOME);
		expect(beProfessionOfListingSlug("ziekenhuis")).toBeUndefined();
	});

	it("leads a search for a hospital or a care home from another market to Belgium's", () => {
		expect(equivalentListing("ziekenhuis", "NL", "BE")).toBe("ziekenhuizen");
		expect(equivalentListing("pflegeheim", "CH", "BE")).toBe("woonzorgcentra");
		expect(equivalentListing("woonzorgcentra", "BE", "IE")).toBe("nursing-homes");
	});

	it("leads a search for a health centre from another market to Belgium's community health centres", () => {
		expect(equivalentListing("centros-de-salud", "ES", "BE")).toBe("wijkgezondheidscentra");
		expect(equivalentListing("vardcentraler", "SE", "BE")).toBe("wijkgezondheidscentra");
		expect(equivalentListing("wijkgezondheidscentra", "BE", "FI")).toBe("terveysasemat");
	});
});
