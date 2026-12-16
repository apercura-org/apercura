import { defineRouting } from "next-intl/routing";
import { DEFAULT_LOCALE, LOCALE_PREFIXES, LOCALES } from "./locales";

type Pathnames = Record<
	string,
	| string
	| Record<
			Exclude<
				(typeof LOCALES)[number],
				| "de-AT"
				| "en-GB"
				| "cs-CZ"
				| "es-ES"
				| "it-IT"
				| "de-DE"
				| "de-CH"
				| "fr-CH"
				| "it-CH"
				| "sl-SI"
				| "et-EE"
				| "pl-PL"
				| "nb-NO"
				| "en-IE"
				| "fi-FI"
				| "lt-LT"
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
				| "is-IS"
			>,
			string
	  >
>;

/**
 * The Czech form of each English path segment (`/practitioner/[slug]/report` ->
 * `/zarizeni/[slug]/nahlasit`). The first segments are the Czech reserved segments of
 * `@apercura/core/taxonomy` (`CZ_RESERVED_SEGMENTS`, tested), which never name a listing.
 */
export const CZECH_SEGMENTS: Readonly<Record<string, string>> = {
	search: "hledat",
	practitioner: "zarizeni",
	report: "nahlasit",
	removal: "odstraneni",
	"this-is-me": "to-jsem-ja",
	establishment: "organizace",
	directory: "adresar",
	about: "o-projektu",
	accessibility: "pristupnost",
	privacy: "ochrana-osobnich-udaju",
	"legal-notice": "pravni-informace",
	terms: "podminky-uziti",
	"on-your-website": "na-vas-web",
};

/** An English path with its segments in Czech; parameters and unknown segments stay. */
function czechPath(path: string): string {
	return path.replace(/[^/]+/g, (segment) => CZECH_SEGMENTS[segment] ?? segment);
}

/**
 * The Estonian form of each English path segment (`/practitioner/[slug]/report` ->
 * `/asutus/[slug]/teata`): a page is a healthcare provider or a pharmacy, an institution
 * ("asutus"), never a person, so an establishment's page is an organisation's. The first
 * segments are the Estonian reserved segments of `@apercura/core/taxonomy`
 * (`EE_RESERVED_SEGMENTS`, tested), which never name a listing.
 */
export const ESTONIAN_SEGMENTS: Readonly<Record<string, string>> = {
	search: "otsing",
	practitioner: "asutus",
	report: "teata",
	removal: "eemaldamine",
	"this-is-me": "see-olen-mina",
	establishment: "organisatsioon",
	directory: "kataloog",
	about: "projektist",
	data: "andmed",
	accessibility: "ligipaasetavus",
	privacy: "privaatsus",
	"legal-notice": "oigusteave",
	terms: "kasutustingimused",
	"on-your-website": "teie-veebilehele",
};

/** An English path with its segments in Estonian; parameters and unknown segments stay. */
function estonianPath(path: string): string {
	return path.replace(/[^/]+/g, (segment) => ESTONIAN_SEGMENTS[segment] ?? segment);
}

/**
 * The Polish form of each English path segment (`/practitioner/[slug]/report` ->
 * `/placowka/[slug]/zgloszenie`): Poland lists establishments, never people, so a page is a
 * "placówka". The first segments are the Polish reserved segments of `@apercura/core/taxonomy`
 * (`PL_RESERVED_SEGMENTS`, tested), which never name a listing.
 */
export const POLISH_SEGMENTS: Readonly<Record<string, string>> = {
	search: "szukaj",
	practitioner: "placowka",
	report: "zgloszenie",
	removal: "usuniecie",
	"this-is-me": "to-ja",
	establishment: "organizacja",
	directory: "katalog",
	about: "o-projekcie",
	data: "dane",
	accessibility: "dostepnosc",
	privacy: "prywatnosc",
	"legal-notice": "nota-prawna",
	terms: "regulamin",
	"on-your-website": "na-twoja-strone",
};

/** An English path with its segments in Polish; parameters and unknown segments stay. */
function polishPath(path: string): string {
	return path.replace(/[^/]+/g, (segment) => POLISH_SEGMENTS[segment] ?? segment);
}

/**
 * The Norwegian form of each English path segment (`/practitioner/[slug]/report` ->
 * `/virksomhet/[slug]/meld-feil`): a page is an establishment of the Central Coordinating
 * Register for Legal Entities ("virksomhet"), never a person, so an establishment's page is an
 * organisation's. The first segments are the Norwegian reserved segments of
 * `@apercura/core/taxonomy` (`NO_RESERVED_SEGMENTS`, tested), which never name a listing.
 */
export const NORWEGIAN_SEGMENTS: Readonly<Record<string, string>> = {
	search: "sok",
	practitioner: "virksomhet",
	report: "meld-feil",
	removal: "fjerning",
	"this-is-me": "dette-er-meg",
	establishment: "organisasjon",
	directory: "katalog",
	about: "om",
	data: "data",
	accessibility: "tilgjengelighet",
	privacy: "personvern",
	"legal-notice": "juridisk",
	terms: "vilkar",
	"on-your-website": "pa-din-nettside",
};

/** An English path with its segments in Norwegian; parameters and unknown segments stay. */
function norwegianPath(path: string): string {
	return path.replace(/[^/]+/g, (segment) => NORWEGIAN_SEGMENTS[segment] ?? segment);
}

