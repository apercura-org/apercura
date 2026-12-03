import { describe, expect, it } from "vitest";
import {
	BE_BRUSSELS_MUNICIPALITIES,
	BE_MUNICIPALITY_NAMES,
	BE_PROVINCE_NAMES,
	BE_PROVINCES,
} from "./country/be-places";
import { CH_CANTON_NAMES, CH_CANTONS } from "./country/ch-cantons";
import {
	chCantonSlug,
	type LanguageSlugs,
	languageSlugs,
	localizedPlaceName,
	localizedSlugLanguages,
} from "./localized-slugs";
import { slugify } from "./slugify";
import { BE_PROFESSIONS, BE_RESERVED_SEGMENTS } from "./taxonomy/be";
import { CH_PROFESSIONS, CH_RESERVED_SEGMENTS } from "./taxonomy/ch";

const slugs = (market: string, language: string): LanguageSlugs => {
	const found = languageSlugs(market, language);
	if (!found) throw new Error(`No slugs for ${market} ${language}`);
	return found;
};

const WELL_FORMED = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

describe("listing slugs by language", () => {
	it("names Switzerland's listings in French and Italian, the German slug staying the key", () => {
		expect(slugs("CH", "fr").listing.localize("apotheke")).toBe("pharmacies");
		expect(slugs("CH", "fr").listing.localize("spital")).toBe("hopitaux");
		expect(slugs("CH", "fr").listing.localize("pflegeheim")).toBe("etablissements-medico-sociaux");
		expect(slugs("CH", "it").listing.localize("apotheke")).toBe("farmacie");
		expect(slugs("CH", "it").listing.localize("pflegeheim")).toBe("case-per-anziani");
		expect(slugs("CH", "de").listing.localize("apotheke")).toBe("apotheke");
		expect(slugs("CH", "fr").listing.canonical("pharmacies")).toBe("apotheke");
		expect(slugs("CH", "it").listing.canonical("ospedali")).toBe("spital");
		// A stored slug is not a URL slug of a language that names it otherwise.
		expect(slugs("CH", "fr").listing.canonical("apotheke")).toBeNull();
		expect(slugs("CH", "de").listing.canonical("pharmacies")).toBeNull();
	});

	it("names Belgium's listings in French, the Dutch slug staying the key", () => {
		expect(slugs("BE", "fr").listing.localize("woonzorgcentra")).toBe("maisons-de-repos");
		expect(slugs("BE", "fr").listing.localize("ziekenhuizen")).toBe("hopitaux");
		expect(slugs("BE", "fr").listing.canonical("maisons-de-repos")).toBe("woonzorgcentra");
		expect(slugs("BE", "nl").listing.localize("woonzorgcentra")).toBe("woonzorgcentra");
		expect(slugs("BE", "nl").listing.canonical("maisons-de-repos")).toBeNull();
	});

	it("has no table for a market of one language", () => {
		expect(languageSlugs("FR", "fr")).toBeNull();
		expect(languageSlugs("NL", "nl")).toBeNull();
		expect(languageSlugs("CH", "en")).toBeNull();
	});

	const markets = [
		{ market: "CH", professions: CH_PROFESSIONS, reserved: CH_RESERVED_SEGMENTS },
		{ market: "BE", professions: BE_PROFESSIONS, reserved: BE_RESERVED_SEGMENTS },
	] as const;
	for (const { market, professions, reserved } of markets) {
		const stored = Object.values(professions).map((profession) => profession.slug);
		for (const language of localizedSlugLanguages()[market]) {
			it(`gives every ${market} listing one well-formed ${language} slug, never a route segment`, () => {
				const table = slugs(market, language).listing;
				const urls = stored.map((slug) => table.localize(slug));
				expect(new Set(urls).size).toBe(stored.length);
				for (const url of urls) {
					expect(url).toMatch(WELL_FORMED);
					expect(reserved as readonly string[]).not.toContain(url);
				}
				for (const [from, to] of table.entries()) {
					// Read back, a URL slug names its listing only, never another listing's key.
					expect(table.canonical(to)).toBe(from);
					expect(stored.filter((slug) => slug !== from)).not.toContain(to);
				}
			});
		}
	}
});

/** The stored slugs of the places in a listing's first place segment, by market. */
const STORED_TOP: Readonly<Record<string, string[]>> = {
	CH: Object.values(CH_CANTONS).map((canton) => chCantonSlug(canton.name)),
	BE: Object.values(BE_PROVINCES).map((province) => province.slug),
};

