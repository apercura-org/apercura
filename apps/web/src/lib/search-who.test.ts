import { describe, expect, it } from "vitest";
import { resolveSearchTerm } from "./listing-index";
import { listingSuggestionHref, splitWhoSuggestions, suggestsNames, whoFilter } from "./search-who";

describe("whoFilter", () => {
	it("lists a listing's practitioners when the text names it", () => {
		expect(whoFilter("dentiste", resolveSearchTerm("dentiste", "FR"))).toEqual({
			listingSlug: "chirurgien-dentiste",
		});
		// "kine" is a physiotherapist (#290): their listing, not Kintz, not Khodja.
		expect(whoFilter("kine", resolveSearchTerm("kine", "FR"))).toEqual({
			listingSlug: "masseur-kinesitherapeute",
		});
	});

	it("never falls back to names for care the market does not list (#209)", () => {
		// "psychologue" is mapped but not imported in France: not a name search.
		expect(resolveSearchTerm("psychologue", "FR")).toEqual({ kind: "unlisted" });
		expect(whoFilter("psychologue", resolveSearchTerm("psychologue", "FR"))).toBeNull();
		expect(whoFilter("opticien", resolveSearchTerm("opticien", "FR"))).toBeNull();
		// France lists its pharmacies since #323: a listing, not a name.
		expect(whoFilter("pharmacie", resolveSearchTerm("pharmacie", "FR"))).toEqual({
			listingSlug: "pharmacie",
		});
	});

	it("searches by name when the text names no care, and by nothing when it is empty", () => {
		expect(whoFilter("Fictif", resolveSearchTerm("Fictif", "FR"))).toEqual({ name: "Fictif" });
		expect(whoFilter(undefined, null)).toEqual({});
	});
});

describe("suggestsNames", () => {
	it("suggests names from two letters, unless the text names care", () => {
		expect(suggestsNames("F", null)).toBe(false);
		expect(suggestsNames("Fi", resolveSearchTerm("Fi", "FR"))).toBe(true);
		expect(suggestsNames("kine", resolveSearchTerm("kine", "FR"))).toBe(false);
		expect(suggestsNames("psychologue", resolveSearchTerm("psychologue", "FR"))).toBe(false);
		expect(suggestsNames("dentiste", resolveSearchTerm("dentiste", "FR"))).toBe(false);
	});
});

describe("listingSuggestionHref", () => {
	const dentist = { slug: "chirurgien-dentiste", label: "Chirurgien-dentiste", hub: true };

	it("goes to the hub without a place, in the page's market", () => {
		expect(listingSuggestionHref({ ...dentist, where: " ", market: "FR", locale: "fr" })).toEqual({
			pathname: "/[specialite]",
			params: { specialite: "chirurgien-dentiste" },
		});
	});

	it("goes through the search with a place, which redirects to the listing page", () => {
		expect(
			listingSuggestionHref({ ...dentist, where: "Lyon", market: "FR", locale: "fr" }),
		).toEqual({
			pathname: "/recherche",
			query: { quoi: "Chirurgien-dentiste", ou: "Lyon", pays: "fr" },
		});
	});

	it("goes through the search without a hub, or for another market", () => {
		expect(
			listingSuggestionHref({ ...dentist, hub: false, where: "", market: "FR", locale: "fr" }),
		).toEqual({ pathname: "/recherche", query: { quoi: "Chirurgien-dentiste", pays: "fr" } });
		expect(listingSuggestionHref({ ...dentist, where: "", market: "GB", locale: "fr" })).toEqual({
			pathname: "/recherche",
			query: { quoi: "Chirurgien-dentiste", pays: "gb" },
		});
	});
});

describe("splitWhoSuggestions", () => {
	const person = (
		slug: string,
		firstName: string,
		lastName: string,
		practiceKind: string | null,
	) => ({
		id: slug.length,
		slug,
		titleCode: null,
		civilityCode: null,
		firstName,
		lastName,
		listingSlug: firstName ? "obiteljska-medicina" : "bolnice",
		placeName: "Gospić",
		practiceKind,
	});

	it("suggests an institution's own page among the establishments, never as a person (#350)", () => {
		// search.who hr-HR "bolnica Gospić", 2 December 2026: institutions with an empty first name.
		const split = splitWhoSuggestions(
			[],
			[
				person("opca-bolnica-gospic-hrb27343a52b0", "", "Opća bolnica Gospić", "hospital"),
				person("dz-gospic-hrp1", "", "Dom zdravlja Gospić", null),
				person("ana-primjer-hr5550001", "Ana", "Primjer", "office"),
			],
		);
		expect(split.establishments).toEqual([
			{
				slug: "opca-bolnica-gospic-hrb27343a52b0",
				name: "Opća bolnica Gospić",
				kind: "hospital",
				listingSlug: "bolnice",
				placeName: "Gospić",
				page: "practitioner",
			},
			expect.objectContaining({ slug: "dz-gospic-hrp1", kind: "office", page: "practitioner" }),
		]);
		expect(split.practitioners.map((row) => row.slug)).toEqual(["ana-primjer-hr5550001"]);
	});

	it("suggests once an establishment the places of care already suggest (#323)", () => {
		const place = {
			slug: "pharmacie-test",
			name: "Pharmacie Test",
			kind: "office",
			listingSlug: "pharmacie",
			placeName: "Paris",
		};
		const split = splitWhoSuggestions(
			[place],
			[person("pharmacie-test", "", "Pharmacie Test", null)],
		);
		expect(split.establishments).toEqual([{ ...place, page: "establishment" }]);
		expect(split.practitioners).toEqual([]);
	});
});
