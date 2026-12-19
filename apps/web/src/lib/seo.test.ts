import { afterEach, describe, expect, it, vi } from "vitest";
import type { Href } from "~/i18n/navigation";
import { canonicalPath } from "./canonical-path";
import { pickMessages } from "./client-messages";
import { robotsFor } from "./robots";
import {
	CROSS_MARKET_PATHS,
	crossMarketAlternates,
	DESCRIPTION_MAX,
	fitText,
	homeAlternates,
	marketAlternates,
	ogImageOf,
	ogImageUrl,
	pickTitle,
	practitionerSeoPlaces,
	shortPlaceName,
	sitemapAlternates,
	siteVerification,
	TITLE_MAX,
	withoutBrand,
} from "./seo";
import { siteOrigin } from "./site-url";
import { francePath, sitemapIndexXml, urlSetXml } from "./sitemap-xml";

describe("practitioner title localities", () => {
	it("keeps the postal city as a shorter candidate before dropping the location", () => {
		expect(practitionerSeoPlaces("Wien-Alsergrund", "AT")).toEqual(["Wien-Alsergrund", "Wien"]);
		expect(practitionerSeoPlaces("Gornja Dubrava", "HR", "Zagreb")).toEqual([
			"Zagreb, Gornja Dubrava",
			"Zagreb",
		]);
		expect(practitionerSeoPlaces("Gornja Dubrava", "HR")).toEqual(["Gornja Dubrava"]);
		expect(practitionerSeoPlaces("Gornja Dubrava", "HR", "Sesvete")).toEqual(["Gornja Dubrava"]);
		expect(practitionerSeoPlaces("Lyon", "FR", "Lyon")).toEqual(["Lyon"]);
		expect(practitionerSeoPlaces(null, "HR", "Zagreb")).toEqual([]);
	});
});

describe("Open Graph images", () => {
	it("picks one image per profession", () => {
		expect(ogImageOf("10")).toBe("medecin");
		expect(ogImageOf("40")).toBe("chirurgien-dentiste");
		expect(ogImageOf("50")).toBe("sage-femme");
		expect(ogImageOf("60")).toBe("infirmier");
		// A physiotherapist, chiropodist, speech therapist or orthoptist: the directory's (#290).
		for (const code of ["70", "80", "91", "92"]) expect(ogImageOf(code), code).toBe("annuaire");
		// The protected titles and the other paramedical professions: never a doctor's image.
		for (const code of ["71", "72", "73", "82", "93", "94", "95", "96"]) {
			expect(ogImageOf(code), code).toBe("annuaire");
		}
		// A UK practice, a Czech facility, a Spanish centre or an Italian place: the directory's image.
		expect(ogImageOf("GB_GP")).toBe("annuaire");
		expect(ogImageOf("ES_DENTAL")).toBe("annuaire");
		expect(ogImageOf("ES_HOSPITAL")).toBe("annuaire");
		expect(ogImageOf("IT_PHARMACY")).toBe("annuaire");
		expect(ogImageOf("IT_HOSPITAL")).toBe("annuaire");
		expect(ogImageOf("CY_PHARMACY")).toBe("annuaire");
		expect(ogImageOf("CZ_GP")).toBe("annuaire");
		expect(ogImageOf("CZ_DENTIST")).toBe("annuaire");
		expect(ogImageOf("CH_HOSPITAL")).toBe("annuaire");
		expect(ogImageOf("CH_NURSING_HOME")).toBe("annuaire");
		expect(ogImageOf("IE_PHARMACY")).toBe("annuaire");
		expect(ogImageOf("IE_HEALTH_CENTRE")).toBe("annuaire");
		expect(ogImageOf("MT_PHARMACY")).toBe("annuaire");
	});

	it("prints the image in the page's locale, the directory's where it has no profession's", () => {
		const origin = siteOrigin();
		expect(ogImageUrl("medecin", "fr")).toBe(`${origin}/og/medecin.png`);
		expect(ogImageUrl("medecin", "en")).toBe(`${origin}/og/fr-en.medecin.png`);
		expect(ogImageUrl("annuaire", "el-CY")).toBe(`${origin}/og/cy.annuaire.png`);
		expect(ogImageUrl("medecin", "en-GB")).toBe(`${origin}/og/gb.annuaire.png`);
		expect(ogImageUrl("infirmier", "fr-CH")).toBe(`${origin}/og/ch-fr.annuaire.png`);
	});
});

