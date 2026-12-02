import { describe, expect, it } from "vitest";
import { allAtListingSlugs } from "./at";
import { allBeListingSlugs } from "./be";
import { allChListingSlugs } from "./ch";
import { allCyTaxonomySlugs } from "./cy";
import { allCzListingSlugs } from "./cz";
import { allDeTaxonomySlugs } from "./de";
import { allDkTaxonomySlugs } from "./dk";
import { allEeTaxonomySlugs } from "./ee";
import { allEsTaxonomySlugs } from "./es";
import { allFiTaxonomySlugs } from "./fi";
import { allListingSlugs } from "./fr";
import { allGbListingSlugs } from "./gb";
import { allHrTaxonomySlugs } from "./hr";
import { allIeListingSlugs } from "./ie";
import {
	allIsListingSlugs,
	allIsTaxonomySlugs,
	IS_KIND_SLUGS,
	IS_MEDICAL_CENTRE,
	IS_PHARMACY,
	IS_PHARMACY_BRANCH,
	IS_PROFESSIONS,
	IS_RESERVED_SEGMENTS,
	icelandKindSlugOf,
	icelandListingSlugFor,
	icelandProfessionOfListingSlug,
	isIsListingSlug,
} from "./is";
import { allItListingSlugs } from "./it";
import { allLtListingSlugs } from "./lt";
import { allLvListingSlugs } from "./lv";
import { allMtListingSlugs } from "./mt";
import { allNlTaxonomySlugs } from "./nl";
import { allNoTaxonomySlugs } from "./no";
import { allPlListingSlugs } from "./pl";
import { allSeTaxonomySlugs } from "./se";
import { allSiListingSlugs } from "./si";
import { allSkTaxonomySlugs } from "./sk";

describe("the Icelandic taxonomy", () => {
	it("lists every kind under its own listing", () => {
		expect(icelandListingSlugFor(IS_PHARMACY, null)).toBe("lyfjabudir");
		expect(icelandListingSlugFor(IS_PHARMACY_BRANCH)).toBe("lyfjautibu");
		expect(icelandListingSlugFor(IS_MEDICAL_CENTRE)).toBe("laeknastodvar");
		expect(icelandListingSlugFor("XX")).toBeNull();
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
			...allDkTaxonomySlugs(),
			...allSkTaxonomySlugs(),
		]);
		expect([...allIsTaxonomySlugs()].filter((slug) => others.has(slug))).toEqual([]);
		for (const slug of allIsListingSlugs()) {
			expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
			expect(isIsListingSlug(slug)).toBe(true);
		}
		for (const segment of IS_RESERVED_SEGMENTS) expect(isIsListingSlug(segment)).toBe(false);
		// A kind is a key of its own, never a listing.
		for (const slug of Object.values(IS_KIND_SLUGS)) expect(isIsListingSlug(slug)).toBe(false);
		expect(icelandProfessionOfListingSlug("lyfjabudir")).toBe(IS_PHARMACY);
		expect(icelandProfessionOfListingSlug("lyfjabudin")).toBeUndefined();
		expect(icelandKindSlugOf(IS_PHARMACY_BRANCH)).toBe("lyfjautibuid");
		expect(icelandKindSlugOf(null)).toBeNull();
		expect(Object.keys(IS_KIND_SLUGS).sort()).toEqual(Object.keys(IS_PROFESSIONS).sort());
	});
});
