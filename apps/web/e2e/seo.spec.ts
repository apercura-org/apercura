import { signRevalidation } from "@apercura/core/revalidation";
import { type APIRequestContext, expect, test } from "@playwright/test";
import type { Locale } from "../src/i18n/locales";
import { ogImageFile, ogImagesOf } from "../src/lib/og-files";
import { E2E_BOOKING_ENV } from "./booking-env";
import { BOOKING_PRACTITIONERS } from "./booking-seed";
import { testDb } from "./pro";
import { parse } from "./seo-html";

/*
 * Technical SEO of every public page type, read from the SERVER HTML (what
 * crawlers get): one title and description of the right length, a self
 * canonical, the robots policy, one parseable JSON-LD @graph of linked
 * entities, one h1, hreflang on the homes and the institutional pages (about, open source), and between the three languages of a Swiss page
 * below them. Then status codes and the redirects of the former scheme and hosts (the
 * sitemaps are sitemap.spec.ts's). Against the
 * SYNTHETIC fixtures (fictitious people, RPPS 1999999xxxx).
 */

const OWNER = { rpps: "19999991383", slug: "ines-essaibm-19999991383" };
const BOOKABLE = BOOKING_PRACTITIONERS.direct.slug;
/** A Croatian family doctor of the synthetic fixtures (packages/etl/fixtures/hr). */
const HR_DOCTOR = "/hr/lijecnik/ana-primjer-hr5550001";

type Expected = {
	path: string;
	robots: "index, follow" | "noindex, follow";
	/** schema.org types the page's graph must contain. */
	types: string[];
	lang?:
		| "fr"
		| "en"
		| "de"
		| "es"
		| "it"
		| "de-AT"
		| "en-GB"
		| "cs-CZ"
		| "es-ES"
		| "it-IT"
		| "de-DE"
		| "de-CH"
		| "fr-CH"
		| "it-CH"
		| "et-EE"
		| "pl-PL"
		| "nb-NO"
		| "en-IE"
		| "fi-FI"
		| "lt-LT"
		| "sl-SI"
		| "el-CY"
		| "lv-LV"
		| "sv-SE"
		| "en-MT"
		| "hr-HR"
		| "nl-NL"
		| "nl-BE"
		| "fr-BE"
		| "da-DK"
		| "sk-SK"
		| "is-IS";
	/** The homes (`/fr` and the international `/`) print hreflang `fr-FR` and `x-default`. */
	hreflang?: true;
	/**
	 * A Swiss page below the homes: the same page in the market's three languages (paths by
	 * hreflang), and no other alternate.
	 */
	swiss?: { "de-CH": string; "fr-CH": string; "it-CH": string };
	/** A Belgian page below the homes: the same page in Dutch and in French, and no other alternate. */
	belgian?: { "nl-BE": string; "fr-BE": string };
	/**
	 * An institutional page written for no market (about, open source): the same page in every
	 * open market's language, as the homes, without `x-default`.
	 */
	everyMarket?: true;
};

/** Belgium's two languages of one page, as `Expected` entries. */
const belgianPages = (
	paths: { "nl-BE": string; "fr-BE": string },
	expected: Omit<Expected, "path" | "lang" | "belgian">,
): Expected[] =>
	(["nl-BE", "fr-BE"] as const).map((lang) => ({
		...expected,
		path: paths[lang],
		lang,
		belgian: paths,
	}));

/** Switzerland's three languages of one page, as `Expected` entries. */
const swissPages = (
	paths: { "de-CH": string; "fr-CH": string; "it-CH": string },
	expected: Omit<Expected, "path" | "lang" | "swiss">,
): Expected[] =>
	(["de-CH", "fr-CH", "it-CH"] as const).map((lang) => ({
		...expected,
		path: paths[lang],
		lang,
		swiss: paths,
	}));