/**
 * The Finnish form of each English path segment (`/practitioner/[slug]/report` ->
 * `/toimipiste/[slug]/ilmoita`): a page is a service location ("toimipiste"), never a person, so
 * an establishment's page is an organisation's. The first segments are the Finnish reserved
 * segments of `@apercura/core/taxonomy` (`FI_RESERVED_SEGMENTS`, tested), which never name a
 * listing.
 */
export const FINNISH_SEGMENTS: Readonly<Record<string, string>> = {
	search: "haku",
	practitioner: "toimipiste",
	report: "ilmoita",
	removal: "poisto",
	"this-is-me": "tama-on-meidan",
	establishment: "organisaatio",
	directory: "hakemisto",
	about: "tietoa",
	data: "aineisto",
	accessibility: "saavutettavuus",
	privacy: "tietosuoja",
	"legal-notice": "oikeudelliset-tiedot",
	terms: "kayttoehdot",
	"on-your-website": "omalle-sivustolle",
};

/** An English path with its segments in Finnish; parameters and unknown segments stay. */
function finnishPath(path: string): string {
	return path.replace(/[^/]+/g, (segment) => FINNISH_SEGMENTS[segment] ?? segment);
}

/**
 * The Lithuanian form of each English path segment (`/practitioner/[slug]/report` ->
 * `/istaiga/[slug]/pranesti`): Lithuania lists institutions, never people, so a page lives under
 * `/istaiga`. The first segments are the Lithuanian reserved segments of `@apercura/core/taxonomy`
 * (`LT_RESERVED_SEGMENTS`, tested), which never name a listing.
 */
export const LITHUANIAN_SEGMENTS: Readonly<Record<string, string>> = {
	search: "paieska",
	practitioner: "istaiga",
	report: "pranesti",
	removal: "pasalinimas",
	"this-is-me": "tai-as",
	establishment: "organizacija",
	directory: "katalogas",
	about: "apie",
	data: "duomenys",
	accessibility: "prieinamumas",
	privacy: "privatumas",
	"legal-notice": "teisine-informacija",
	terms: "naudojimo-salygos",
	"on-your-website": "jusu-svetainei",
};

/** An English path with its segments in Lithuanian; parameters and unknown segments stay. */
function lithuanianPath(path: string): string {
	return path.replace(/[^/]+/g, (segment) => LITHUANIAN_SEGMENTS[segment] ?? segment);
}

/**
 * The Slovenian form of each English path segment (`/practitioner/[slug]/report` ->
 * `/zdravnik/[slug]/prijava`): a doctor's page under `/zdravnik` (every page of the insurer's
 * lists is a doctor's or a dentist's). The first segments are the Slovenian reserved segments of
 * `@apercura/core/taxonomy` (`SI_RESERVED_SEGMENTS`, tested), which never name a listing.
 */
export const SLOVENIAN_SEGMENTS: Readonly<Record<string, string>> = {
	search: "iskanje",
	practitioner: "zdravnik",
	report: "prijava",
	removal: "odstranitev",
	"this-is-me": "to-sem-jaz",
	establishment: "organizacija",
	directory: "imenik",
	about: "o-projektu",
	data: "podatki",
	accessibility: "dostopnost",
	privacy: "varstvo-osebnih-podatkov",
	"legal-notice": "pravno-obvestilo",
	terms: "pogoji-uporabe",
	"on-your-website": "na-vaso-spletno-stran",
};

/**
 * The Croatian form of each English path segment (`/practitioner/[slug]/report` ->
 * `/lijecnik/[slug]/prijava`): a doctor's or a dentist's page under `/lijecnik`. An institution of
 * HZZO's other lists (a polyclinic, home nursing, a laboratory) is served by the same route but
 * published under `/ustanova`, the establishment route's Croatian form
 * (~/lib/institution-path). The first segments are the Croatian reserved
 * segments of `@apercura/core/taxonomy` (`HR_RESERVED_SEGMENTS`, tested), which never name a
 * listing.
 */
export const CROATIAN_SEGMENTS: Readonly<Record<string, string>> = {
	search: "trazilica",
	practitioner: "lijecnik",
	report: "prijava",
	removal: "uklanjanje",
	"this-is-me": "to-sam-ja",
	establishment: "ustanova",
	directory: "imenik",
	about: "o-projektu",
	data: "podaci",
	accessibility: "pristupacnost",
	privacy: "zastita-osobnih-podataka",
	"legal-notice": "impresum",
	terms: "uvjeti-koristenja",
	"on-your-website": "na-vasu-stranicu",
};

/**
 * The Slovak form of each English path segment (`/practitioner/[slug]/report` ->
 * `/zariadenie/[slug]/nahlasit`): Slovakia lists facilities, never people, so a page is a
 * facility's (`zariadenie`). The first segments are the Slovak reserved segments of
 * `@apercura/core/taxonomy` (`SK_RESERVED_SEGMENTS`, tested), which never name a listing.
 */
export const SLOVAK_SEGMENTS: Readonly<Record<string, string>> = {
	search: "vyhladavanie",
	practitioner: "zariadenie",
	report: "nahlasit",
	removal: "odstranenie",
	"this-is-me": "to-som-ja",
	establishment: "organizacia",
	directory: "adresar",
	about: "o-projekte",
	data: "udaje",
	accessibility: "pristupnost",
	privacy: "ochrana-osobnych-udajov",
	"legal-notice": "pravne-informacie",
	terms: "podmienky-pouzivania",
	"on-your-website": "na-vas-web",
};