describe("titles and descriptions", () => {
	it("picks the most detailed title that fits, never cutting one that does", () => {
		const long = `${"x".repeat(TITLE_MAX)} · Apercura`;
		expect(pickTitle([long, "Dr Camille Exemple, médecin · Apercura"])).toBe(
			"Dr Camille Exemple, médecin · Apercura",
		);
	});

	it("cuts the shortest title at a word boundary when none fits", () => {
		const name = "Centre Hospitalier Universitaire Exemple de la Vallée Longue et des Collines";
		const title = pickTitle([`${name} · Apercura`, name]);
		expect(title.length).toBeLessThanOrEqual(TITLE_MAX);
		expect(title).toBe("Centre Hospitalier Universitaire Exemple de la Vallée…");
		expect(pickTitle([])).toBe("Apercura");
	});

	it("drops the brand before a detail", () => {
		expect(withoutBrand("Dr Camille Exemple, médecin à Paris 11e · Apercura")).toBe(
			"Dr Camille Exemple, médecin à Paris 11e",
		);
		expect(withoutBrand("Apercura · L’annuaire ouvert")).toBe("L’annuaire ouvert");
		expect(withoutBrand("Votre rendez-vous")).toBe("Votre rendez-vous");
		// A practitioner's title keeps the commune (namesakes) when only the brand is too much.
		const name = "Dr Camille Exemplaire";
		const withPlace = `${name}, médecin généraliste à Paris 18e · Apercura`;
		const withoutPlace = `${name}, médecin généraliste · Apercura`;
		expect(withPlace.length).toBeGreaterThan(TITLE_MAX);
		expect(pickTitle([withPlace, withoutBrand(withPlace), withoutPlace])).toBe(
			`${name}, médecin généraliste à Paris 18e`,
		);
	});

	it("cuts a description at a word boundary when nothing fits", () => {
		const text = fitText(["mot ".repeat(60)], DESCRIPTION_MAX);
		expect(text.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
		expect(text.endsWith("mot…")).toBe(true);
		expect(fitText(["court"], DESCRIPTION_MAX)).toBe("court");
	});

	it("shortens arrondissements in titles", () => {
		expect(shortPlaceName("Paris 13e Arrondissement")).toBe("Paris 13e");
		expect(shortPlaceName("Saint-Denis")).toBe("Saint-Denis");
		expect(shortPlaceName("Vilniaus miesto savivaldybė")).toBe("Vilniaus m. sav.");
		expect(shortPlaceName("Kauno rajono savivaldybė")).toBe("Kauno r. sav.");
		expect(shortPlaceName("Birštono savivaldybė")).toBe("Birštono sav.");
		expect(shortPlaceName("Vilniaus apskritis")).toBe("Vilniaus apskr.");
		expect(shortPlaceName("Pavyzdžiai (Bandymų sen.)")).toBe("Pavyzdžiai (Bandymų sen.)");
	});
});

describe("robots", () => {
	it("indexes French pages that qualify, never English ones in v1", () => {
		expect(robotsFor("fr", true)).toEqual({ index: true, follow: true });
		expect(robotsFor("fr", false)).toEqual({ index: false, follow: true });
		expect(robotsFor("en", true)).toEqual({ index: false, follow: true });
	});
});

describe("canonicalPath", () => {
	it("keeps France's prefix: every page of the French directory lives under /fr", () => {
		expect(canonicalPath("/fr")).toBeNull();
		expect(canonicalPath("/fr/cardiologue/75-paris")).toBeNull();
		expect(canonicalPath("/fr-en/directory")).toBeNull();
	});

	it("lowercases public paths but keeps percent-escapes and the practitioner space", () => {
		expect(canonicalPath("/fr/Cardiologue/75-PARIS")).toBe("/fr/cardiologue/75-paris");
		expect(canonicalPath("/FR/Cardiologue")).toBe("/fr/cardiologue");
		expect(canonicalPath("/fr/m%C3%A9decin")).toBeNull();
		expect(canonicalPath("/fr/pro/revendiquer/AbC")).toBeNull();
		expect(canonicalPath("/fr-en/pro/admin/revendications/AbC")).toBeNull();
		expect(canonicalPath("/fr/praticien/camille-exemple-19999990013")).toBeNull();
	});
});

describe("hreflang of the homes", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("links the homes of the open markets and the international home as x-default, on APP_URL", () => {
		vi.stubEnv("APP_URL", "https://apercura.org");
		expect(homeAlternates()).toEqual({
			"fr-FR": "https://apercura.org/fr",
			"de-AT": "https://apercura.org/at",
			"en-GB": "https://apercura.org/gb",
			"cs-CZ": "https://apercura.org/cz",
			"es-ES": "https://apercura.org/es",
			"it-IT": "https://apercura.org/it",
			"de-DE": "https://apercura.org/de",
			"de-CH": "https://apercura.org/ch",
			"fr-CH": "https://apercura.org/ch-fr",
			"it-CH": "https://apercura.org/ch-it",
			"et-EE": "https://apercura.org/ee",
			"pl-PL": "https://apercura.org/pl",
			"nb-NO": "https://apercura.org/no",
			"en-IE": "https://apercura.org/ie",
			"fi-FI": "https://apercura.org/fi",
			"lt-LT": "https://apercura.org/lt",
			"sl-SI": "https://apercura.org/si",
			"el-CY": "https://apercura.org/cy",
			"lv-LV": "https://apercura.org/lv",
			"sv-SE": "https://apercura.org/se",
			"en-MT": "https://apercura.org/mt",
			"hr-HR": "https://apercura.org/hr",
			"nl-NL": "https://apercura.org/nl",
			"nl-BE": "https://apercura.org/be",
			"fr-BE": "https://apercura.org/be-fr",
			"da-DK": "https://apercura.org/dk",
			"sk-SK": "https://apercura.org/sk",
			"is-IS": "https://apercura.org/is",
			"x-default": "https://apercura.org/",
		});
	});
});