const PAGES: Expected[] = [
	// The international home: in English, indexed, outside the locales.
	{
		path: "/",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "en",
		hreflang: true,
	},
	{
		path: "/fr",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		hreflang: true,
	},
	{
		path: "/fr/medecin-generaliste",
		robots: "index, follow",
		types: ["CollectionPage", "ItemList"],
	},
	// Austria, indexed in German under its own segment.
	{
		path: "/at",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "de-AT",
		hreflang: true,
	},
	{
		path: "/at/allgemeinmedizin/wien",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "de-AT",
	},
	{
		path: "/at/arzt/anna-beispiel-w900001",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "IndividualPhysician", "PhysiciansOffice"],
		lang: "de-AT",
	},
	// The United Kingdom, indexed in British English under its own segment.
	{
		path: "/gb",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "en-GB",
		hreflang: true,
	},
	{
		path: "/gb/gp-practices/stockton-on-tees",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "en-GB",
	},
	{
		path: "/gb/gp-practices/north-east",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "en-GB",
	},
	{
		path: "/gb/practice/the-example-surgery-a99001",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "MedicalClinic"],
		lang: "en-GB",
	},
	// Czechia, indexed in Czech under its own segment.
	{
		path: "/cz",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "cs-CZ",
		hreflang: true,
	},
	{
		path: "/cz/prakticky-lekar/praha/praha-2",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "cs-CZ",
	},
	{
		path: "/cz/zarizeni/mudr-jana-ukazkova-900001",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "MedicalClinic"],
		lang: "cs-CZ",
	},
	// Poland, indexed in Polish under its own segment.
	{
		path: "/pl",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "pl-PL",
		hreflang: true,
	},
	{
		path: "/pl/stomatologia/legnica",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "pl-PL",
	},
	{
		path: "/pl/placowka/szpital-przykladowy-900001",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "Hospital"],
		lang: "pl-PL",
	},
	// Finland, indexed in Finnish under its own segment.
	{
		path: "/fi",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "fi-FI",
		hreflang: true,
	},
	{
		path: "/fi/terveysasemat/pirkanmaan-hyvinvointialue/tampere",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "fi-FI",
	},
	{
		path: "/fi/toimipiste/esimerkkilan-keskussairaala-e5e00003000040008000000000000001",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "Hospital"],
		lang: "fi-FI",
	},
	// Lithuania, indexed in Lithuanian under its own segment.
	{
		path: "/lt",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "lt-LT",
		hreflang: true,
	},
	{
		path: "/lt/medicinos-centrai/vilniaus-miesto-savivaldybe",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "lt-LT",
	},
	{
		path: "/lt/istaiga/uab-pavyzdine-klinika-9000-90000001",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "MedicalClinic"],
		lang: "lt-LT",
	},
	// Spain, indexed in Spanish under its own segment (`es` alone stays France in Spanish, `/fr-es`).
	{
		path: "/es",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "es-ES",
		hreflang: true,
	},
	{
		path: "/es/dentistas/madrid/madrid",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "es-ES",
	},
	{
		path: "/es/centro/clinica-dental-ejemplo-centro-1328900001",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "Dentist"],
		lang: "es-ES",
	},
	// Italy, indexed in Italian under its own segment.
	{
		path: "/it",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "it-IT",
		hreflang: true,
	},
	{
		path: "/it/farmacie/roma/roma",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "it-IT",
	},
	{
		path: "/it/farmacie/lazio",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "it-IT",
	},
	{
		path: "/it/struttura/farmacia-esempio-f9000001",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "Pharmacy"],
		lang: "it-IT",
	},
	{
		path: "/it/struttura/ospedale-esempio-s990001",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "Hospital"],
		lang: "it-IT",
	},
	// A regional list's places and listings (#331).
	{
		path: "/it/struttura/consultorio-esempio-n980004",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "MedicalClinic"],
		lang: "it-IT",
	},
	{
		path: "/it/struttura/residenza-esempio-torino-r679001",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "MedicalOrganization"],
		lang: "it-IT",
	},
	{
		path: "/it/consultori/torino/torino",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "it-IT",
	},
	// Germany, indexed in German under its own segment (`de` alone stays France in German, `/fr-de`).
	{
		path: "/de",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "de-DE",
		hreflang: true,
	},
	{
		path: "/de/krankenhaeuser/potsdam",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "de-DE",
	},
	{
		path: "/de/einrichtung/universitaetsklinikum-beispielstadt-campus-nord-k7f80f63906",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "Hospital"],
		lang: "de-DE",
	},
	{
		path: "/de/einrichtung/beispiel-apotheke-th9001",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "Pharmacy"],
		lang: "de-DE",
	},
	// Its care homes and hospices (#327): organisations that provide care, never a person.
	{
		path: "/de/einrichtung/seniorenzentrum-beispielhof-pnw393d4613cb",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "MedicalOrganization"],
		lang: "de-DE",
	},
	{
		path: "/de/einrichtung/hospiz-musterhaus-hbe469990001",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "MedicalOrganization"],
		lang: "de-DE",
	},
	{
		path: "/de/pflegeheime/koeln",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "de-DE",
	},
	// Slovenia, indexed in Slovenian: its home in the homes' cluster, a doctor as a physician.
	{
		path: "/si",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "sl-SI",
		hreflang: true,
	},
	{
		path: "/si/zdravnik/ana-primer-si90001",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "IndividualPhysician", "MedicalClinic"],
		lang: "sl-SI",
	},
	// Croatia, indexed in Croatian: its home in the homes' cluster, a doctor as a physician.
	{
		path: "/hr",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "hr-HR",
		hreflang: true,
	},
	{
		path: HR_DOCTOR,
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "IndividualPhysician", "MedicalClinic"],
		lang: "hr-HR",
	},
	// Switzerland, indexed in German, French and Italian: each home in the homes' cluster, every
	// other page with its two other languages.
	...(["/ch", "/ch-fr", "/ch-it"] as const).map(
		(path, index): Expected => ({
			path,
			robots: "index, follow",
			types: ["WebPage", "WebSite", "Organization"],
			lang: (["de-CH", "fr-CH", "it-CH"] as const)[index],
			hreflang: true,
		}),
	),
	...swissPages(
		{ "de-CH": "/ch/verzeichnis", "fr-CH": "/ch-fr/annuaire", "it-CH": "/ch-it/elenco" },
		{ robots: "index, follow", types: ["CollectionPage", "ItemList"] },
	),
	...swissPages(
		{
			"de-CH": "/ch/einrichtung/stadtspital-musterberg-nord-h367757611",
			"fr-CH": "/ch-fr/etablissement/stadtspital-musterberg-nord-h367757611",
			"it-CH": "/ch-it/struttura/stadtspital-musterberg-nord-h367757611",
		},
		{ robots: "index, follow", types: ["WebPage", "BreadcrumbList", "Hospital"] },
	),
	...swissPages(
		{
			"de-CH": "/ch/einrichtung/pharmacie-de-l-exemple-gep876101869",
			"fr-CH": "/ch-fr/etablissement/pharmacie-de-l-exemple-gep876101869",
			"it-CH": "/ch-it/struttura/pharmacie-de-l-exemple-gep876101869",
		},
		{ robots: "index, follow", types: ["WebPage", "BreadcrumbList", "Pharmacy"] },
	),
	...swissPages(
		// Each language's listing slug and canton name (#262).
		{
			"de-CH": "/ch/spital/zuerich",
			"fr-CH": "/ch-fr/hopitaux/zurich",
			"it-CH": "/ch-it/ospedali/zurigo",
		},
		{ robots: "index, follow", types: ["CollectionPage", "BreadcrumbList", "ItemList"] },
	),
	...swissPages(
		{
			"de-CH": "/ch/spital/bezirk-zuerich/zuerich",
			"fr-CH": "/ch-fr/hopitaux/bezirk-zuerich/zuerich",
			"it-CH": "/ch-it/ospedali/bezirk-zuerich/zuerich",
		},
		{ robots: "index, follow", types: ["CollectionPage", "BreadcrumbList", "ItemList"] },
	),
	...swissPages(
		{
			"de-CH": "/ch/apotheke/genf",
			"fr-CH": "/ch-fr/pharmacies/geneve",
			"it-CH": "/ch-it/farmacie/ginevra",
		},
		{ robots: "index, follow", types: ["CollectionPage", "BreadcrumbList", "ItemList"] },
	),
	// Estonia, indexed in Estonian under its own segment.
	{
		path: "/ee",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "et-EE",
		hreflang: true,
	},
	// Norway, indexed in Norwegian under its own segment.
	{
		path: "/no",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "nb-NO",
		hreflang: true,
	},
	// Ireland, indexed in English: its home in the homes' cluster, its directory without alternates.
	{
		path: "/ie",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "en-IE",
		hreflang: true,
	},
	{
		path: "/ie/directory",
		robots: "index, follow",
		types: ["CollectionPage", "ItemList"],
		lang: "en-IE",
	},
	// Cyprus, indexed in Greek under its own segment.
	{
		path: "/cy",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "el-CY",
		hreflang: true,
	},
	// Sweden, indexed in Swedish: its home in the homes' cluster, its directory without alternates.
	{
		path: "/se",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "sv-SE",
		hreflang: true,
	},
	{
		path: "/se/katalog",
		robots: "index, follow",
		types: ["CollectionPage", "ItemList"],
		lang: "sv-SE",
	},
	// Malta, indexed in English: its home in the homes' cluster, a locality's listing, a pharmacy.
	{
		path: "/mt",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "en-MT",
		hreflang: true,
	},
	{
		path: "/mt/community-pharmacies/southern-harbour/valletta",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "en-MT",
	},
	{
		path: "/mt/facility/example-valletta-pharmacy-dl901",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "Pharmacy"],
		lang: "en-MT",
	},
	// The Netherlands, indexed in Dutch: its home in the homes' cluster, a municipality's listing,
	// a pharmacy, a hospital and a GP out-of-hours post.
	{
		path: "/nl",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "nl-NL",
		hreflang: true,
	},
	{
		path: "/nl/apotheek/noord-holland/amsterdam",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "nl-NL",
	},
	{
		path: "/nl/zorglocatie/voorbeeldapotheek-centrum-a990000000001",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "Pharmacy"],
		lang: "nl-NL",
	},
	{
		path: "/nl/zorglocatie/voorbeeld-ziekenhuis-utrecht-z990101",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "Hospital"],
		lang: "nl-NL",
	},
	// A GP out-of-hours post of RIVM's map (#335), and the national listing of the posts (the
	// fixture's municipalities hold one post each, too few to be indexed).
	{
		path: "/nl/zorglocatie/huisartsenpost-sneek-h9902",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "MedicalClinic"],
		lang: "nl-NL",
	},
	{
		path: "/nl/huisartsenpost",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "nl-NL",
	},
	// Denmark, indexed in Danish: its home in the homes' cluster, a municipality's listing, a
	// pharmacy and a branch.
	{
		path: "/dk",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "da-DK",
		hreflang: true,
	},
	{
		path: "/dk/apoteker/oestdanmark/koebenhavn",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "da-DK",
	},
	{
		path: "/dk/virksomhed/koebenhavn-eksempel-apotek-ap9001",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "Pharmacy"],
		lang: "da-DK",
	},
	{
		path: "/dk/virksomhed/frederiksberg-svane-eksempel-apotek-filial-ap9002f1",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "Pharmacy"],
		lang: "da-DK",
	},
	// Iceland, indexed in Icelandic: its home in the homes' cluster, a municipality's listing, a
	// pharmacy, a branch and a medical centre.
	{
		path: "/is",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "is-IS",
		hreflang: true,
	},
	{
		path: "/is/lyfjabudir/hofudborgarsvaedid/reykjavik",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "is-IS",
	},
	{
		path: "/is/starfsstod/daemaapotek-reykjavik-1-aa7f96ece12",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "Pharmacy"],
		lang: "is-IS",
	},
	{
		path: "/is/starfsstod/profunarlyf-reykjavik-2-lyfjautibu-b-alftanes-u2c11870c7e",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "Pharmacy"],
		lang: "is-IS",
	},
	{
		path: "/is/starfsstod/daemalaeknastodin-lbb9a5d8a3c",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "MedicalClinic"],
		lang: "is-IS",
	},
	// Belgium, indexed in Dutch and in French: its homes in the homes' cluster, a municipality's
	// listing, a Flemish care home and a Walloon one.
	{
		path: "/be",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "nl-BE",
		hreflang: true,
	},
	{
		path: "/be-fr",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "fr-BE",
		hreflang: true,
	},
	...belgianPages(
		{
			"nl-BE": "/be/woonzorgcentra/oost-vlaanderen/gent",
			"fr-BE": "/be-fr/maisons-de-repos/flandre-orientale/gent",
		},
		{ robots: "index, follow", types: ["CollectionPage", "BreadcrumbList", "ItemList"] },
	),
	...belgianPages(
		{
			"nl-BE": "/be/woonzorgcentra/luik/liege",
			"fr-BE": "/be-fr/maisons-de-repos/liege/liege",
		},
		{ robots: "index, follow", types: ["CollectionPage", "BreadcrumbList", "ItemList"] },
	),
	...belgianPages(
		{
			"nl-BE": "/be/zorglocatie/wzc-voorbeeldhof-v99910",
			"fr-BE": "/be-fr/etablissement/wzc-voorbeeldhof-v99910",
		},
		{ robots: "index, follow", types: ["WebPage", "BreadcrumbList", "MedicalOrganization"] },
	),
	...belgianPages(
		{
			"nl-BE": "/be/zorglocatie/residence-exemple-des-saules-w162063901",
			"fr-BE": "/be-fr/etablissement/residence-exemple-des-saules-w162063901",
		},
		{ robots: "index, follow", types: ["WebPage", "BreadcrumbList", "MedicalOrganization"] },
	),
	// A maison médicale of INAMI's list and the City of Brussels' listing of them (#333).
	...belgianPages(
		{
			"nl-BE": "/be/wijkgezondheidscentra/brussel-hoofdstad/brussel",
			"fr-BE": "/be-fr/maisons-medicales/bruxelles-capitale/bruxelles",
		},
		{ robots: "index, follow", types: ["CollectionPage", "BreadcrumbList", "ItemList"] },
	),
	...belgianPages(
		{
			"nl-BE": "/be/zorglocatie/maison-medicale-exemple-du-midi-r89900101",
			"fr-BE": "/be-fr/etablissement/maison-medicale-exemple-du-midi-r89900101",
		},
		{ robots: "index, follow", types: ["WebPage", "BreadcrumbList", "MedicalClinic"] },
	),
	// Slovakia, indexed in Slovak: its home in the homes' cluster, a municipality's listing, a
	// pharmacy and a facility named after its (made-up) doctor.
	{
		path: "/sk",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "sk-SK",
		hreflang: true,
	},
	{
		path: "/sk/lekarne/banska-bystrica/banska-bystrica",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "sk-SK",
	},
	{
		path: "/sk/zariadenie/lekaren-priklad-bl99001",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "Pharmacy"],
		lang: "sk-SK",
	},
	{
		path: "/sk/zariadenie/vseobecna-ambulancia-pre-dospelych-mudr-jan-priklad-zvolen-vzor-med-s-r-o-b5140055959",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "MedicalClinic"],
		lang: "sk-SK",
	},
	// A canton without districts: its stand-in district's listing is never indexed.
	{
		path: "/ch/apotheke/canton-de-geneve",
		robots: "noindex, follow",
		types: ["CollectionPage", "BreadcrumbList"],
		lang: "de-CH",
	},
	// Latvia, indexed in Latvian under its own segment: GP practices, hospitals and pharmacies.
	{
		path: "/lv",
		robots: "index, follow",
		types: ["WebPage", "WebSite", "Organization"],
		lang: "lv-LV",
		hreflang: true,
	},
	{
		path: "/lv/katalogs",
		robots: "index, follow",
		types: ["CollectionPage", "ItemList"],
		lang: "lv-LV",
	},
	// A state city: a municipality whose listing is its town's too.
	{
		path: "/lv/gimenes-arstu-prakses/riga",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "lv-LV",
	},
	{
		path: "/lv/gimenes-arstu-prakses/siguldas-novads/mores-pagasts",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
		lang: "lv-LV",
	},
	{
		path: "/lv/iestade/ilzes-paraugas-gimenes-arsta-prakse-g010000006",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "MedicalClinic"],
		lang: "lv-LV",
	},
	// Two sites: two MedicalClinic entities, and a title whose place leaves no room for the brand.
	{
		path: "/lv/iestade/paraugu-veselibas-centrs-g900000014",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "MedicalClinic"],
		lang: "lv-LV",
	},
	{
		path: "/lv/iestade/paraugu-aptieka-1-a900001",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "Pharmacy"],
		lang: "lv-LV",
	},
	{
		path: "/lv/iestade/paraugu-regionala-slimnica-s9004",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "Hospital"],
		lang: "lv-LV",
	},
	{
		path: "/fr/medecin-generaliste/75-paris",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
	},
	{
		path: "/fr/medecin-generaliste/75-paris/2",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
	},
	{
		path: "/fr/medecin-generaliste/75-paris/paris-15e-arrondissement",
		robots: "index, follow",
		types: ["CollectionPage", "BreadcrumbList", "ItemList"],
	},
	{ path: "/fr/cardiologue/75-paris", robots: "noindex, follow", types: ["CollectionPage"] },
	{ path: "/fr/annuaire", robots: "index, follow", types: ["CollectionPage", "ItemList"] },
	{ path: "/fr/annuaire/75-paris", robots: "index, follow", types: ["CollectionPage", "ItemList"] },
	// Lyon has fewer than three practitioners per listing in the fixtures.
	{ path: "/fr/annuaire/69-rhone/lyon", robots: "noindex, follow", types: ["CollectionPage"] },
	{
		path: "/fr/praticien/camille-exemple-19999990013",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "IndividualPhysician", "PhysiciansOffice"],
	},
	{
		path: "/fr/praticien/fanny-placebo-19999990088",
		robots: "index, follow",
		types: ["Person", "Hospital"],
	},
	{
		path: "/fr/praticien/alice-specimen-19999990039",
		robots: "index, follow",
		types: ["IndividualPhysician", "MedicalClinic"],
	},
	{ path: `/fr/praticien/${OWNER.slug}`, robots: "index, follow", types: ["Dentist"] },
	{ path: `/fr/praticien/${BOOKABLE}`, robots: "index, follow", types: ["IndividualPhysician"] },
	{
		path: "/fr/etablissement/centre-hospitalier-fictif-2a9999001",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList", "Hospital"],
	},
	{ path: "/fr/pro", robots: "index, follow", types: ["WebPage"] },
	{
		path: "/fr/remplacement/calcul-retrocession",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList"],
	},
	{
		path: "/fr/a-propos",
		robots: "index, follow",
		types: ["AboutPage", "BreadcrumbList"],
		everyMarket: true,
	},
	// The same about and open source pages in other markets sharing a language: regional
	// variants of one another, linked by hreflang rather than duplicates.
	{
		path: "/at/ueber-uns",
		robots: "index, follow",
		types: ["AboutPage", "BreadcrumbList"],
		lang: "de-AT",
		everyMarket: true,
	},
	{
		path: "/ch-it/open-source",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList"],
		lang: "it-CH",
		everyMarket: true,
	},
	{
		path: "/ie/open-source",
		robots: "index, follow",
		types: ["WebPage", "BreadcrumbList"],
		lang: "en-IE",
		everyMarket: true,
	},
	{ path: "/fr/donnees", robots: "index, follow", types: ["WebPage", "BreadcrumbList"] },
	{ path: "/fr/mentions-legales", robots: "index, follow", types: ["WebPage"] },
	{ path: "/fr-en", robots: "noindex, follow", types: ["WebSite"], lang: "en" },
	{
		path: "/fr-en/practitioner/camille-exemple-19999990013",
		robots: "noindex, follow",
		types: ["IndividualPhysician"],
		lang: "en",
	},
	{ path: "/fr-en/directory", robots: "noindex, follow", types: ["CollectionPage"], lang: "en" },
	// German, Spanish and Italian: interface only, never indexed in v1.
	...(
		[
			["de", "behandler", "verzeichnis"],
			["es", "profesional", "directorio"],
			["it", "professionista", "elenco"],
		] as const
	).flatMap(([lang, practitioner, directory]): Expected[] => [
		{ path: `/fr-${lang}`, robots: "noindex, follow", types: ["WebSite"], lang },
		{
			path: `/fr-${lang}/${practitioner}/camille-exemple-19999990013`,
			robots: "noindex, follow",
			types: ["IndividualPhysician"],
			lang,
		},
		{
			path: `/fr-${lang}/${directory}`,
			robots: "noindex, follow",
			types: ["CollectionPage"],
			lang,
		},
	]),
];