/** An English path with its segments in Slovak; parameters and unknown segments stay. */
function slovakPath(path: string): string {
	return path.replace(/[^/]+/g, (segment) => SLOVAK_SEGMENTS[segment] ?? segment);
}

/** An English path with its segments in Croatian; parameters and unknown segments stay. */
function croatianPath(path: string): string {
	return path.replace(/[^/]+/g, (segment) => CROATIAN_SEGMENTS[segment] ?? segment);
}

/** An English path with its segments in Slovenian; parameters and unknown segments stay. */
function slovenianPath(path: string): string {
	return path.replace(/[^/]+/g, (segment) => SLOVENIAN_SEGMENTS[segment] ?? segment);
}

/**
 * The Cypriot form of each English path segment, Greek in Latin letters as ELOT 743 writes it
 * (`/practitioner/[slug]/report` -> `/monada/[slug]/anafora`): a page is a facility of the
 * Ministry of Health's lists ("μονάδα υγείας"), never a person, so an establishment's page is a
 * body's ("φορέας"). The first segments are the Cypriot reserved segments of
 * `@apercura/core/taxonomy` (`CY_RESERVED_SEGMENTS`, tested), which never name a listing.
 */
export const CYPRIOT_SEGMENTS: Readonly<Record<string, string>> = {
	search: "anazitisi",
	practitioner: "monada",
	report: "anafora",
	removal: "afairesi",
	"this-is-me": "einai-i-selida-mou",
	establishment: "foreas",
	directory: "katalogos",
	about: "schetika",
	data: "dedomena",
	accessibility: "prosvasimotita",
	privacy: "aporrito",
	"legal-notice": "nomiki-dilosi",
	terms: "oroi-chrisis",
	// The pharmacies on duty, as the Pharmaceutical Services' rota names them ("διημερεύοντα
	// φαρμακεία", not Greece's "εφημερεύοντα").
	"on-duty-pharmacies": "diimerevonta-farmakeia",
	"on-your-website": "ston-istotopo-sas",
};

/** An English path with its segments in Greek; parameters and unknown segments stay. */
function cypriotPath(path: string): string {
	return path.replace(/[^/]+/g, (segment) => CYPRIOT_SEGMENTS[segment] ?? segment);
}

/**
 * The Latvian form of each English path segment (`/practitioner/[slug]/report` ->
 * `/iestade/[slug]/zinot`): Latvia lists places, so a page is an institution's (`iestāde`). The
 * first segments are the Latvian reserved segments of `@apercura/core/taxonomy`
 * (`LV_RESERVED_SEGMENTS`, tested), which never name a listing.
 */
export const LATVIAN_SEGMENTS: Readonly<Record<string, string>> = {
	search: "meklet",
	practitioner: "iestade",
	report: "zinot",
	removal: "dzesana",
	"this-is-me": "tas-esmu-es",
	establishment: "organizacija",
	directory: "katalogs",
	about: "par-projektu",
	data: "dati",
	accessibility: "pieklustamiba",
	privacy: "privatums",
	"legal-notice": "juridiska-informacija",
	terms: "lietosanas-noteikumi",
	"on-your-website": "jusu-vietnei",
};

/** An English path with its segments in Latvian; parameters and unknown segments stay. */
function latvianPath(path: string): string {
	return path.replace(/[^/]+/g, (segment) => LATVIAN_SEGMENTS[segment] ?? segment);
}

/**
 * The Swedish form of each English path segment (`/practitioner/[slug]/report` ->
 * `/verksamhet/[slug]/rapportera-fel`): a page is a pharmacy or a health centre ("verksamhet"),
 * never a person, so an establishment's page is an organisation's. The first segments are the
 * Swedish reserved segments of `@apercura/core/taxonomy` (`SE_RESERVED_SEGMENTS`, tested), which
 * never name a listing.
 */
export const SWEDISH_SEGMENTS: Readonly<Record<string, string>> = {
	search: "sok",
	practitioner: "verksamhet",
	report: "rapportera-fel",
	removal: "borttagning",
	"this-is-me": "det-har-ar-jag",
	establishment: "organisation",
	directory: "katalog",
	about: "om",
	data: "data",
	accessibility: "tillganglighet",
	privacy: "integritet",
	"legal-notice": "juridisk-information",
	terms: "villkor",
	"on-your-website": "pa-er-webbplats",
};

/** An English path with its segments in Swedish; parameters and unknown segments stay. */
function swedishPath(path: string): string {
	return path.replace(/[^/]+/g, (segment) => SWEDISH_SEGMENTS[segment] ?? segment);
}

/**
 * The Dutch form of each English path segment (`/practitioner/[slug]/report` ->
 * `/zorglocatie/[slug]/fout-melden`): a page is a pharmacy or a hospital location ("zorglocatie"),
 * never a person, so an establishment's page is an organisation's. The first segments are the
 * Dutch reserved segments of `@apercura/core/taxonomy` (`NL_RESERVED_SEGMENTS`, tested), which
 * never name a listing. Belgium's Dutch pages take the same words (`BE_RESERVED_SEGMENTS`).
 */
export const DUTCH_SEGMENTS: Readonly<Record<string, string>> = {
	search: "zoeken",
	practitioner: "zorglocatie",
	report: "fout-melden",
	removal: "verwijderen",
	"this-is-me": "dit-ben-ik",
	establishment: "organisatie",
	directory: "overzicht",
	about: "over",
	data: "gegevens",
	accessibility: "toegankelijkheid",
	privacy: "privacy",
	"legal-notice": "juridische-informatie",
	terms: "voorwaarden",
	"on-your-website": "op-uw-website",
};