describe("hreflang of the institutional pages", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("links the about page of every open market in its language, without x-default", () => {
		vi.stubEnv("APP_URL", "https://apercura.org");
		expect(crossMarketAlternates("/a-propos")).toEqual({
			"fr-FR": "https://apercura.org/fr/a-propos",
			"de-AT": "https://apercura.org/at/ueber-uns",
			"en-GB": "https://apercura.org/gb/about",
			"cs-CZ": "https://apercura.org/cz/o-projektu",
			"es-ES": "https://apercura.org/es/acerca-de",
			"it-IT": "https://apercura.org/it/chi-siamo",
			"de-DE": "https://apercura.org/de/ueber-uns",
			"de-CH": "https://apercura.org/ch/ueber-uns",
			"fr-CH": "https://apercura.org/ch-fr/a-propos",
			"it-CH": "https://apercura.org/ch-it/chi-siamo",
			"et-EE": "https://apercura.org/ee/projektist",
			"pl-PL": "https://apercura.org/pl/o-projekcie",
			"nb-NO": "https://apercura.org/no/om",
			"en-IE": "https://apercura.org/ie/about",
			"fi-FI": "https://apercura.org/fi/tietoa",
			"lt-LT": "https://apercura.org/lt/apie",
			"sl-SI": "https://apercura.org/si/o-projektu",
			"el-CY": "https://apercura.org/cy/schetika",
			"lv-LV": "https://apercura.org/lv/par-projektu",
			"sv-SE": "https://apercura.org/se/om",
			"en-MT": "https://apercura.org/mt/about",
			"hr-HR": "https://apercura.org/hr/o-projektu",
			"nl-NL": "https://apercura.org/nl/over",
			"nl-BE": "https://apercura.org/be/over",
			"fr-BE": "https://apercura.org/be-fr/a-propos",
			"da-DK": "https://apercura.org/dk/om",
			"sk-SK": "https://apercura.org/sk/o-projekte",
			"is-IS": "https://apercura.org/is/um",
		});
	});

	it("gives the open source page the same set, in the homes' languages", () => {
		vi.stubEnv("APP_URL", "https://apercura.org");
		const alternates = crossMarketAlternates("/open-source");
		const { "x-default": _, ...homes } = homeAlternates();
		expect(Object.keys(alternates)).toEqual(Object.keys(homes));
		expect(alternates["de-AT"]).toBe("https://apercura.org/at/open-source");
		expect(alternates["en-IE"]).toBe("https://apercura.org/ie/open-source");
		expect(alternates["it-CH"]).toBe("https://apercura.org/ch-it/open-source");
	});

	it("prints the head's set in the sitemaps: the homes', the institutional pages', no other", () => {
		vi.stubEnv("APP_URL", "https://apercura.org");
		expect(sitemapAlternates("/")).toEqual(homeAlternates());
		for (const path of CROSS_MARKET_PATHS) {
			expect(sitemapAlternates(path)).toEqual(crossMarketAlternates(path));
		}
		// Written for each market's sources and law: other pages.
		for (const path of ["/donnees", "/accessibilite", "/mentions-legales", "/annuaire", "/pro"]) {
			expect(sitemapAlternates(path)).toBeUndefined();
		}
	});
});