const OG_LOCALES = {
	fr: "fr_FR",
	en: "en_GB",
	de: "de_DE",
	es: "es_ES",
	it: "it_IT",
	"de-AT": "de_AT",
	"en-GB": "en_GB",
	"cs-CZ": "cs_CZ",
	"es-ES": "es_ES",
	"it-IT": "it_IT",
	"de-DE": "de_DE",
	"de-CH": "de_CH",
	"fr-CH": "fr_CH",
	"it-CH": "it_CH",
	"et-EE": "et_EE",
	"pl-PL": "pl_PL",
	"nb-NO": "nb_NO",
	"en-IE": "en_IE",
	"fi-FI": "fi_FI",
	"lt-LT": "lt_LT",
	"sl-SI": "sl_SI",
	"el-CY": "el_CY",
	"lv-LV": "lv_LV",
	"sv-SE": "sv_SE",
	"en-MT": "en_MT",
	"hr-HR": "hr_HR",
	"nl-NL": "nl_NL",
	"nl-BE": "nl_BE",
	"fr-BE": "fr_BE",
	"da-DK": "da_DK",
	"sk-SK": "sk_SK",
	"is-IS": "is_IS",
} as const;

const FORBIDDEN_KEYS = ["aggregateRating", "review", "reviews", "ratingValue"];
/** schema.org LocalBusiness subtypes the pages use (Hospital through EmergencyService). */
const LOCAL_BUSINESSES = new Set([
	"IndividualPhysician",
	"Dentist",
	"PhysiciansOffice",
	"MedicalClinic",
	"Hospital",
	"Pharmacy",
]);

