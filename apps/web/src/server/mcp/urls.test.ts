import { describe, expect, it } from "vitest";
import { pageRefOfSlug, pageRefOfUrl } from "./urls";

const SLUG = "anne-essaiaa-19999991003";

describe("the page a URL names", () => {
	it("reads a practitioner's page in any of its market's locales", () => {
		expect(pageRefOfUrl(`https://apercura.org/fr/praticien/${SLUG}`)).toEqual({
			kind: "practitioner",
			locale: "fr",
			slug: SLUG,
		});
		expect(pageRefOfUrl(`https://www.apercura.org/fr-en/practitioner/${SLUG}/?rdv=1#top`)).toEqual({
			kind: "practitioner",
			locale: "en",
			slug: SLUG,
		});
	});

	it("reads a French establishment's page", () => {
		expect(
			pageRefOfUrl("https://apercura.org/fr/etablissement/pharmacie-chrysalide-de-lyon-699999101"),
		).toEqual({
			kind: "establishment",
			locale: "fr",
			slug: "pharmacie-chrysalide-de-lyon-699999101",
		});
	});

	it("names no page for another host, another route or another locale's path", () => {
		expect(pageRefOfUrl(`https://example.com/fr/praticien/${SLUG}`)).toBeNull();
		expect(pageRefOfUrl(`ftp://apercura.org/fr/praticien/${SLUG}`)).toBeNull();
		expect(pageRefOfUrl("https://apercura.org/fr/medecin-generaliste/75-paris")).toBeNull();
		expect(pageRefOfUrl(`https://apercura.org/fr/practitioner/${SLUG}`)).toBeNull();
		expect(pageRefOfUrl(`https://apercura.org/fr/praticien/${SLUG}/signaler`)).toBeNull();
		expect(pageRefOfUrl("not a url")).toBeNull();
	});
});

describe("the page a market's slug names", () => {
	it("reads a practitioner's key, else a French establishment's", () => {
		expect(pageRefOfSlug(SLUG, "fr")).toEqual({ kind: "practitioner", locale: "fr", slug: SLUG });
		expect(pageRefOfSlug("pharmacie-chrysalide-de-lyon-699999101", "fr")?.kind).toBe(
			"establishment",
		);
	});

	it("refuses a slug that is no key of the market (a bad RPPS checksum, a path)", () => {
		expect(pageRefOfSlug("exemple-10000000008", "fr")).toBeNull();
		expect(pageRefOfSlug("../admin", "fr")).toBeNull();
	});
});