describe("hreflang below the homes", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("links a Swiss page to itself in the market's three languages, and to nothing else", () => {
		vi.stubEnv("APP_URL", "https://apercura.org");
		const facility = {
			pathname: "/praticien/[slug]",
			params: { slug: "kantonsspital-beispiel-h123456789" },
		} as const;
		const expected = {
			"de-CH": "https://apercura.org/ch/einrichtung/kantonsspital-beispiel-h123456789",
			"fr-CH": "https://apercura.org/ch-fr/etablissement/kantonsspital-beispiel-h123456789",
			"it-CH": "https://apercura.org/ch-it/struttura/kantonsspital-beispiel-h123456789",
		};
		for (const locale of ["de-CH", "fr-CH", "it-CH"] as const) {
			expect(marketAlternates(facility, locale)).toEqual(expected);
		}
		expect(
			marketAlternates(
				{
					pathname: "/[specialite]/[dept]/[[...rest]]",
					params: { specialite: "spital", dept: "bezirk-zuerich", rest: ["zuerich"] },
				},
				"it-CH",
			),
		).toEqual({
			// Each language's listing slug (#262); a district and a commune keep their one slug.
			"de-CH": "https://apercura.org/ch/spital/bezirk-zuerich/zuerich",
			"fr-CH": "https://apercura.org/ch-fr/hopitaux/bezirk-zuerich/zuerich",
			"it-CH": "https://apercura.org/ch-it/ospedali/bezirk-zuerich/zuerich",
		});
		// A canton under its official name in each language, both ways.
		const canton = {
			pathname: "/[specialite]/[dept]/[[...rest]]",
			params: { specialite: "apotheke", dept: "geneve", rest: undefined },
		} satisfies Href;
		const cantonAlternates = {
			"de-CH": "https://apercura.org/ch/apotheke/genf",
			"fr-CH": "https://apercura.org/ch-fr/pharmacies/geneve",
			"it-CH": "https://apercura.org/ch-it/farmacie/ginevra",
		};
		for (const locale of ["de-CH", "fr-CH", "it-CH"] as const) {
			expect(marketAlternates(canton, locale)).toEqual(cantonAlternates);
		}
		expect(marketAlternates("/mentions-legales", "fr-CH")).toEqual({
			"de-CH": "https://apercura.org/ch/impressum",
			"fr-CH": "https://apercura.org/ch-fr/mentions-legales",
			"it-CH": "https://apercura.org/ch-it/note-legali",
		});
		expect(marketAlternates("/annuaire", "de-CH")?.["it-CH"]).toBe(
			"https://apercura.org/ch-it/elenco",
		);
	});

	it("links a Belgian listing to itself in Dutch and French, each in its own slugs", () => {
		vi.stubEnv("APP_URL", "https://apercura.org");
		const liege = {
			pathname: "/[specialite]/[dept]/[[...rest]]",
			params: { specialite: "woonzorgcentra", dept: "liege", rest: ["liege"] },
		} satisfies Href;
		const expected = {
			"nl-BE": "https://apercura.org/be/woonzorgcentra/luik/liege",
			"fr-BE": "https://apercura.org/be-fr/maisons-de-repos/liege/liege",
		};
		expect(marketAlternates(liege, "nl-BE")).toEqual(expected);
		expect(marketAlternates(liege, "fr-BE")).toEqual(expected);
		expect(
			marketAlternates(
				{
					pathname: "/annuaire/[dept]/[commune]",
					params: { dept: "bruxelles-capitale-brussel-hoofdstad", commune: "ixelles-elsene" },
				},
				"fr-BE",
			),
		).toEqual({
			"nl-BE": "https://apercura.org/be/overzicht/brussel-hoofdstad/elsene",
			"fr-BE": "https://apercura.org/be-fr/annuaire/bruxelles-capitale/ixelles",
		});
	});

	it("gives no alternate to a market of one indexed language, nor to an interface translation", () => {
		expect(marketAlternates("/annuaire", "it-IT")).toBeUndefined();
		expect(marketAlternates("/annuaire", "en-IE")).toBeUndefined();
		expect(marketAlternates("/annuaire", "sv-SE")).toBeUndefined();
		expect(marketAlternates("/annuaire", "en-MT")).toBeUndefined();
		expect(marketAlternates("/annuaire", "fr")).toBeUndefined();
		expect(marketAlternates("/annuaire", "en")).toBeUndefined();
	});
});

