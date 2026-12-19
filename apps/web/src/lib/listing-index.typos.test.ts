import { describe, expect, it } from "vitest";
import { MARKET_COUNTRIES } from "~/i18n/locales";
import {
	resolveListing,
	resolveSearchTerm,
	suggestListings,
	translateSearchTerm,
} from "./listing-index";
import { suggestsNames, whoFilter } from "./search-who";

/** Misspelt specialties and kinds of care, in every market (#215). */
const MISSPELT = [
	["cardilogue", "FR", "fr", "cardiologue"],
	["kardiologue", "FR", "fr", "cardiologue"],
	["dermatolog", "FR", "fr", "dermatologue"],
	["Spittal", "CH", "de-CH", "spital"],
	["Kinderartz", "AT", "de-AT", "kinderheilkunde"],
	["dentita", "ES", "es-ES", "dentistas"],
	["farmcia", "IT", "it-IT", "farmacie"],
	["pharmcy", "MT", "en-MT", "community-pharmacies"],
] as const;

describe("a misspelt specialty (#215)", () => {
	for (const [typed, country, locale, slug] of MISSPELT) {
		it(`“${typed}” resolves to ${slug} in ${country}, and is suggested on /${locale}`, () => {
			expect(resolveSearchTerm(typed, country)).toEqual({ kind: "listing", slug });
			expect(translateSearchTerm(typed, country, country)).toEqual({ kind: "listing", slug });
			expect(suggestListings(typed, locale).map((entry) => entry.slug)).toContain(slug);
		});
	}

	it("lists that care, never the names that look like it (“farmcia”)", () => {
		const term = resolveSearchTerm("farmcia", "IT");
		expect(whoFilter("farmcia", term)).toEqual({ listingSlug: "farmacie" });
		expect(suggestsNames("farmcia", term)).toBe(false);
	});

	it("is carried over to another market by kind of care", () => {
		expect(translateSearchTerm("kardiologue", "FR", "AT")).toEqual({
			kind: "listing",
			slug: "kardiologie",
		});
		expect(translateSearchTerm("farmcia", "IT", "GB")).toEqual({
			kind: "listing",
			slug: "pharmacies",
		});
		// A typo in the words of the market searched, typed on another market's page.
		expect(translateSearchTerm("Spittal", "FR", "CH")).toEqual({ kind: "listing", slug: "spital" });
	});

	it("leaves an exact word as it was: its listing, or care the market does not list", () => {
		expect(resolveListing("cardiologue", "FR")).toBe("cardiologue");
		// Physiotherapists are listed since #290, osteopaths since 2026-12-19; opticians are not.
		expect(resolveSearchTerm("kine", "FR")).toEqual({
			kind: "listing",
			slug: "masseur-kinesitherapeute",
		});
		expect(resolveSearchTerm("osteo", "FR")).toEqual({ kind: "listing", slug: "osteopathe" });
		expect(resolveSearchTerm("opticien", "FR")).toEqual({ kind: "unlisted" });
		expect(translateSearchTerm("cardiologue", "FR", "GB")).toEqual({ kind: "unlisted" });
	});

	it("never reads another market's word as different care (“Lungenarzt” in Finland)", () => {
		expect(translateSearchTerm("Lungenarzt", "FR", "FI")).not.toEqual({
			kind: "listing",
			slug: "sairaalat",
		});
	});

	it("suggests the listing while the word is still being typed", () => {
		expect(suggestListings("cardilo", "fr").map((entry) => entry.slug)).toContain("cardiologue");
		expect(suggestListings("Kinderar", "de-AT").map((entry) => entry.slug)).toContain(
			"kinderheilkunde",
		);
	});
});

/**
 * Real surnames close to a word of care. Under 7 letters, or under 5 for either word, a typo is
 * never tolerated: one edit away from "Arzt", "médica", "médico", "Spital" or "dentiste" there
 * are far more people than typos ("Artz", "Medina", "Molina", "Spitz", "Dentz").
 */
const NAMES = [
	"Artz",
	"Hartz",
	"Medina",
	"Molina",
	"Spitz",
	"Dentz",
	"Farina",
	"Ferrari",
	"Dupont",
	"Martin",
	"Bernard",
	"Lefebvre",
	"Fischer",
	"Pfeiffer",
	"Hofmann",
	"Kardos",
	"Rossi",
	"Ospina",
	"Zahner",
	"Apostel",
	"Camilleri",
	"Farrugia",
	"Kowalski",
	"Nieminen",
	"Fictif",
	"Essai",
];

describe("a name close to a word of care", () => {
	it("is still a name, in every market", () => {
		for (const country of MARKET_COUNTRIES) {
			for (const name of NAMES) {
				expect(resolveSearchTerm(name, country), `${name} in ${country}`).toBeNull();
			}
		}
	});

	it("is still searched and suggested by name", () => {
		expect(whoFilter("Medina", resolveSearchTerm("Medina", "ES"))).toEqual({ name: "Medina" });
		expect(suggestsNames("Artz", resolveSearchTerm("Artz", "AT"))).toBe(true);
		expect(suggestListings("Medina", "es-ES").map((entry) => entry.slug)).toEqual([]);
	});
});