describe("place slugs by language", () => {
	it("names a canton by its official name in each language", () => {
		expect(slugs("CH", "de").top.localize("geneve")).toBe("genf");
		expect(slugs("CH", "fr").top.localize("geneve")).toBe("geneve");
		expect(slugs("CH", "it").top.localize("geneve")).toBe("ginevra");
		expect(slugs("CH", "fr").top.localize("zuerich")).toBe("zurich");
		expect(slugs("CH", "it").top.localize("zuerich")).toBe("zurigo");
		expect(slugs("CH", "de").top.localize("zuerich")).toBe("zuerich");
		expect(slugs("CH", "fr").top.localize("bern")).toBe("berne");
		expect(slugs("CH", "fr").top.localize("basel-stadt")).toBe("bale-ville");
		expect(slugs("CH", "it").top.localize("graubuenden")).toBe("grigioni");
		expect(slugs("CH", "de").top.localize("ticino")).toBe("tessin");
		expect(slugs("CH", "fr").top.canonical("bale-ville")).toBe("basel-stadt");
		expect(slugs("CH", "de").top.canonical("genf")).toBe("geneve");
		// A district keeps its one slug: its register names it in one language.
		expect(slugs("CH", "fr").top.localize("bezirk-zuerich")).toBe("bezirk-zuerich");
		// Below a canton, no place has another official name.
		expect(slugs("CH", "fr").local("canton-de-geneve")).toBeNull();
	});

	it("names a province and Brussels by their official names in each language", () => {
		expect(slugs("BE", "nl").top.localize("liege")).toBe("luik");
		expect(slugs("BE", "nl").top.localize("hainaut")).toBe("henegouwen");
		expect(slugs("BE", "nl").top.localize("antwerpen")).toBe("antwerpen");
		expect(slugs("BE", "fr").top.localize("antwerpen")).toBe("anvers");
		expect(slugs("BE", "fr").top.localize("liege")).toBe("liege");
		expect(slugs("BE", "fr").top.localize("bruxelles-capitale-brussel-hoofdstad")).toBe(
			"bruxelles-capitale",
		);
		expect(slugs("BE", "nl").top.localize("bruxelles-capitale-brussel-hoofdstad")).toBe(
			"brussel-hoofdstad",
		);
		const brusselsNl = slugs("BE", "nl").local("bruxelles-capitale-brussel-hoofdstad");
		const brusselsFr = slugs("BE", "fr").local("bruxelles-capitale-brussel-hoofdstad");
		expect(brusselsNl?.localize("bruxelles-brussel")).toBe("brussel");
		expect(brusselsFr?.localize("bruxelles-brussel")).toBe("bruxelles");
		expect(brusselsNl?.localize("ixelles-elsene")).toBe("elsene");
		expect(brusselsFr?.canonical("ixelles")).toBe("ixelles-elsene");
		expect(brusselsNl?.localize("anderlecht")).toBe("anderlecht");
		// A municipality outside Brussels has one official name: Liège is `liege` in both.
		expect(slugs("BE", "nl").local("liege")).toBeNull();
	});

	it("derives the stored slugs as the imports write them", () => {
		expect(chCantonSlug("Bern / Berne")).toBe("bern");
		expect(chCantonSlug("Graubünden / Grigioni / Grischun")).toBe("graubuenden");
		expect(Object.keys(CH_CANTON_NAMES).sort()).toEqual(Object.keys(CH_CANTONS).sort());
		expect(Object.keys(BE_PROVINCE_NAMES).sort()).toEqual(Object.keys(BE_PROVINCES).sort());
		// A canton's own name is one of its official names (`Genève` is French).
		for (const [code, canton] of Object.entries(CH_CANTONS)) {
			const names = Object.values(CH_CANTON_NAMES[code] ?? {});
			expect(canton.name.split(" / ").some((name) => names.includes(name))).toBe(true);
		}
		expect(Object.keys(BE_BRUSSELS_MUNICIPALITIES)).toHaveLength(19);
	});

	for (const [market, languages] of Object.entries(localizedSlugLanguages())) {
		for (const language of languages) {
			it(`reads every ${market} place slug in ${language} back to one place`, () => {
				const own = slugs(market, language);
				const brussels = Object.values(BE_BRUSSELS_MUNICIPALITIES).map((name) => slugify(name));
				const tables = [
					{ table: own.top, stored: STORED_TOP[market] ?? [] },
					{ table: own.local("bruxelles-capitale-brussel-hoofdstad"), stored: brussels },
				];
				for (const { table, stored } of tables) {
					if (!table) continue;
					const urls = stored.map((slug) => table.localize(slug));
					expect(new Set(urls).size).toBe(stored.length);
					for (const [from, to] of table.entries()) {
						expect(to).toMatch(WELL_FORMED);
						expect(table.canonical(to)).toBe(from);
						// Never another place's stored slug, which the URL would then name twice.
						expect(stored.filter((slug) => slug !== from)).not.toContain(to);
					}
				}
			});
		}
	}
});