/** An English path with its segments in Dutch; parameters and unknown segments stay. */
function dutchPath(path: string): string {
	return path.replace(/[^/]+/g, (segment) => DUTCH_SEGMENTS[segment] ?? segment);
}

/**
 * The Danish form of each English path segment (`/practitioner/[slug]/report` ->
 * `/virksomhed/[slug]/meld-fejl`): a page is a pharmacy or one of its branches ("virksomhed"),
 * never a person, so an establishment's page is an organisation's. The Danish letters are
 * spelled out (`tilgaengelighed`, `vilkaar`, `soeg`), as Danish URLs write them. The first
 * segments are the Danish reserved segments of `@apercura/core/taxonomy`
 * (`DK_RESERVED_SEGMENTS`, tested), which never name a listing.
 */
export const DANISH_SEGMENTS: Readonly<Record<string, string>> = {
	search: "soeg",
	practitioner: "virksomhed",
	report: "meld-fejl",
	removal: "fjernelse",
	"this-is-me": "det-er-mig",
	establishment: "organisation",
	directory: "oversigt",
	about: "om",
	data: "data",
	accessibility: "tilgaengelighed",
	privacy: "privatliv",
	"legal-notice": "juridisk-information",
	terms: "vilkaar",
	"on-your-website": "paa-jeres-hjemmeside",
};

/** An English path with its segments in Danish; parameters and unknown segments stay. */
function danishPath(path: string): string {
	return path.replace(/[^/]+/g, (segment) => DANISH_SEGMENTS[segment] ?? segment);
}

/**
 * The Icelandic form of each English path segment (`/practitioner/[slug]/report` ->
 * `/starfsstod/[slug]/tilkynna-villu`): a page is a pharmacy, a pharmacy branch or a medical
 * centre ("starfsstöð", a place of business), never a person, and an establishment is its
 * operator ("rekstraraðili"). `þ` is written `th`, `ð` `d`, `æ` `ae` and the accents are dropped
 * (`personuvernd`, `adgengi`), as Icelandic URLs write them. The first segments are the Icelandic
 * reserved segments of `@apercura/core/taxonomy` (`IS_RESERVED_SEGMENTS`, tested), which never
 * name a listing.
 */
export const ICELANDIC_SEGMENTS: Readonly<Record<string, string>> = {
	search: "leit",
	practitioner: "starfsstod",
	report: "tilkynna-villu",
	removal: "fjarlaeging",
	"this-is-me": "thetta-er-eg",
	establishment: "rekstraradili",
	directory: "yfirlit",
	about: "um",
	data: "gogn",
	accessibility: "adgengi",
	privacy: "personuvernd",
	"legal-notice": "lagalegar-upplysingar",
	terms: "skilmalar",
	"on-your-website": "a-vefinn-thinn",
};

/** An English path with its segments in Icelandic; parameters and unknown segments stay. */
function icelandicPath(path: string): string {
	return path.replace(/[^/]+/g, (segment) => ICELANDIC_SEGMENTS[segment] ?? segment);
}

/**
 * The Spanish market's form of a Spanish path: a centre's page under `/centro` (Spain lists
 * centres, never people), so an establishment's page moves from `/centro` to `/organizacion`.
 * Every first segment is a Spanish reserved segment of `@apercura/core/taxonomy`
 * (`ES_RESERVED_SEGMENTS`, tested), which never names a listing.
 */
function spanishMarketPath(path: string): string {
	if (path.startsWith("/centro/")) return path.replace("/centro/", "/organizacion/");
	return path.replace("/profesional/", "/centro/");
}

/**
 * The Italian market's form of an Italian path: a place's page under `/struttura` (Italy lists
 * pharmacies and hospitals, never people), so an establishment's page moves from `/struttura` to
 * `/organizzazione`. Every first segment is an Italian reserved segment of
 * `@apercura/core/taxonomy` (`IT_RESERVED_SEGMENTS`, tested), which never names a listing.
 */
function italianMarketPath(path: string): string {
	if (path.startsWith("/struttura/")) return path.replace("/struttura/", "/organizzazione/");
	return path.replace("/professionista/", "/struttura/");
}

/**
 * The German market's form of a German path: a facility's page under `/einrichtung` (Germany
 * lists hospitals, clinics and pharmacies, never people), so an establishment's page moves from
 * `/einrichtung` to `/organisation`. Every first segment is a German reserved segment of
 * `@apercura/core/taxonomy` (`DE_RESERVED_SEGMENTS`, tested), which never names a listing.
 */
function germanMarketPath(path: string): string {
	if (path.startsWith("/einrichtung/")) return path.replace("/einrichtung/", "/organisation/");
	return path.replace("/behandler/", "/einrichtung/");
}

/**
 * The Swiss market's form of a German or French path: a facility's page under `/einrichtung`
 * (German) or `/etablissement` (French), since Switzerland lists facilities, never people, so an
 * establishment's page moves to `/organisation` in both. Italian takes Italy's form
 * (`italianMarketPath`). Every first segment is a Swiss reserved segment of
 * `@apercura/core/taxonomy` (`CH_RESERVED_SEGMENTS`, tested), which never names a listing.
 */
function swissMarketPath(path: string, person: string, facility: string): string {
	if (path.startsWith(`/${facility}/`)) return path.replace(`/${facility}/`, "/organisation/");
	return path.replace(`/${person}/`, `/${facility}/`);
}