type Node = Record<string, unknown> & { "@type"?: string; "@id"?: string };

/** Every `{"@id": …}` reference in a value (objects with nothing but an id). */
function references(value: unknown): string[] {
	if (Array.isArray(value)) return value.flatMap(references);
	if (value && typeof value === "object") {
		const entries = Object.entries(value);
		if (entries.length === 1 && entries[0]?.[0] === "@id") return [String(entries[0][1])];
		return entries.flatMap(([, item]) => references(item));
	}
	return [];
}

function keysOf(value: unknown): string[] {
	if (Array.isArray(value)) return value.flatMap(keysOf);
	if (value && typeof value === "object") {
		return Object.entries(value).flatMap(([key, item]) => [key, ...keysOf(item)]);
	}
	return [];
}

async function revalidate(request: APIRequestContext, tags: string[]) {
	const body = JSON.stringify({ tags });
	const timestamp = Math.floor(Date.now() / 1000);
	const response = await request.post("/api/revalidate", {
		data: body,
		headers: {
			"content-type": "application/json",
			"x-apercura-timestamp": String(timestamp),
			"x-apercura-signature": signRevalidation(E2E_BOOKING_ENV.REVALIDATE_SECRET, timestamp, body),
		},
	});
	expect(response.ok()).toBe(true);
}

/** An owner-completed page: published profile with languages and a website (synthetic). */
test.beforeAll(async ({ request }) => {
	const sql = testDb();
	try {
		const [row] = await sql<{ id: number }[]>`
			SELECT id FROM directory.practitioners WHERE national_id = ${OWNER.rpps}
		`;
		if (!row) throw new Error("Import the synthetic fixtures first");
		await sql`
			INSERT INTO directory.practitioner_profiles
				(practitioner_id, headline, languages, website, show_phone, published_at)
			VALUES (${row.id}, 'Cabinet fictif', ${["fr", "en"]}, 'https://cabinet-fictif.example', true, now())
			ON CONFLICT (practitioner_id) DO UPDATE SET languages = EXCLUDED.languages,
				website = EXCLUDED.website, published_at = EXCLUDED.published_at
		`;
		await sql`SELECT directory.refresh_practitioner(${[row.id]}::integer[])`;
		await revalidate(request, [`practitioner:${row.id}`]);
	} finally {
		await sql.end();
	}
});