describe("place names by language (#280)", () => {
	const name = (market: string, language: string, kind: string, code: string, stored: string) =>
		localizedPlaceName(market, language, { kind, code, name: stored });

	it("names Belgium's provinces and the Brussels-Capital Region in the page's language", () => {
		expect(name("BE", "nl", "department", "60000", "Liège")).toBe("Luik");
		expect(name("BE", "nl", "department", "50000", "Hainaut")).toBe("Henegouwen");
		expect(name("BE", "fr", "department", "40000", "Oost-Vlaanderen")).toBe("Flandre orientale");
		expect(name("BE", "fr", "department", "10000", "Antwerpen")).toBe("Anvers");
		const brussels = BE_PROVINCES["04000"]?.name ?? "";
		expect(name("BE", "fr", "department", "04000", brussels)).toBe("Bruxelles-Capitale");
		expect(name("BE", "nl", "department", "04000", brussels)).toBe("Brussel-Hoofdstad");
		for (const [code, names] of Object.entries(BE_PROVINCE_NAMES)) {
			expect(name("BE", "nl", "department", code, "x")).toBe(names.nl);
			expect(name("BE", "fr", "department", code, "x")).toBe(names.fr);
		}
	});

	it("names Brussels' municipalities in the page's language", () => {
		expect(name("BE", "fr", "commune", "21009", "Ixelles / Elsene")).toBe("Ixelles");
		expect(name("BE", "nl", "commune", "21009", "Ixelles / Elsene")).toBe("Elsene");
		expect(name("BE", "nl", "commune", "21001", "Anderlecht")).toBe("Anderlecht");
		expect(Object.keys(BE_BRUSSELS_MUNICIPALITIES)).toHaveLength(19);
	});

	it("names the other municipalities by Statbel's name in the page's language (#358)", () => {
		expect(name("BE", "fr", "commune", "44021", "Gent")).toBe("Gand");
		expect(name("BE", "nl", "commune", "44021", "Gent")).toBe("Gent");
		expect(name("BE", "fr", "commune", "11002", "Antwerpen")).toBe("Anvers");
		expect(name("BE", "fr", "commune", "24062", "Leuven")).toBe("Louvain");
		expect(name("BE", "nl", "commune", "62063", "Liège")).toBe("Luik");
		expect(name("BE", "nl", "commune", "53053", "Mons")).toBe("Bergen");
		expect(name("BE", "fr", "commune", "53053", "Mons")).toBe("Mons");
		expect(name("BE", "fr", "commune", "63001", "Amel")).toBe("Amblève");
		expect(name("BE", "nl", "commune", "63001", "Amel")).toBe("Amel");
		// One name in both languages: as stored.
		expect(name("BE", "fr", "commune", "44083", "Zelzate")).toBe("Zelzate");
		// Belgium's communes only: neither another market's place with the code, nor a province.
		expect(name("NL", "nl", "commune", "44021", "Gent")).toBe("Gent");
		expect(name("BE", "fr", "department", "40000", "Oost-Vlaanderen")).toBe("Flandre orientale");
		for (const [code, names] of Object.entries(BE_MUNICIPALITY_NAMES)) {
			expect(code, code).toMatch(/^[1-9]\d{4}$/);
			expect(code.startsWith("21"), code).toBe(false);
			expect(names.nl, code).not.toBe(names.fr);
		}
	});

	it("names Switzerland's cantons in the page's language, its districts and communes as stored", () => {
		expect(name("CH", "fr", "region", "ZH", "Zürich")).toBe("Zurich");
		expect(name("CH", "it", "region", "GE", "Genève")).toBe("Ginevra");
		expect(name("CH", "de", "region", "GE", "Genève")).toBe("Genf");
		expect(name("CH", "de", "region", "BE", "Bern / Berne")).toBe("Bern");
		expect(name("CH", "fr", "region", "VS", "Valais / Wallis")).toBe("Valais");
		for (const code of Object.keys(CH_CANTONS)) {
			expect(name("CH", "it", "region", code, "x")).toBe(CH_CANTON_NAMES[code]?.it);
		}
		expect(name("CH", "fr", "department", "112", "Bezirk Zürich")).toBe("Bezirk Zürich");
		expect(name("CH", "fr", "commune", "261", "Zürich")).toBe("Zürich");
	});

	it("leaves every other market's places as stored", () => {
		expect(name("NL", "nl", "department", "26", "Utrecht")).toBe("Utrecht");
		expect(name("FR", "fr", "department", "69", "Rhône")).toBe("Rhône");
		expect(name("BE", "en", "department", "60000", "Liège")).toBe("Liège");
	});
});
