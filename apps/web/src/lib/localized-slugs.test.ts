import { slugify } from "@apercura/core";
import {
	BE_LISTING_SLUGS_BY_LANGUAGE,
	BE_PROFESSIONS,
	CH_LISTING_SLUGS_BY_LANGUAGE,
	CH_PROFESSIONS,
} from "@apercura/core/taxonomy";
import { describe, expect, it } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import type { Locale } from "~/i18n/locales";
import { hasLocalizedSlugs, localizedSlugPath, slugMove, storedSlugPath } from "./localized-slugs";

describe("localizedSlugPath", () => {
	it.each([
		// Listings and their hubs.
		["/ch-fr/apotheke", "/ch-fr/pharmacies"],
		["/ch-it/apotheke", "/ch-it/farmacie"],
		["/ch/apotheke", "/ch/apotheke"],
		["/be-fr/woonzorgcentra", "/be-fr/maisons-de-repos"],
		["/be/woonzorgcentra", "/be/woonzorgcentra"],
		// A canton in each language's name; districts and communes keep their one slug.
		["/ch/spital/geneve", "/ch/spital/genf"],
		["/ch-fr/spital/geneve", "/ch-fr/hopitaux/geneve"],
		["/ch-it/spital/geneve", "/ch-it/ospedali/ginevra"],
		["/ch-fr/pflegeheim/zuerich", "/ch-fr/etablissements-medico-sociaux/zurich"],
		["/ch-it/apotheke/canton-de-geneve/geneve", "/ch-it/farmacie/canton-de-geneve/geneve"],
		["/ch-fr/spital/bezirk-zuerich/zuerich/2", "/ch-fr/hopitaux/bezirk-zuerich/zuerich/2"],
		// A province and the municipalities of Brussels in each language's name.
		["/be/woonzorgcentra/liege/liege", "/be/woonzorgcentra/luik/liege"],
		["/be-fr/woonzorgcentra/liege/liege", "/be-fr/maisons-de-repos/liege/liege"],
		["/be-fr/woonzorgcentra/antwerpen", "/be-fr/maisons-de-repos/anvers"],
		[
			"/be/woonzorgcentra/bruxelles-capitale-brussel-hoofdstad/bruxelles-brussel",
			"/be/woonzorgcentra/brussel-hoofdstad/brussel",
		],
		[
			"/be-fr/woonzorgcentra/bruxelles-capitale-brussel-hoofdstad/ixelles-elsene/2",
			"/be-fr/maisons-de-repos/bruxelles-capitale/ixelles/2",
		],
		// The directory's hubs.
		["/ch/verzeichnis/geneve", "/ch/verzeichnis/genf"],
		["/ch-it/elenco/basel-stadt", "/ch-it/elenco/basilea-citta"],
		["/be/overzicht/hainaut", "/be/overzicht/henegouwen"],
		[
			"/be-fr/annuaire/bruxelles-capitale-brussel-hoofdstad/bruxelles-brussel",
			"/be-fr/annuaire/bruxelles-capitale/bruxelles",
		],
		// A query and a fragment are kept.
		["/ch-fr/apotheke/geneve?page=2#liste", "/ch-fr/pharmacies/geneve?page=2#liste"],
	])("%s → %s", (from, to) => {
		expect(localizedSlugPath(from)).toBe(to);
	});

	it.each([
		// Pages that are no listing: a facility (its own name), the legal pages, the search.
		"/ch-fr/etablissement/hopital-exemple-geneve-h225608997",
		"/ch-fr/mentions-legales",
		"/ch-fr/recherche?quoi=pharmacie&ou=Gen%C3%A8ve",
		"/be-fr/etablissement/maison-exemple-vazg123",
		"/ch-fr",
		// Markets of one language, and France's interface translations.
		"/fr/pharmacien/75-paris",
		"/it/farmacie/lazio/roma",
		"/nl/apotheek/noord-holland/amsterdam",
		"/fr-de/medecin-generaliste/75-paris",
		// A slug that is no listing of the market.
		"/ch-fr/farmacie/geneve",
	])("leaves %s as it is", (path) => {
		expect(localizedSlugPath(path)).toBe(path);
	});
});

describe("storedSlugPath", () => {
	it("reads a language's slugs back to the stored ones the pages are served at", () => {
		expect(storedSlugPath("/ch-fr/pharmacies/geneve")).toBe("/ch-fr/apotheke/geneve");
		expect(storedSlugPath("/ch-it/ospedali/ginevra")).toBe("/ch-it/spital/geneve");
		expect(storedSlugPath("/ch/spital/genf")).toBe("/ch/spital/geneve");
		expect(storedSlugPath("/be/woonzorgcentra/brussel-hoofdstad/brussel")).toBe(
			"/be/woonzorgcentra/bruxelles-capitale-brussel-hoofdstad/bruxelles-brussel",
		);
		expect(storedSlugPath("/be-fr/annuaire/anvers")).toBe("/be-fr/annuaire/antwerpen");
		expect(storedSlugPath("/ch/widget/commune/genf")).toBe("/ch/widget/commune/geneve");
		// Already stored, or not a listing: nothing to read back.
		expect(storedSlugPath("/ch/spital/zuerich")).toBeNull();
		expect(storedSlugPath("/ch-fr/etablissement/x-h1")).toBeNull();
		// Another language's slug is not this one's: the page answers 404.
		expect(storedSlugPath("/ch-fr/ospedali")).toBeNull();
		expect(storedSlugPath("/ch/pharmacies")).toBeNull();
	});
});