describe("sitemap paths", () => {
	it("puts the French paths of the read models under France's segment", () => {
		expect(francePath("/")).toBe("/fr");
		expect(francePath("/praticien/camille-exemple-19999990013")).toBe(
			"/fr/praticien/camille-exemple-19999990013",
		);
	});
});

describe("pickMessages", () => {
	it("keeps only the named namespaces, with their nesting", () => {
		const messages = { a: { b: { c: "1" }, d: "2" }, e: "3", f: { g: "4" } };
		expect(pickMessages(messages, ["a.b", "f", "missing.key"])).toEqual({
			a: { b: { c: "1" } },
			f: { g: "4" },
		});
	});
});

describe("sitemap XML", () => {
	it("writes a sitemaps.org index and url set, escaped, without changefreq or priority", () => {
		const index = sitemapIndexXml([
			{ loc: "https://apercura.example/sitemaps/pages-0.xml" },
			{ loc: "https://apercura.example/sitemaps/praticiens-0.xml", lastmod: "2026-11-19" },
		]);
		expect(index).toMatchSnapshot();
		const set = urlSetXml([
			{ loc: "https://apercura.example/praticien/a&b-19999990013", lastmod: "2026-11-19" },
		]);
		expect(set).toContain("<loc>https://apercura.example/praticien/a&amp;b-19999990013</loc>");
		expect(set).not.toMatch(/changefreq|priority/);
		expect(set.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
		// No alternates: no xhtml namespace.
		expect(set).not.toContain("xmlns:xhtml");
	});

	it("prints an entry's hreflang alternates as xhtml:link after its URL", () => {
		const set = urlSetXml([
			{
				loc: "https://apercura.example/de/ueber-uns",
				alternates: {
					"de-DE": "https://apercura.example/de/ueber-uns",
					"de-AT": "https://apercura.example/at/ueber-uns",
				},
			},
			{ loc: "https://apercura.example/de/daten" },
		]);
		expect(set).toContain(
			'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
		);
		expect(set).toContain(
			'<url><loc>https://apercura.example/de/ueber-uns</loc><xhtml:link rel="alternate" hreflang="de-DE" href="https://apercura.example/de/ueber-uns"/><xhtml:link rel="alternate" hreflang="de-AT" href="https://apercura.example/at/ueber-uns"/></url>',
		);
		expect(set).toContain("<url><loc>https://apercura.example/de/daten</loc></url>");
	});
});

describe("search engine verification", () => {
	it("prints nothing until a token is configured", () => {
		expect(siteVerification({})).toBeUndefined();
		expect(siteVerification({ GOOGLE_SITE_VERIFICATION: " ", BING_SITE_VERIFICATION: "" })).toBe(
			undefined,
		);
	});

	it("maps Google's token and Bing's msvalidate.01", () => {
		expect(
			siteVerification({ GOOGLE_SITE_VERIFICATION: "g-token", BING_SITE_VERIFICATION: "b-token" }),
		).toEqual({ google: "g-token", other: { "msvalidate.01": "b-token" } });
		expect(siteVerification({ BING_SITE_VERIFICATION: "b-token" })).toEqual({
			other: { "msvalidate.01": "b-token" },
		});
	});
});