/**
 * The paths of the markets opened after France, derived from a language's own, not listed, so
 * the table every client island ships stays the size of France's:
 * - Austria (`de-AT`): the German paths, with a doctor's page under `/arzt` (every practitioner
 *   of its sources is a doctor or a dentist);
 * - the United Kingdom (`en-GB`): the English paths, with a practice's page under `/practice`
 *   (the UK lists practices, never people);
 * - Czechia (`cs-CZ`): the English paths with their segments in Czech (`CZECH_SEGMENTS`), a
 *   facility's page under `/zarizeni`;
 * - Spain (`es-ES`): the Spanish paths, with a centre's page under `/centro` and an
 *   establishment's under `/organizacion` (`spanishMarketPath`);
 * - Italy (`it-IT`): the Italian paths, with a place's page under `/struttura` and an
 *   establishment's under `/organizzazione` (`italianMarketPath`);
 * - Germany (`de-DE`): the German paths, with a facility's page under `/einrichtung` and an
 *   establishment's under `/organisation` (`germanMarketPath`);
 * - Switzerland: the German paths under `/ch` (`de-CH`, a facility under `/einrichtung`), the
 *   French ones under `/ch-fr` (`fr-CH`, under `/etablissement`), an establishment under
 *   `/organisation` in both (`swissMarketPath`), and Italy's Italian ones under `/ch-it`
 *   (`it-CH`);
 * - Slovenia (`sl-SI`): the English paths with their segments in Slovenian
 *   (`SLOVENIAN_SEGMENTS`), a doctor's page under `/zdravnik`.
 * - Estonia (`et-EE`): the English paths with their segments in Estonian (`ESTONIAN_SEGMENTS`),
 *   a provider's or pharmacy's page under `/asutus`;
 * - Poland (`pl-PL`): the English paths with their segments in Polish (`POLISH_SEGMENTS`), an
 *   establishment's page under `/placowka`;
 * - Norway (`nb-NO`): the English paths with their segments in Norwegian (`NORWEGIAN_SEGMENTS`),
 *   an establishment's page under `/virksomhet`;
 * - Ireland (`en-IE`): the English paths, with a facility's page under `/facility` (Ireland
 *   lists pharmacies, nursing homes, hospitals and health centres, never people); an
 *   establishment keeps `/establishment`. Every first segment is an Irish reserved segment of
 *   `@apercura/core/taxonomy` (`IE_RESERVED_SEGMENTS`, tested);
 * - Finland (`fi-FI`): the English paths with their segments in Finnish (`FINNISH_SEGMENTS`), a
 *   service location's page under `/toimipiste`;
 * - Lithuania (`lt-LT`): the English paths with their segments in Lithuanian
 *   (`LITHUANIAN_SEGMENTS`), an institution's page under `/istaiga`;
 * - Cyprus (`el-CY`): the English paths with their segments in Greek (`CYPRIOT_SEGMENTS`), a
 *   facility's page under `/monada`;
 * - Latvia (`lv-LV`): the English paths with their segments in Latvian (`LATVIAN_SEGMENTS`), an
 *   institution's page under `/iestade`;
 * - Sweden (`sv-SE`): the English paths with their segments in Swedish (`SWEDISH_SEGMENTS`), a
 *   pharmacy's or health centre's page under `/verksamhet`;
 * - Malta (`en-MT`): Ireland's English paths, a pharmacy's page under `/facility`. Every first
 *   segment is a Maltese reserved segment of `@apercura/core/taxonomy` (`MT_RESERVED_SEGMENTS`,
 *   tested);
 * - Croatia (`hr-HR`): the English paths with their segments in Croatian (`CROATIAN_SEGMENTS`), a
 *   doctor's page under `/lijecnik`;
 * - the Netherlands (`nl-NL`): the English paths with their segments in Dutch (`DUTCH_SEGMENTS`),
 *   a pharmacy's or hospital location's page under `/zorglocatie`;
 * - Belgium: the Netherlands' Dutch paths under `/be` (`nl-BE`, a place of care under
 *   `/zorglocatie`), and Switzerland's French ones under `/be-fr` (`fr-BE`, under `/etablissement`,
 *   an establishment under `/organisation`);
 * - Denmark (`da-DK`): the English paths with their segments in Danish (`DANISH_SEGMENTS`), a
 *   pharmacy's page under `/virksomhed`;
 * - Slovakia (`sk-SK`): the English paths with their segments in Slovak (`SLOVAK_SEGMENTS`), a
 *   facility's or pharmacy's page under `/zariadenie`;
 * - Iceland (`is-IS`): the English paths with their segments in Icelandic (`ICELANDIC_SEGMENTS`),
 *   a pharmacy's, branch's or medical centre's page under `/starfsstod`.
 */