for (const expected of PAGES) {
	test(`${expected.path}: metadata, robots and one JSON-LD graph in the server HTML`, async ({
		request,
		baseURL,
	}) => {
		const response = await request.get(expected.path, { maxRedirects: 0 });
		expect(response.status()).toBe(200);
		const page = parse(await response.text());
		const origin = new URL(baseURL ?? "").origin;

		expect(page.lang).toBe(expected.lang ?? "fr");
		expect(page.titles).toHaveLength(1);
		const title = page.titles[0] ?? "";
		expect(title.length).toBeLessThanOrEqual(60);
		// The brand ends every title, unless a practitioner's (or a UK practice's, a Czech or a Slovak
		// facility's, an Italian or a Lithuanian place's) place would not fit with it.
		if (!/ · Apercura$|^Apercura · /.test(title)) {
			expect(expected.path).toMatch(
				/^\/(?:fr(?:-[a-z]{2})?\/[a-z]+\/[a-z0-9-]+-\d{11}|at\/arzt\/[a-z0-9-]+-[a-z]{1,2}\d{1,9}|gb\/practice\/[a-z0-9-]+-[a-z0-9]{2,12}|cz\/zarizeni\/[a-z0-9-]+-\d{1,9}|es\/centro\/[a-z0-9-]+-\d{10}|it\/struttura\/[a-z0-9-]+-(?:[fpstrn]\d{1,8}|b[rdc][0-9a-z]{1,10}|c[0-9a-f]{10})|de\/einrichtung\/[a-z0-9-]+-(?:k|r|bb|be|pnw|pbb|phh|pth|hth)[0-9a-f]{10}|de\/einrichtung\/[a-z0-9-]+-(?:th\d{1,7}|[ph]be\d{9})|ch(?:-fr|-it)?\/(?:einrichtung|etablissement|struttura)\/[a-z0-9-]+-[a-z]{1,3}\d{1,14}|pl\/placowka\/[a-z0-9-]+-\d{1,10}|lv\/iestade\/[a-z0-9-]+-[gas]\d{1,9}|lt\/istaiga\/[a-z0-9-]+-[1-9]\d{0,6}-(?:[1-9]\d{0,9}|v[0-9a-f]{8})|fi\/toimipiste\/[a-z0-9-]+-[0-9a-f]{32}|mt\/facility\/[a-z0-9-]+-dl\d{3,4}|nl\/zorglocatie\/[a-z0-9-]+-(?:a\d{12}|x[0-9a-f]{10}|z\d{6}|h\d{1,4})|be(?:-fr)?\/(?:zorglocatie|etablissement)\/[a-z0-9-]+-(?:v\d{4,7}(?:s[0-9a-f]{6})?|w\d{9}|r\d{8})|sk\/zariadenie\/[a-z0-9-]+-(?:b[0-9a-f]{10}|bl\d{1,9}|tl?\d{1,9}))$/,
			);
			expect(`${title} · Apercura`.length).toBeGreaterThan(60);
		}
		const [description] = page.meta("description");
		expect(description?.length).toBeGreaterThan(40);
		expect(description?.length).toBeLessThanOrEqual(155);
		expect(page.h1).toBe(1);

		// Self canonical, absolute; robots by the indexing rules; hreflang on the homes, the
		// institutional pages and the Swiss pages only.
		const canonical = page.links.filter((link) => link.rel === "canonical");
		expect(canonical).toHaveLength(1);
		expect(new URL(canonical[0]?.href ?? "").pathname.replace(/\/$/, "")).toBe(
			expected.path.replace(/\/$/, ""),
		);
		expect(canonical[0]?.href?.startsWith(origin)).toBe(true);
		expect(page.meta("robots")).toEqual([expected.robots]);
		const alternates = page.links
			.filter((link) => link.hreflang)
			.map((link) => ({
				rel: link.rel,
				hreflang: link.hreflang,
				href: link.href?.replace(/\/$/, ""),
			}));
		if (expected.hreflang) {
			// The homes of the open markets (Switzerland's three) and the international one.
			expect(alternates).toHaveLength(29);
			expect(alternates).toEqual(
				expect.arrayContaining([
					{ rel: "alternate", hreflang: "fr-FR", href: `${origin}/fr` },
					{ rel: "alternate", hreflang: "de-AT", href: `${origin}/at` },
					{ rel: "alternate", hreflang: "en-GB", href: `${origin}/gb` },
					{ rel: "alternate", hreflang: "cs-CZ", href: `${origin}/cz` },
					{ rel: "alternate", hreflang: "es-ES", href: `${origin}/es` },
					{ rel: "alternate", hreflang: "it-IT", href: `${origin}/it` },
					{ rel: "alternate", hreflang: "de-DE", href: `${origin}/de` },
					{ rel: "alternate", hreflang: "de-CH", href: `${origin}/ch` },
					{ rel: "alternate", hreflang: "fr-CH", href: `${origin}/ch-fr` },
					{ rel: "alternate", hreflang: "it-CH", href: `${origin}/ch-it` },
					{ rel: "alternate", hreflang: "et-EE", href: `${origin}/ee` },
					{ rel: "alternate", hreflang: "pl-PL", href: `${origin}/pl` },
					{ rel: "alternate", hreflang: "nb-NO", href: `${origin}/no` },
					{ rel: "alternate", hreflang: "en-IE", href: `${origin}/ie` },
					{ rel: "alternate", hreflang: "fi-FI", href: `${origin}/fi` },
					{ rel: "alternate", hreflang: "lt-LT", href: `${origin}/lt` },
					{ rel: "alternate", hreflang: "sl-SI", href: `${origin}/si` },
					{ rel: "alternate", hreflang: "el-CY", href: `${origin}/cy` },
					{ rel: "alternate", hreflang: "lv-LV", href: `${origin}/lv` },
					{ rel: "alternate", hreflang: "sv-SE", href: `${origin}/se` },
					{ rel: "alternate", hreflang: "en-MT", href: `${origin}/mt` },
					{ rel: "alternate", hreflang: "hr-HR", href: `${origin}/hr` },
					{ rel: "alternate", hreflang: "nl-NL", href: `${origin}/nl` },
					{ rel: "alternate", hreflang: "nl-BE", href: `${origin}/be` },
					{ rel: "alternate", hreflang: "fr-BE", href: `${origin}/be-fr` },
					{ rel: "alternate", hreflang: "da-DK", href: `${origin}/dk` },
					{ rel: "alternate", hreflang: "sk-SK", href: `${origin}/sk` },
					{ rel: "alternate", hreflang: "is-IS", href: `${origin}/is` },
					{ rel: "alternate", hreflang: "x-default", href: origin },
				]),
			);
		} else if (expected.everyMarket) {
			// The same page under every open market's segment (Switzerland's three), its own URL
			// included, and no x-default: the page has no international version.
			expect(alternates).toHaveLength(28);
			expect(alternates).toContainEqual({
				rel: "alternate",
				hreflang: expected.lang ?? "fr-FR",
				href: `${origin}${expected.path}`,
			});
			for (const prefix of [
				"/fr/",
				"/at/",
				"/de/",
				"/ch/",
				"/ch-fr/",
				"/ch-it/",
				"/gb/",
				"/ie/",
				"/mt/",
				"/nl/",
				"/be/",
				"/be-fr/",
				"/dk/",
				"/sk/",
				"/is/",
			]) {
				expect(alternates.some((link) => link.href?.startsWith(`${origin}${prefix}`))).toBe(true);
			}
			expect(alternates.map((link) => link.hreflang)).not.toContain("x-default");
		} else if (expected.swiss && expected.robots === "index, follow") {
			// The same Swiss page in its three languages, and nothing towards another market.
			expect(alternates).toHaveLength(3);
			expect(alternates).toEqual(
				expect.arrayContaining(
					(["de-CH", "fr-CH", "it-CH"] as const).map((hreflang) => ({
						rel: "alternate",
						hreflang,
						href: `${origin}${expected.swiss?.[hreflang] ?? ""}`,
					})),
				),
			);
		} else if (expected.belgian && expected.robots === "index, follow") {
			// The same Belgian page in Dutch and in French, and nothing towards another market.
			expect(alternates).toHaveLength(2);
			expect(alternates).toEqual(
				expect.arrayContaining(
					(["nl-BE", "fr-BE"] as const).map((hreflang) => ({
						rel: "alternate",
						hreflang,
						href: `${origin}${expected.belgian?.[hreflang] ?? ""}`,
					})),
				),
			);
		} else {
			expect(alternates).toEqual([]);
		}
		expect(response.headers().link ?? "").not.toContain("hreflang");
		// An interface translation (`/fr-en`…) is noindex by its locale, in a header too; a market
		// language's page (Switzerland's stand-in districts) only by its data, in the page.
		if (
			expected.robots === "noindex, follow" &&
			["en", "de", "es", "it"].includes(expected.lang ?? "fr")
		) {
			expect(response.headers()["x-robots-tag"]).toContain("noindex");
		} else if (expected.robots === "index, follow") {
			expect(response.headers()["x-robots-tag"]).toBeUndefined();
		}

		// Open Graph and Twitter cards.
		expect(page.meta("og:locale")).toEqual([OG_LOCALES[expected.lang ?? "fr"]]);
		expect(page.meta("og:site_name")).toEqual(["Apercura"]);
		// A practitioner page shows its own card (`/og/praticien/{slug}.png`, `gb.{slug}` for a UK
		// practice, `cz.{slug}` for a Czech facility, `es.{slug}` for a Spanish centre, `it.{slug}`
		// for an Italian place, `de.{slug}` for a German facility, `lv.{slug}` for a Latvian
		// place, `ch-fr.{slug}` for a Swiss facility in French), an establishment page its own
		// (`/og/etablissement/{slug}.png`), others a generic image.
		const images = page.meta("og:image");
		expect(images[0]).toMatch(
			new RegExp(
				`^${origin}/og/(?:(?:praticien|etablissement)/(?:(?:gb|cz|es|it|de|ch|pl|fi|lt|lv|mt|nl|be|dk|is|sk|[a-z]{2}-[a-z]{2})\\.)?[a-z0-9-]+|(?:[a-z]{2}(?:-[a-z]{2})?\\.)?[a-z-]+)\\.png$`,
			),
		);
		// The generic image, last, is printed in the page's language (e2e/og-images.spec.ts).
		const lang = (expected.lang ?? "fr") as Locale;
		const generic = ogImagesOf(lang).map((image) => `${origin}/og/${ogImageFile(image, lang)}`);
		expect(generic).toContain(images.at(-1));
		expect(page.meta("twitter:image")).toEqual([images[0]]);
		expect(page.meta("twitter:card")).toEqual(["summary_large_image"]);

		// One JSON-LD graph (client navigation may keep another route in a hidden
		// Activity; crawlers read this server HTML, which holds only this page).
		expect(page.jsonLd).toHaveLength(1);
		const data = JSON.parse(page.jsonLd[0] ?? "") as {
			"@context": string;
			"@graph": Node[];
		};
		expect(data["@context"]).toBe("https://schema.org");
		const nodes = data["@graph"];
		const types = nodes.map((node) => node["@type"]);
		for (const type of expected.types) expect(types).toContain(type);
		const ids = nodes.map((node) => node["@id"]).filter(Boolean);
		expect(new Set(ids).size).toBe(ids.length);
		for (const id of ids) expect(id?.startsWith(origin)).toBe(true);
		// Internal references resolve within the graph (the site entities included: only the homes
		// say they are part of the website, and a guide prints its publisher whole), or name another
		// page's entity (an establishment's own page).
		for (const id of references(nodes)) {
			const known = ids.includes(id) || /#establishment$/.test(id);
			expect(known, `unresolved reference ${id}`).toBe(true);
		}
		const keys = keysOf(data);
		for (const forbidden of FORBIDDEN_KEYS) expect(keys).not.toContain(forbidden);

		// Google's LocalBusiness requirements (name, address) on every local business of
		// the graph, and BreadcrumbList items with a position, a name and an absolute URL.
		for (const node of nodes.filter((item) => LOCAL_BUSINESSES.has(item["@type"] ?? ""))) {
			expect(node.name, node["@id"]).toBeTruthy();
			const address = node.address as Record<string, string> | undefined;
			expect(address?.addressCountry, node["@id"]).toBe(
				expected.path.startsWith("/at")
					? "AT"
					: expected.path.startsWith("/gb")
						? "GB"
						: expected.path.startsWith("/cz")
							? "CZ"
							: expected.path.startsWith("/es")
								? "ES"
								: expected.path.startsWith("/it")
									? "IT"
									: expected.path.startsWith("/de")
										? "DE"
										: expected.path.startsWith("/ch")
											? "CH"
											: expected.path.startsWith("/ee")
												? "EE"
												: expected.path.startsWith("/pl")
													? "PL"
													: expected.path.startsWith("/no")
														? "NO"
														: expected.path.startsWith("/fi")
															? "FI"
															: expected.path.startsWith("/lt")
																? "LT"
																: expected.path.startsWith("/si")
																	? "SI"
																	: expected.path.startsWith("/cy")
																		? "CY"
																		: expected.path.startsWith("/lv")
																			? "LV"
																			: expected.path.startsWith("/se")
																				? "SE"
																				: expected.path.startsWith("/mt")
																					? "MT"
																					: expected.path.startsWith("/hr")
																						? "HR"
																						: expected.path.startsWith("/nl")
																							? "NL"
																							: expected.path.startsWith("/be")
																								? "BE"
																								: expected.path.startsWith("/dk")
																									? "DK"
																									: expected.path.startsWith("/sk")
																										? "SK"
																										: expected.path.startsWith("/is")
																											? "IS"
																											: "FR",
			);
			expect(address?.addressLocality ?? address?.postalCode, node["@id"]).toBeTruthy();
		}
		for (const crumbs of nodes.filter((item) => item["@type"] === "BreadcrumbList")) {
			const items = crumbs.itemListElement as { position: number; name: string; item: string }[];
			const lang = expected.lang ?? "fr";
			const home =
				lang === "fr"
					? `${origin}/fr`
					: lang === "de-AT"
						? `${origin}/at`
						: lang === "en-GB"
							? `${origin}/gb`
							: lang === "cs-CZ"
								? `${origin}/cz`
								: lang === "es-ES"
									? `${origin}/es`
									: lang === "it-IT"
										? `${origin}/it`
										: lang === "de-DE"
											? `${origin}/de`
											: lang === "de-CH"
												? `${origin}/ch`
												: lang === "fr-CH"
													? `${origin}/ch-fr`
													: lang === "it-CH"
														? `${origin}/ch-it`
														: lang === "et-EE"
															? `${origin}/ee`
															: lang === "pl-PL"
																? `${origin}/pl`
																: lang === "nb-NO"
																	? `${origin}/no`
																	: lang === "en-IE"
																		? `${origin}/ie`
																		: lang === "fi-FI"
																			? `${origin}/fi`
																			: lang === "lt-LT"
																				? `${origin}/lt`
																				: lang === "sl-SI"
																					? `${origin}/si`
																					: lang === "el-CY"
																						? `${origin}/cy`
																						: lang === "lv-LV"
																							? `${origin}/lv`
																							: lang === "sv-SE"
																								? `${origin}/se`
																								: lang === "en-MT"
																									? `${origin}/mt`
																									: lang === "hr-HR"
																										? `${origin}/hr`
																										: lang === "nl-NL"
																											? `${origin}/nl`
																											: lang === "nl-BE"
																												? `${origin}/be`
																												: lang === "fr-BE"
																													? `${origin}/be-fr`
																													: lang === "da-DK"
																														? `${origin}/dk`
																														: lang === "sk-SK"
																															? `${origin}/sk`
																															: lang === "is-IS"
																																? `${origin}/is`
																																: `${origin}/fr-${lang}`;
			expect(items[0]?.item).toBe(home);
			items.forEach((item, index) => {
				expect(item.position).toBe(index + 1);
				expect(item.name).toBeTruthy();
				expect(item.item.startsWith(origin)).toBe(true);
			});
		}
	});
}