describe("slugMove", () => {
	it.each([
		// The old German slug under /ch-fr and /ch-it, the old Dutch one under /be-fr.
		["/ch-fr/apotheke", "/ch-fr/pharmacies"],
		["/ch-fr/apotheke/geneve", "/ch-fr/pharmacies/geneve"],
		["/ch-it/spital/geneve", "/ch-it/ospedali/ginevra"],
		["/ch-it/spital/distretto-di-lugano/lugano", "/ch-it/ospedali/distretto-di-lugano/lugano"],
		["/be-fr/woonzorgcentra/liege/liege", "/be-fr/maisons-de-repos/liege/liege"],
		["/be-fr/woonzorgcentra", "/be-fr/maisons-de-repos"],
		// A canton or a province written in another language's name, on any page of the market.
		["/ch/spital/geneve", "/ch/spital/genf"],
		["/ch-fr/hopitaux/zuerich", "/ch-fr/hopitaux/zurich"],
		["/be/woonzorgcentra/liege/liege", "/be/woonzorgcentra/luik/liege"],
		[
			"/be/woonzorgcentra/bruxelles-capitale-brussel-hoofdstad/bruxelles-brussel",
			"/be/woonzorgcentra/brussel-hoofdstad/brussel",
		],
		["/ch-fr/annuaire/zuerich", "/ch-fr/annuaire/zurich"],
		// A town's frame, under its hub's slugs.
		["/ch-it/widget/commune/geneve", "/ch-it/widget/commune/ginevra"],
		["/be/widget/commune/liege/liege", "/be/widget/commune/luik/liege"],
	])("%s moves to %s", (from, to) => {
		expect(slugMove(from)).toBe(to);
		// In one hop: the target does not move again.
		expect(slugMove(to)).toBeNull();
	});

	it.each([
		"/ch-fr/pharmacies/geneve",
		"/ch/spital/genf",
		"/ch/spital/zuerich",
		"/ch-it/farmacie/canton-de-geneve/geneve",
		"/be/woonzorgcentra/oost-vlaanderen/gent",
		"/be-fr/maisons-de-repos/liege/liege",
		"/ch-fr/etablissement/hopital-exemple-h225608997",
		"/ch-fr/widget/praticien/geneve",
		"/fr/pharmacien",
		"/it/farmacie/lazio/roma",
	])("leaves %s where it is", (path) => {
		expect(slugMove(path)).toBeNull();
	});

	it("serves every written path at the path it was written from", () => {
		for (const stored of [
			"/ch/spital/geneve",
			"/ch-fr/pflegeheim/bern/verwaltungskreis-bern-mittelland",
			"/ch-it/geburtshaus/graubuenden",
			"/be/thuisverpleging/west-vlaanderen/kortrijk",
			"/be-fr/woonzorgcentra/bruxelles-capitale-brussel-hoofdstad/saint-gilles-sint-gillis",
		]) {
			const written = localizedSlugPath(stored);
			expect(storedSlugPath(written) ?? written).toBe(stored);
			expect(slugMove(written)).toBeNull();
		}
	});
});

describe("the languages with slugs of their own", () => {
	it("are Switzerland's and Belgium's", () => {
		const locales: Locale[] = ["de-CH", "fr-CH", "it-CH", "nl-BE", "fr-BE"];
		for (const locale of locales) expect(hasLocalizedSlugs(locale)).toBe(true);
		for (const locale of ["fr", "en", "it-IT", "nl-NL", "de-DE"] as const) {
			expect(hasLocalizedSlugs(locale)).toBe(false);
		}
	});
});

/** A listing's label as a slug: its words, without the abbreviation in brackets ("(EMS)"). */
const slugOfLabel = (label: string) => slugify(label.replace(/\([^)]*\)/g, ""));

describe("the listing slugs of each language", () => {
	const listingLabel = (locale: Locale, slug: string) =>
		(messagesFor(locale).taxonomy.listing as Record<string, string>)[slug];

	const cases = [
		{ market: "CH", own: "fr-CH", reference: "fr", table: CH_LISTING_SLUGS_BY_LANGUAGE.fr },
		{ market: "CH", own: "it-CH", reference: "it-IT", table: CH_LISTING_SLUGS_BY_LANGUAGE.it },
		{ market: "BE", own: "fr-BE", reference: "fr", table: BE_LISTING_SLUGS_BY_LANGUAGE.fr },
	] as const;
	for (const { market, own, reference, table } of cases) {
		const listings = Object.values(market === "CH" ? CH_PROFESSIONS : BE_PROFESSIONS).map(
			(profession) => profession.slug,
		);
		it(`are ${own}'s listing names as ${reference} prints them`, () => {
			expect(Object.keys(table).sort()).toEqual([...listings].sort());
			for (const slug of listings) {
				const label = listingLabel(reference, slug);
				expect(label, slug).toBeTruthy();
				// The market's pages print the same name as France's or Italy's.
				expect(listingLabel(own, slug)).toBe(label);
				expect(table[slug]).toBe(slugOfLabel(label ?? ""));
			}
		});
	}
});