function withMarkets<T extends Pathnames>(pathnames: T) {
	return Object.fromEntries(
		Object.entries(pathnames).map(([key, value]) => [
			key,
			typeof value === "string"
				? value
				: {
						...value,
						"de-AT": value.de.replace("/behandler/", "/arzt/"),
						"en-GB": value.en.replace("/practitioner/", "/practice/"),
						"cs-CZ": czechPath(value.en),
						"es-ES": spanishMarketPath(value.es),
						"it-IT": italianMarketPath(value.it),
						"de-DE": germanMarketPath(value.de),
						"de-CH": swissMarketPath(value.de, "behandler", "einrichtung"),
						"fr-CH": swissMarketPath(value.fr, "praticien", "etablissement"),
						"it-CH": italianMarketPath(value.it),
						"et-EE": estonianPath(value.en),
						"pl-PL": polishPath(value.en),
						"nb-NO": norwegianPath(value.en),
						"en-IE": value.en.replace("/practitioner/", "/facility/"),
						"fi-FI": finnishPath(value.en),
						"lt-LT": lithuanianPath(value.en),
						"sl-SI": slovenianPath(value.en),
						"el-CY": cypriotPath(value.en),
						"lv-LV": latvianPath(value.en),
						"sv-SE": swedishPath(value.en),
						"en-MT": value.en.replace("/practitioner/", "/facility/"),
						"hr-HR": croatianPath(value.en),
						"nl-NL": dutchPath(value.en),
						"nl-BE": dutchPath(value.en),
						"fr-BE": swissMarketPath(value.fr, "praticien", "etablissement"),
						"da-DK": danishPath(value.en),
						"sk-SK": slovakPath(value.en),
						"is-IS": icelandicPath(value.en),
					},
		]),
	) as {
		[K in keyof T]: T[K] extends string
			? T[K]
			: T[K] & {
					"de-AT": string;
					"en-GB": string;
					"cs-CZ": string;
					"es-ES": string;
					"it-IT": string;
					"de-DE": string;
					"de-CH": string;
					"fr-CH": string;
					"it-CH": string;
					"et-EE": string;
					"pl-PL": string;
					"nb-NO": string;
					"en-IE": string;
					"fi-FI": string;
					"lt-LT": string;
					"sl-SI": string;
					"el-CY": string;
					"lv-LV": string;
					"sv-SE": string;
					"en-MT": string;
					"hr-HR": string;
					"nl-NL": string;
					"nl-BE": string;
					"fr-BE": string;
					"da-DK": string;
					"sk-SK": string;
					"is-IS": string;
				};
	};
}