test("the practitioner graph: RPPS, specialty enum, places and geo with six decimals", async ({
	request,
}) => {
	const html = await (await request.get("/fr/praticien/camille-exemple-19999990013")).text();
	const nodes = JSON.parse(parse(html).jsonLd[0] ?? "")["@graph"] as Node[];
	const person = nodes.find((node) => node["@type"] === "IndividualPhysician") as Node;
	expect(person.identifier).toEqual({
		"@type": "PropertyValue",
		propertyID: "RPPS",
		value: "19999990013",
	});
	expect(person.medicalSpecialty).toBe("https://schema.org/PrimaryCare");
	expect(person).not.toHaveProperty("potentialAction");
	expect(person).not.toHaveProperty("givenName");
	const office = nodes.find((node) => node["@type"] === "PhysiciansOffice") as Node;
	const geo = office.geo as { latitude: string; longitude: string } | undefined;
	if (geo) {
		expect(geo.latitude).toMatch(/^-?\d+\.\d{5,}$/);
		expect(geo.longitude).toMatch(/^-?\d+\.\d{5,}$/);
	}
	if (person.telephone) expect(person.telephone).toMatch(/^\+[1-9]\d{6,14}$/);
});

test("only a bookable page carries a ReserveAction and promises booking", async ({ request }) => {
	const html = await (await request.get(`/fr/praticien/${BOOKABLE}`)).text();
	const page = parse(html);
	const person = (JSON.parse(page.jsonLd[0] ?? "")["@graph"] as Node[]).find(
		(node) => node["@type"] === "IndividualPhysician",
	) as Node;
	expect(person.potentialAction).toMatchObject({
		"@type": "ReserveAction",
		target: { urlTemplate: expect.stringMatching(/\?rdv=1$/) },
	});
	expect(page.meta("description")[0]).toMatch(/rendez-vous en ligne/);

	const closed = parse(
		await (await request.get("/fr/praticien/camille-exemple-19999990013")).text(),
	);
	expect(closed.meta("description")[0]).not.toMatch(/rendez-vous/);
});

