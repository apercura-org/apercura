import { describe, expect, it } from "vitest";
import { allAtListingSlugs } from "./at";
import { allBeListingSlugs } from "./be";
import { equivalentListing } from "./care-kinds";
import { allChListingSlugs } from "./ch";
import { allCyTaxonomySlugs } from "./cy";
import { allCzListingSlugs } from "./cz";
import { allDeTaxonomySlugs } from "./de";
import {
	allDkListingSlugs,
	allDkTaxonomySlugs,
	DK_DEFAULT_PROFESSIONS,
	DK_KIND_SLUGS,
	DK_PHARMACY,
	DK_PHARMACY_BRANCH,
	DK_PROFESSIONS,
	DK_RESERVED_SEGMENTS,
	dkKindSlugOf,
	dkListingSlugFor,
	dkProfessionOfListingSlug,
	isDkListingSlug,
} from "./dk";
import { allEeTaxonomySlugs } from "./ee";
import { allEsTaxonomySlugs } from "./es";
import { allFiTaxonomySlugs } from "./fi";
import { allListingSlugs } from "./fr";
import { allGbListingSlugs } from "./gb";
import { allHrTaxonomySlugs } from "./hr";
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

describe("the Danish taxonomy", () => {
	it("lists the pharmacies and their branches under one listing", () => {
		expect(dkListingSlugFor(DK_PHARMACY, null)).toBe("apoteker");
		expect(dkListingSlugFor(DK_PHARMACY_BRANCH)).toBe("apoteker");
		expect(dkListingSlugFor("XX")).toBeNull();
		expect([...DK_DEFAULT_PROFESSIONS].sort()).toEqual(Object.keys(DK_PROFESSIONS).sort());
	});

	it("names a pharmacy and a branch apart", () => {
		expect(dkKindSlugOf(DK_PHARMACY)).toBe("folkeapotek");
		expect(dkKindSlugOf(DK_PHARMACY_BRANCH)).toBe("apoteksfilial");
		expect(dkKindSlugOf(null)).toBeNull();
		expect(Object.keys(DK_KIND_SLUGS).sort()).toEqual(Object.keys(DK_PROFESSIONS).sort());
	});

	it("never shares a listing or kind slug with another market", () => {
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
			...allHrTaxonomySlugs(),
			...allNlTaxonomySlugs(),
			...allBeListingSlugs(),
		]);
		expect([...allDkTaxonomySlugs()].filter((slug) => others.has(slug))).toEqual([]);
		for (const slug of allDkListingSlugs()) {
			expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
			expect(isDkListingSlug(slug)).toBe(true);
		}
		for (const segment of DK_RESERVED_SEGMENTS) expect(isDkListingSlug(segment)).toBe(false);
		// A kind is a key of its own, never a listing.
		for (const slug of Object.values(DK_KIND_SLUGS)) expect(isDkListingSlug(slug)).toBe(false);
		expect(dkProfessionOfListingSlug("apoteker")).toBe(DK_PHARMACY);
		expect(dkProfessionOfListingSlug("apoteksfilial")).toBeUndefined();
	});

	it("leads a search for a pharmacy from another market to Denmark's", () => {
		expect(equivalentListing("apotek", "NO", "DK")).toBe("apoteker");
		expect(equivalentListing("apoteker", "DK", "SE")).toBe("apoteken");
		expect(equivalentListing("apoteker", "DK", "NL")).toBe("apotheek");
	});
});