export const routing = defineRouting({
	locales: LOCALES,
	defaultLocale: DEFAULT_LOCALE,
	// Every locale under its prefix: `/fr` (France, in French), `/fr-en`, `/fr-de`… The root `/`
	// is the international home, outside the locales; the proxy handles unprefixed paths.
	localePrefix: { mode: "always", prefixes: LOCALE_PREFIXES },
	// The root never redirects on the visitor's language (crawlers would never see it), so
	// neither detection nor its cookie is needed: public pages stay cacheable, cookie-free.
	localeDetection: false,
	localeCookie: false,
	// hreflang is written by the pages themselves (`pageMetadata`), only between indexed pages.
	alternateLinks: false,
	/**
	 * Internal (French) pathnames and their forms in the other locales. Listing
	 * pages keep their market's slugs in every locale: they are data, not interface
	 * text; Switzerland's and Belgium's languages write them in their language in the public
	 * URL only (~/lib/localized-slugs, applied by ~/i18n/navigation and the proxy). Austria's and
	 * the UK's are derived from the German and English ones (`withMarkets`).
	 */
	pathnames: withMarkets({
		"/": "/",
		"/pro": "/pro",
		// Practitioner space: the same French paths in every locale (never indexed).
		"/pro/connexion": "/pro/connexion",
		"/pro/connexion/verification": "/pro/connexion/verification",
		"/pro/inscription": "/pro/inscription",
		"/pro/verification-email": "/pro/verification-email",
		"/pro/securite": "/pro/securite",
		"/pro/tableau-de-bord": "/pro/tableau-de-bord",
		"/pro/revendiquer": "/pro/revendiquer",
		"/pro/revendiquer/[id]": "/pro/revendiquer/[id]",
		// Printed on the letter that proves a claim: short enough to type.
		"/pro/courrier": "/pro/courrier",
		"/pro/revendication-email": "/pro/revendication-email",
		"/pro/bienvenue": "/pro/bienvenue",
		"/pro/page": "/pro/page",
		"/pro/horaires": "/pro/horaires",
		"/pro/site": "/pro/site",
		"/pro/assistant": "/pro/assistant",
		"/pro/statistiques": "/pro/statistiques",
		"/pro/partager": "/pro/partager",
		"/pro/partager/affiche": "/pro/partager/affiche",
		"/pro/aujourdhui": "/pro/aujourdhui",
		"/pro/notifications": "/pro/notifications",
		"/pro/notifications/desabonnement": "/pro/notifications/desabonnement",
		"/pro/agenda": "/pro/agenda",
		"/pro/agenda/reglages": "/pro/agenda/reglages",
		"/pro/agenda/journal": "/pro/agenda/journal",
		"/pro/messages-patients": "/pro/messages-patients",
		"/pro/messages-patients/[id]": "/pro/messages-patients/[id]",
		"/pro/agenda/tournee": "/pro/agenda/tournee",
		"/pro/agenda/teleconsultation/[id]": "/pro/agenda/teleconsultation/[id]",
		"/pro/equipe": "/pro/equipe",
		"/pro/structures": "/pro/structures",
		"/pro/structures/[id]": "/pro/structures/[id]",
		"/pro/structures/[id]/horaires": "/pro/structures/[id]/horaires",
		"/pro/structures/[id]/professionnels": "/pro/structures/[id]/professionnels",
		"/pro/structures/[id]/equipe": "/pro/structures/[id]/equipe",
		"/pro/structures/[id]/agenda": "/pro/structures/[id]/agenda",
		"/pro/structures/[id]/agendas": "/pro/structures/[id]/agendas",
		"/pro/structures/[id]/agendas/journal": "/pro/structures/[id]/agendas/journal",
		"/pro/structures/[id]/agendas/[agenda]": "/pro/structures/[id]/agendas/[agenda]",
		"/pro/remplacements": "/pro/remplacements",
		"/pro/remplacements/profil": "/pro/remplacements/profil",
		"/pro/remplacements/licence": "/pro/remplacements/licence",
		"/pro/remplacements/disponibilites": "/pro/remplacements/disponibilites",
		"/pro/remplacements/missions/nouvelle": "/pro/remplacements/missions/nouvelle",
		"/pro/remplacements/missions/[id]": "/pro/remplacements/missions/[id]",
		"/pro/remplacements/engagements/[id]": "/pro/remplacements/engagements/[id]",
		"/pro/remplacements/releves": "/pro/remplacements/releves",
		"/pro/remplacements/releves/[id]": "/pro/remplacements/releves/[id]",
		"/pro/remplacements/facturation": "/pro/remplacements/facturation",
		"/pro/remplacements/messages/[id]": "/pro/remplacements/messages/[id]",
		"/pro/remplacements/engagements/[id]/contrat": "/pro/remplacements/engagements/[id]/contrat",
		"/pro/remplacements/engagements/[id]/passation":
			"/pro/remplacements/engagements/[id]/passation",
		"/pro/facturation": "/pro/facturation",
		"/pro/collaborations": "/pro/collaborations",
		"/pro/collaborations/nouvelle": "/pro/collaborations/nouvelle",
		"/pro/collaborations/[id]": "/pro/collaborations/[id]",
		"/pro/messagerie": "/pro/messagerie",
		"/pro/messagerie/nouveau": "/pro/messagerie/nouveau",
		"/pro/messagerie/[id]": "/pro/messagerie/[id]",
		"/pro/invitation/[id]": "/pro/invitation/[id]",
		"/pro/admin/revendications": "/pro/admin/revendications",
		"/pro/admin/revendications/[id]": "/pro/admin/revendications/[id]",
		"/pro/admin/licences": "/pro/admin/licences",
		"/pro/admin/licences/[id]": "/pro/admin/licences/[id]",
		"/pro/admin/signalements": "/pro/admin/signalements",
		"/pro/admin/contacts": "/pro/admin/contacts",
		"/pro/admin/chiffres": "/pro/admin/chiffres",
		"/pro/admin/demandes-api": "/pro/admin/demandes-api",
		"/pro/admin/opposition-demarchage": "/pro/admin/opposition-demarchage",
		"/pro/admin/territoires": "/pro/admin/territoires",
		"/pro/admin/territoires/[id]": "/pro/admin/territoires/[id]",
		"/pro/territoire": "/pro/territoire",
		"/pro/admin/courriers": "/pro/admin/courriers",
		"/_ui": "/_ui",
		// Manage an appointment from the email link (token in the fragment, never indexed).
		"/rdv": "/rdv",
		"/rdv/liste-attente": "/rdv/liste-attente",
		// "Tell me who takes new patients" (FEATURE_NEW_PATIENT_ALERTS, France): personal, never indexed.
		"/alerte-nouveaux-patients": "/alerte-nouveaux-patients",
		"/alerte-nouveaux-patients/gerer": "/alerte-nouveaux-patients/gerer",
		"/rdv/teleconsultation": "/rdv/teleconsultation",
		"/recherche": {
			fr: "/recherche",
			en: "/search",
			de: "/suche",
			es: "/buscar",
			it: "/cerca",
		},
		"/praticien/[slug]": {
			fr: "/praticien/[slug]",
			en: "/practitioner/[slug]",
			de: "/behandler/[slug]",
			es: "/profesional/[slug]",
			it: "/professionista/[slug]",
		},
		"/praticien/[slug]/signaler": {
			fr: "/praticien/[slug]/signaler",
			en: "/practitioner/[slug]/report",
			de: "/behandler/[slug]/meldung",
			es: "/profesional/[slug]/notificacion",
			it: "/professionista/[slug]/segnalazione",
		},
		"/praticien/[slug]/retrait": {
			fr: "/praticien/[slug]/retrait",
			en: "/practitioner/[slug]/removal",
			de: "/behandler/[slug]/entfernung",
			es: "/profesional/[slug]/retirada",
			it: "/professionista/[slug]/rimozione",
		},
		// "I am this practitioner, contact me": for those who cannot claim the page themselves.
		"/praticien/[slug]/c-est-moi": {
			fr: "/praticien/[slug]/c-est-moi",
			en: "/practitioner/[slug]/this-is-me",
			de: "/behandler/[slug]/das-bin-ich",
			es: "/profesional/[slug]/soy-yo",
			it: "/professionista/[slug]/sono-io",
		},
		"/etablissement/[slug]": {
			fr: "/etablissement/[slug]",
			en: "/establishment/[slug]",
			de: "/einrichtung/[slug]",
			es: "/centro/[slug]",
			it: "/struttura/[slug]",
		},
		"/annuaire": {
			fr: "/annuaire",
			en: "/directory",
			de: "/verzeichnis",
			es: "/directorio",
			it: "/elenco",
		},
		"/annuaire/[dept]": {
			fr: "/annuaire/[dept]",
			en: "/directory/[dept]",
			de: "/verzeichnis/[dept]",
			es: "/directorio/[dept]",
			it: "/elenco/[dept]",
		},
		"/annuaire/[dept]/[commune]": {
			fr: "/annuaire/[dept]/[commune]",
			en: "/directory/[dept]/[commune]",
			de: "/verzeichnis/[dept]/[commune]",
			es: "/directorio/[dept]/[commune]",
			it: "/elenco/[dept]/[commune]",
		},
		/*
		 * The pharmacies on duty of a market with a rota (`DUTY_MARKETS` in `@apercura/core/duty`):
		 * the market, a department (district), a commune. Every locale has the route, and every
		 * market's reserved segments hold its form; a market without a rota answers 404. A market's
		 * language takes its own word where its segment table gives one (Cyprus:
		 * `diimerevonta-farmakeia`), else the English paths' (`on-duty-pharmacies`).
		 */
		"/pharmacie-de-garde": {
			fr: "/pharmacie-de-garde",
			en: "/on-duty-pharmacies",
			de: "/apotheken-notdienst",
			es: "/farmacias-de-guardia",
			it: "/farmacie-di-turno",
		},
		"/pharmacie-de-garde/[dept]": {
			fr: "/pharmacie-de-garde/[dept]",
			en: "/on-duty-pharmacies/[dept]",
			de: "/apotheken-notdienst/[dept]",
			es: "/farmacias-de-guardia/[dept]",
			it: "/farmacie-di-turno/[dept]",
		},
		"/pharmacie-de-garde/[dept]/[commune]": {
			fr: "/pharmacie-de-garde/[dept]/[commune]",
			en: "/on-duty-pharmacies/[dept]/[commune]",
			de: "/apotheken-notdienst/[dept]/[commune]",
			es: "/farmacias-de-guardia/[dept]/[commune]",
			it: "/farmacie-di-turno/[dept]/[commune]",
		},
		// France's rules and vocabulary: other markets' forms answer 404.
		"/remplacement/calcul-retrocession": {
			fr: "/remplacement/calcul-retrocession",
			en: "/locum/fee-split-calculator",
			de: "/praxisvertretung/honoraraufteilung",
			es: "/sustitucion/reparto-honorarios",
			it: "/sostituzione/ripartizione-onorari",
		},
		// The snippet that puts a town's health professionals on another site.
		"/sur-votre-site": {
			fr: "/sur-votre-site",
			en: "/on-your-website",
			de: "/auf-ihrer-website",
			es: "/en-su-sitio-web",
			it: "/sul-suo-sito",
		},
		// The openings everyone may read (FEATURE_OPENINGS): France's professions, France's page only.
		"/remplacement/cabinets-a-reprendre": {
			fr: "/remplacement/cabinets-a-reprendre",
			en: "/locum/practices-to-take-over",
			de: "/praxisvertretung/praxisuebernahmen",
			es: "/sustitucion/consultas-por-traspasar",
			it: "/sostituzione/studi-da-rilevare",
		},
		// A territory's page (FEATURE_TERRITORIES): France's departments and towns, France's page only.
		"/remplacement/territoires/[slug]": {
			fr: "/remplacement/territoires/[slug]",
			en: "/locum/territories/[slug]",
			de: "/praxisvertretung/gebiete/[slug]",
			es: "/sustitucion/territorios/[slug]",
			it: "/sostituzione/territori/[slug]",
		},
		"/remplacement/contrat": {
			fr: "/remplacement/contrat",
			en: "/locum/contract",
			de: "/praxisvertretung/vertrag",
			es: "/sustitucion/contrato",
			it: "/sostituzione/contratto",
		},
		// The API for professionals' software (FEATURE_PRO_API_PAGE): France's pages only, at the same
		// paths in every language, short enough to be given in a letter.
		"/api": "/api",
		"/opposition-demarchage": "/opposition-demarchage",
		"/[specialite]": "/[specialite]",
		"/[specialite]/[dept]/[[...rest]]": "/[specialite]/[dept]/[[...rest]]",
		"/a-propos": {
			fr: "/a-propos",
			en: "/about",
			de: "/ueber-uns",
			es: "/acerca-de",
			it: "/chi-siamo",
		},
		"/open-source": "/open-source",
		// Guides: articles written in French, at the same path in every locale (indexed in French only).
		"/guides": "/guides",
		"/guides/[slug]": "/guides/[slug]",
		"/donnees": {
			fr: "/donnees",
			en: "/data",
			de: "/daten",
			es: "/datos",
			it: "/dati",
		},
		// The directory's files as open data (FEATURE_OPEN_DATA): France's files, France's page only.
		"/donnees-ouvertes": {
			fr: "/donnees-ouvertes",
			en: "/open-data",
			de: "/offene-daten",
			es: "/datos-abiertos",
			it: "/dati-aperti",
		},
		"/accessibilite": {
			fr: "/accessibilite",
			en: "/accessibility",
			de: "/barrierefreiheit",
			es: "/accesibilidad",
			it: "/accessibilita",
		},
		"/confidentialite": {
			fr: "/confidentialite",
			en: "/privacy",
			de: "/datenschutz",
			es: "/privacidad",
			it: "/privacy",
		},
		"/mentions-legales": {
			fr: "/mentions-legales",
			en: "/legal-notice",
			de: "/impressum",
			es: "/aviso-legal",
			it: "/note-legali",
		},
		"/conditions": {
			fr: "/conditions",
			en: "/terms",
			de: "/nutzungsbedingungen",
			es: "/condiciones",
			it: "/condizioni",
		},
	}),
});

export type { Locale } from "./locales";
export type AppPathname = keyof typeof routing.pathnames;
