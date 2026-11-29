import { describe, expect, it } from "vitest";
import { resolveSearchTerm } from "./listing-index";
import { listingSuggestionHref, suggestsNames, whoFilter } from "./search-who";

describe("whoFilter", () => {
	it("lists a listing's practitioners when the text names it", () => {
		expect(whoFilter("dentiste", resolveSearchTerm("dentiste", "FR"))).toEqual({
			listingSlug: "chirurgien-dentiste",
		});
	});

	it("never falls back to names for care the market does not list (#209)", () => {
		// "kine" is a physiotherapist, not imported in France yet: not Kintz, not Khodja.
		expect(resolveSearchTerm("kine", "FR")).toEqual({ kind: "unlisted" });
		expect(whoFilter("kine", resolveSearchTerm("kine", "FR"))).toBeNull();
		expect(whoFilter("pharmacie", resolveSearchTerm("pharmacie", "FR"))).toBeNull();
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