test("an owner-completed page links the owner's website and languages", async ({ request }) => {
	// The import refresh is revalidated in the background: the next render carries it.
	await expect
		.poll(
			async () => {
				const html = await (await request.get(`/fr/praticien/${OWNER.slug}`)).text();
				const nodes = JSON.parse(parse(html).jsonLd[0] ?? "")["@graph"] as Node[];
				const dentist = nodes.find((node) => node["@type"] === "Dentist");
				return { sameAs: dentist?.sameAs, knowsLanguage: dentist?.knowsLanguage };
			},
			{ timeout: 15_000 },
		)
		.toEqual({ sameAs: "https://cabinet-fictif.example", knowsLanguage: ["fr", "en"] });
});

test("both homes print the same WebSite and Organization, with a logo that answers", async ({
	request,
	baseURL,
}) => {
	const origin = new URL(baseURL ?? "").origin;
	const siteEntities = async (path: string) => {
		const html = await (await request.get(path)).text();
		const nodes = JSON.parse(parse(html).jsonLd[0] ?? "")["@graph"] as Node[];
		return nodes.filter((node) => node["@type"] === "WebSite" || node["@type"] === "Organization");
	};
	const international = await siteEntities("/");
	// One @id names one entity: nothing in it depends on the page's language.
	for (const path of ["/fr", "/fr-en", "/fr-de"]) {
		expect(await siteEntities(path), path).toEqual(international);
	}
	const website = international.find((node) => node["@type"] === "WebSite") as Node;
	expect(website).toMatchObject({
		"@id": `${origin}/#website`,
		url: `${origin}/`,
		name: "Apercura",
		publisher: { "@id": `${origin}/#organization` },
	});
	// Google retired the sitelinks search box; the search pages are disallowed in robots.txt.
	expect(website).not.toHaveProperty("potentialAction");
	const organization = international.find((node) => node["@type"] === "Organization") as Node;
	const logo = organization.logo as { url: string; width: string; height: string };
	expect(logo).toMatchObject({ width: "512", height: "512" });
	const image = await request.get(logo.url);
	expect(image.status()).toBe(200);
	expect(image.headers()["content-type"]).toBe("image/png");
});

test("a department listing never links the Paris city, whose URL redirects back to it", async ({
	request,
}) => {
	// The Paris city (Insee 75056) is the department page: a listing of practitioners whose
	// address names only "Paris" must not appear among the department's communes. Synthetic
	// rows on a listing no other spec reads; a count bump shows the page was rendered again.
	const sql = testDb();
	const department = "/fr/dermatologue/75-paris";
	const [city] = await sql<{ id: number }[]>`
		SELECT id FROM directory.places WHERE code = '75056' AND kind = 'commune'
	`;
	const [paris] = await sql<{ id: number }[]>`
		SELECT id FROM directory.places WHERE code = '75' AND kind = 'department'
	`;
	const [arrondissement] = await sql<{ id: number; count: number }[]>`
		SELECT lp.id, lp.practitioner_count AS count FROM directory.landing_pages lp
		JOIN directory.places p ON p.id = lp.place_id AND p.kind = 'arrondissement'
		WHERE lp.listing_slug = 'dermatologue' AND p.department_code = '75'
		ORDER BY lp.id LIMIT 1
	`;
	if (!city || !paris || !arrondissement) throw new Error("Import the synthetic fixtures first");
	const cityKey = `dermatologue:${city.id}`;
	try {
		await sql`
			INSERT INTO directory.landing_pages
				(key, listing_slug, place_id, practitioner_count, payload, indexable, content_hash)
			VALUES (${cityKey}, 'dermatologue', ${city.id}, 3, '{}', true, 'e2e')
		`;
		await sql`
			UPDATE directory.landing_pages SET practitioner_count = 7 WHERE id = ${arrondissement.id}
		`;
		await revalidate(request, [`listing:dermatologue:${paris.id}`]);
		await expect
			.poll(async () => (await (await request.get(department)).text()).includes("7 praticiens"), {
				timeout: 15_000,
			})
			.toBe(true);
		const html = await (await request.get(department)).text();
		expect(html).toContain('href="/fr/dermatologue/75-paris/paris-');
		expect(html).not.toContain('href="/fr/dermatologue/75-paris/paris"');
	} finally {
		await sql`DELETE FROM directory.landing_pages WHERE key = ${cityKey}`;
		await sql`
			UPDATE directory.landing_pages SET practitioner_count = ${arrondissement.count}
			WHERE id = ${arrondissement.id}
		`;
		await revalidate(request, [`listing:dermatologue:${paris.id}`]);
		await sql.end();
	}
});

