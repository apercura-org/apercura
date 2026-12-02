import { describe, expect, it } from "vitest";
import { allAtListingSlugs } from "./at";
import { allChListingSlugs } from "./ch";
import { allCyTaxonomySlugs } from "./cy";
import { allCzListingSlugs } from "./cz";
import { allDeTaxonomySlugs } from "./de";
import { allEeTaxonomySlugs } from "./ee";
import { allEsTaxonomySlugs } from "./es";
import { allFiTaxonomySlugs } from "./fi";
import { allListingSlugs } from "./fr";
import { allGbListingSlugs } from "./gb";
import { allIeListingSlugs } from "./ie";
import { allItListingSlugs } from "./it";
import { allLtListingSlugs } from "./lt";
import { allLvListingSlugs } from "./lv";
import { allMtListingSlugs } from "./mt";
import {
	allNlListingSlugs,
	allNlTaxonomySlugs,
	isNlListingSlug,
	NL_HOSPITAL,
	NL_KIND_SLUGS,
	NL_OUT_OF_HOURS_POST,
	NL_OUTPATIENT_CLINIC,
	NL_PHARMACY,
	NL_PROFESSIONS,
	NL_RESERVED_SEGMENTS,
	nlKindSlugOf,
	nlListingSlugFor,
	nlProfessionOfListingSlug,
} from "./nl";
import { allNoTaxonomySlugs } from "./no";
import { allPlListingSlugs } from "./pl";
import { allSeTaxonomySlugs } from "./se";
import { allSiListingSlugs } from "./si";

describe("the Dutch taxonomy", () => {
	it("lists every kind under its own listing", () => {
		expect(nlListingSlugFor(NL_PHARMACY, null)).toBe("apotheek");
		expect(nlListingSlugFor(NL_HOSPITAL)).toBe("ziekenhuis");
		expect(nlListingSlugFor(NL_OUTPATIENT_CLINIC)).toBe("buitenpolikliniek");
		expect(nlListingSlugFor(NL_OUT_OF_HOURS_POST)).toBe("huisartsenpost");
		expect(nlKindSlugOf(NL_OUT_OF_HOURS_POST)).toBe("huisartsenspoedpost");
		expect(nlListingSlugFor("XX")).toBeNull();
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
		]);
		expect([...allNlTaxonomySlugs()].filter((slug) => others.has(slug))).toEqual([]);
		for (const slug of allNlListingSlugs()) {
			expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
			expect(isNlListingSlug(slug)).toBe(true);
		}
		for (const segment of NL_RESERVED_SEGMENTS) expect(isNlListingSlug(segment)).toBe(false);
		// A kind is a key of its own, never a listing.
		for (const slug of Object.values(NL_KIND_SLUGS)) expect(isNlListingSlug(slug)).toBe(false);
		expect(nlProfessionOfListingSlug("apotheek")).toBe(NL_PHARMACY);
		expect(nlProfessionOfListingSlug("apotheekvestiging")).toBeUndefined();
		expect(nlKindSlugOf(NL_HOSPITAL)).toBe("ziekenhuislocatie");
		expect(nlKindSlugOf(null)).toBeNull();
		expect(Object.keys(NL_KIND_SLUGS).sort()).toEqual(Object.keys(NL_PROFESSIONS).sort());
	});
});