test("icons, manifest and the favicon answer outside the locale routing", async ({ request }) => {
	const manifest = await (await request.get("/manifest.webmanifest")).json();
	const icons = manifest.icons as { src: string; sizes: string; purpose: string }[];
	expect(icons.map(({ sizes, purpose }) => `${sizes} ${purpose}`)).toEqual([
		"192x192 any",
		"512x512 any",
		"192x192 maskable",
		"512x512 maskable",
	]);
	const pngs = ["/icon/48", "/apple-icon", "/brand/apercura-logo.png", ...icons.map((i) => i.src)];
	for (const path of pngs) {
		const response = await request.get(path);
		expect(response.status(), path).toBe(200);
		expect(response.headers()["content-type"], path).toBe("image/png");
	}
	// The scheme-aware SVG favicon, linked from every page next to the raster sizes.
	const html = await (await request.get("/fr")).text();
	const svgIcon = html.match(
		/<link rel="icon" href="(\/icon\.svg[^"]*)"[^>]*type="image\/svg\+xml"/,
	);
	expect(svgIcon, "an SVG icon link").not.toBeNull();
	const svg = await request.get(svgIcon?.[1] ?? "");
	expect(svg.status()).toBe(200);
	expect(svg.headers()["content-type"]).toContain("image/svg+xml");
	expect(await svg.text()).toContain("prefers-color-scheme:dark");
	const favicon = await request.get("/favicon.ico", { maxRedirects: 0 });
	expect(favicon.status()).toBe(308);
	expect(favicon.headers().location).toBe("/icon/48");
});

test.describe("status codes and redirects", () => {
	/** The single target of a redirect (Next.js 16.4 may repeat an identical Location header). */
	const locationOf = (response: { headers(): Record<string, string> }) => {
		const targets = new Set(
			(response.headers().location ?? "").split(/,\s*/).map((location) => {
				const url = new URL(location, "http://x");
				return `${url.pathname}${url.search}`;
			}),
		);
		expect(targets.size).toBe(1);
		return [...targets][0];
	};

	for (const [from, to] of [
		["/fr/Medecin-Generaliste/75-Paris", "/fr/medecin-generaliste/75-paris"],
		["/FR/annuaire", "/fr/annuaire"],
		["/fr/praticien/Camille-Exemple-19999990013", "/fr/praticien/camille-exemple-19999990013"],
		["/fr/medecin-generaliste/", "/fr/medecin-generaliste"],
		["/fr-en/annuaire", "/fr-en/directory"],
		["/fr/medecin-generaliste/75-paris/paris", "/fr/medecin-generaliste/75-paris"],
		["/fr/annuaire/75-paris/paris", "/fr/annuaire/75-paris"],
		[
			"/fr/etablissement/autre-nom-2a9999001",
			"/fr/etablissement/centre-hospitalier-fictif-2a9999001",
		],
	] as const) {
		test(`${from} answers 308 to ${to}`, async ({ request }) => {
			const response = await request.get(from, { maxRedirects: 0 });
			expect(response.status()).toBe(308);
			expect(locationOf(response)).toBe(to);
		});
	}

	// The former scheme on the canonical host itself: French pages had no prefix, other
	// locales their code. Every former locale prefix but /en is now a market's own segment (/es
	// Spain's since #148, /it Italy's since #150, /de Germany's since #152), and answers there.
	for (const [from, to, status] of [
		["/medecin-generaliste/75-paris", "/fr/medecin-generaliste/75-paris", 301],
		["/Medecin-Generaliste/75-Paris?page=2", "/fr/medecin-generaliste/75-paris?page=2", 301],
		["/praticien/camille-exemple-19999990013", "/fr/praticien/camille-exemple-19999990013", 301],
		["/mentions-legales", "/fr/mentions-legales", 301],
		["/pro/connexion", "/fr/pro/connexion", 301],
		["/en", "/fr-en", 307],
		["/en/legal-notice", "/fr-en/legal-notice", 307],
		["/sitemaps/pages-0.xml", "/sitemaps/fr/pages-0.xml", 301],
		// `/ch-de` names Switzerland's German pages, which live at `/ch`: for good.
		["/ch-de", "/ch", 301],
		["/ch-de/impressum", "/ch/impressum", 301],
	] as const) {
		test(`${from} (former scheme) answers ${status} to ${to}`, async ({ request }) => {
			const response = await request.get(from, { maxRedirects: 0 });
			expect(response.status()).toBe(status);
			expect(locationOf(response)).toBe(to);
		});
	}

	test("the root is the international home, never a redirect on the visitor's language", async ({
		request,
	}) => {
		for (const language of ["fr-FR,fr;q=0.9", "de-DE", "en-GB", ""]) {
			const response = await request.get("/", {
				maxRedirects: 0,
				headers: language ? { "accept-language": language } : {},
			});
			expect(response.status(), language).toBe(200);
			expect(response.headers()["set-cookie"], language).toBeUndefined();
		}
	});

	test("unknown pages answer a real 404 with noindex, never a soft 404", async ({ request }) => {
		for (const path of [
			"/fr/inconnu",
			"/fr/m%C3%A9decin-generaliste",
			"/fr/praticien/camille-exemple-19999990014",
			"/fr/etablissement/inconnu-759999999",
		]) {
			const response = await request.get(path, { maxRedirects: 0 });
			expect(response.status(), path).toBe(404);
			expect(parse(await response.text()).meta("robots")).toContain("noindex");
		}
	});

	test("search, the practitioner space and its forms are noindex in headers too", async ({
		request,
	}) => {
		for (const path of [
			"/fr/recherche?quoi=Exemple",
			"/gb/search?quoi=Example",
			"/fr/pro/connexion",
			"/fr/praticien/camille-exemple-19999990013/signaler",
			"/fr-en/practitioner/camille-exemple-19999990013/report",
		]) {
			const response = await request.get(path, { maxRedirects: 0 });
			expect(response.headers()["x-robots-tag"], path).toContain("noindex");
		}
		expect((await request.get("/fr/pro")).headers()["x-robots-tag"]).toBeUndefined();
		expect((await request.get("/")).headers()["x-robots-tag"]).toBeUndefined();
	});
});
