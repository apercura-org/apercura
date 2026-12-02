import at from "../../messages/at.json";
// Cyprus's texts over the English catalog, as Norway's (`cy.json`, named after the segment).
import cy from "../../messages/cy.json";
import cz from "../../messages/cz.json";
// The Danish catalog over the English one (`da.json`, the language's): Denmark's pages read it.
import da from "../../messages/da.json";
import de from "../../messages/de.json";
import deCH from "../../messages/de-CH.json";
// Germany's overrides of the German catalog: `de.json` is the language's, the one `/fr-de` reads.
import deDE from "../../messages/de-DE.json";
// Estonia's texts over the English catalog, as Czechia's (`ee.json`, named after the segment).
import ee from "../../messages/ee.json";
import en from "../../messages/en.json";
// Ireland's overrides of the English catalog: `en.json` is the language's, `gb.json` the UK's.
import enIE from "../../messages/en-IE.json";
// Malta's overrides of the English catalog, as Ireland's.
import enMT from "../../messages/en-MT.json";
import es from "../../messages/es.json";
// Spain's overrides of the Spanish catalog: `es.json` is the language's, the one `/fr-es` reads.
import esES from "../../messages/es-ES.json";
// Finland's texts over the English catalog, as Czechia's (`fi.json`, named after the segment).
import fi from "../../messages/fi.json";
import fr from "../../messages/fr.json";
import frBE from "../../messages/fr-BE.json";
import frCH from "../../messages/fr-CH.json";
import gb from "../../messages/gb.json";
// Croatia's texts over the English catalog, as Slovenia's (`hr.json`, named after the segment).
import hr from "../../messages/hr.json";
// The Icelandic catalog over the English one (`is.json`, the language's and the segment's):
// Iceland's pages read it.
import isIS from "../../messages/is.json";
import it from "../../messages/it.json";
import itCH from "../../messages/it-CH.json";
// Italy's overrides of the Italian catalog: `it.json` is the language's, the one `/fr-it` reads.
import itIT from "../../messages/it-IT.json";
import lt from "../../messages/lt.json";
import lv from "../../messages/lv.json";
// The Dutch catalog over the English one (`nl.json`, the language's): the Netherlands' pages read it,
// and Belgium's Dutch pages build on it.
import nl from "../../messages/nl.json";
// Belgium's overrides of the Dutch and French catalogs (`nl-BE.json`, `fr-BE.json`).
import nlBE from "../../messages/nl-BE.json";
import no from "../../messages/no.json";
import pl from "../../messages/pl.json"; // Norway's texts over the English catalog, as Estonia's (`no.json`, named after the segment).
// Sweden's texts over the English catalog, as Norway's (`se.json`, named after the segment).
import se from "../../messages/se.json";
import si from "../../messages/si.json";
// Slovakia's texts over the English catalog, as Croatia's (`sk.json`, named after the segment).
import sk from "../../messages/sk.json";
import type { Locale } from "./locales";

/** The shape of every catalog: the English source catalog's. */
export type Messages = typeof en;

type Tree = Record<string, unknown>;

const isTree = (value: unknown): value is Tree =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * A catalog in Swiss Standard German, which never writes "ß": every one becomes "ss"
 * ("Strasse", "schliessen"), in the German texts and in the Swiss ones alike.
 */
export function withoutEszett(tree: Tree): Tree {
	const result: Tree = {};
	for (const [key, value] of Object.entries(tree)) {
		result[key] =
			typeof value === "string"
				? value.replaceAll("ß", "ss")
				: Array.isArray(value)
					? value.map((item) => (typeof item === "string" ? item.replaceAll("ß", "ss") : item))
					: isTree(value)
						? withoutEszett(value)
						: value;
	}
	return result;
}

/** Recursively overlays `override` on `base`, so missing keys fall back to `base`. */
export function mergeMessages(base: Tree, override: Tree): Tree {
	const result: Tree = { ...base };
	for (const [key, value] of Object.entries(override)) {
		const baseValue = base[key];
		result[key] = isTree(baseValue) && isTree(value) ? mergeMessages(baseValue, value) : value;
	}
	return result;
}

const CATALOGS: Record<
	Exclude<
		Locale,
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
	unknown
> = {
	fr,
	en,
	de,
	es,
	it,
};

const merged = new Map<Locale, Messages>();

/** Switzerland's catalogs: the language's, with the Swiss texts on top; German without "ß". */
const SWISS: Readonly<Record<"de-CH" | "fr-CH" | "it-CH", () => Messages>> = {
	"de-CH": () => withoutEszett(mergeMessages(messagesFor("de") as Tree, deCH as Tree)) as Messages,
	"fr-CH": () => mergeMessages(messagesFor("fr") as Tree, frCH as Tree) as Messages,
	"it-CH": () => mergeMessages(messagesFor("it") as Tree, itCH as Tree) as Messages,
};

/**
 * The messages of a locale for server-side rendering and emails. English is the
 * source catalog and the fallback for any key another catalog lacks.
 */
export function messagesFor(locale: Locale): Messages {
	if (locale === "en") return en;
	let found = merged.get(locale);
	if (!found) {
		found =
			locale === "de-AT"
				? // Austria: the German catalog, with the Austrian overrides on top.
					(mergeMessages(messagesFor("de") as Tree, at as Tree) as Messages)
				: locale === "en-GB"
					? // The United Kingdom: the English catalog, with the UK's overrides on top.
						(mergeMessages(en, gb as Tree) as Messages)
					: locale === "cs-CZ"
						? // Czechia: the English catalog, with the Czech texts on top.
							(mergeMessages(en, cz as Tree) as Messages)
						: locale === "lt-LT"
							? // Lithuania: the English catalog, with the Lithuanian texts on top.
								(mergeMessages(en, lt as Tree) as Messages)
							: locale === "es-ES"
								? // Spain: the Spanish catalog, with Spain's overrides on top.
									(mergeMessages(messagesFor("es") as Tree, esES as Tree) as Messages)
								: locale === "it-IT"
									? // Italy: the Italian catalog, with Italy's overrides on top.
										(mergeMessages(messagesFor("it") as Tree, itIT as Tree) as Messages)
									: locale === "de-DE"
										? // Germany: the German catalog, with Germany's overrides on top.
											(mergeMessages(messagesFor("de") as Tree, deDE as Tree) as Messages)
										: locale === "de-CH" || locale === "fr-CH" || locale === "it-CH"
											? // Switzerland: its language's catalog, with the Swiss texts on top.
												SWISS[locale]()
											: locale === "et-EE"
												? // Estonia: the English catalog, with the Estonian texts on top.
													(mergeMessages(en, ee as Tree) as Messages)
												: locale === "pl-PL"
													? // Poland: the English catalog, with the Polish texts on top.
														(mergeMessages(en, pl as Tree) as Messages)
													: locale === "nb-NO"
														? // Norway: the English catalog, with the Norwegian texts on top.
															(mergeMessages(en, no as Tree) as Messages)
														: locale === "en-IE"
															? // Ireland: the English catalog, with Ireland's overrides on top.
																(mergeMessages(en, enIE as Tree) as Messages)
															: locale === "fi-FI"
																? // Finland: the English catalog, with the Finnish texts on top.
																	(mergeMessages(en, fi as Tree) as Messages)
																: locale === "sl-SI"
																	? // Slovenia: the English catalog, with the Slovenian texts on top.
																		(mergeMessages(en, si as Tree) as Messages)
																	: locale === "el-CY"
																		? // Cyprus: the English catalog, with the Greek texts on top.
																			(mergeMessages(en, cy as Tree) as Messages)
																		: locale === "lv-LV"
																			? // Latvia: the English catalog, with the Latvian texts on top.
																				(mergeMessages(en, lv as Tree) as Messages)
																			: locale === "sv-SE"
																				? // Sweden: the English catalog, with the Swedish texts on top.
																					(mergeMessages(en, se as Tree) as Messages)
																				: locale === "en-MT"
																					? // Malta: the English catalog, with Malta's overrides on top.
																						(mergeMessages(en, enMT as Tree) as Messages)
																					: locale === "hr-HR"
																						? // Croatia: the English catalog, with the Croatian texts on top.
																							(mergeMessages(en, hr as Tree) as Messages)
																						: locale === "nl-NL"
																							? // The Netherlands: the English catalog, with the Dutch texts on top.
																								(mergeMessages(en, nl as Tree) as Messages)
																							: locale === "nl-BE"
																								? // Belgium in Dutch: the Dutch texts over the English catalog, with Belgium's on top.
																									(mergeMessages(
																										mergeMessages(en, nl as Tree),
																										nlBE as Tree,
																									) as Messages)
																								: locale === "sk-SK"
																									? // Slovakia: the English catalog, with the Slovak texts on top.
																										(mergeMessages(en, sk as Tree) as Messages)
																									: locale === "fr-BE"
																										? // Belgium in French: the French catalog, with Belgium's overrides on top.
																											(mergeMessages(
																												messagesFor("fr") as Tree,
																												frBE as Tree,
																											) as Messages)
																										: locale === "da-DK"
																											? // Denmark: the English catalog, with the Danish texts on top.
																												(mergeMessages(en, da as Tree) as Messages)
																											: locale === "is-IS"
																												? // Iceland: the English catalog, with the Icelandic texts on top.
																													(mergeMessages(
																														en,
																														isIS as Tree,
																													) as Messages)
																												: (mergeMessages(
																														en,
																														CATALOGS[locale] as Tree,
																													) as Messages);
		merged.set(locale, found);
	}
	return found;
}

/** The Austrian overrides of the German catalog (`messages/at.json`), for tests. */
export const AUSTRIAN_OVERRIDES: unknown = at;

/** The UK's overrides of the English catalog (`messages/gb.json`), for tests. */
export const UK_OVERRIDES: unknown = gb;

/** The Czech texts over the English catalog (`messages/cz.json`), for tests. */
export const CZECH_OVERRIDES: unknown = cz;

/** The Polish texts over the English catalog (`messages/pl.json`), for tests. */
export const POLISH_OVERRIDES: unknown = pl;

/** The Finnish texts over the English catalog (`messages/fi.json`), for tests. */
export const FINNISH_OVERRIDES: unknown = fi;

/** The Lithuanian texts over the English catalog (`messages/lt.json`), for tests. */
export const LITHUANIAN_OVERRIDES: unknown = lt;

/** The Slovenian texts over the English catalog (`messages/si.json`), for tests. */
export const SLOVENIAN_OVERRIDES: unknown = si;

/** The Croatian texts over the English catalog (`messages/hr.json`), for tests. */
export const CROATIAN_OVERRIDES: unknown = hr;

/** The Slovak texts over the English catalog (`messages/sk.json`), for tests. */
export const SLOVAK_OVERRIDES: unknown = sk;

/** The Latvian texts over the English catalog (`messages/lv.json`), for tests. */
export const LATVIAN_OVERRIDES: unknown = lv;

/** Spain's overrides of the Spanish catalog (`messages/es-ES.json`), for tests. */
export const SPANISH_MARKET_OVERRIDES: unknown = esES;

/** Italy's overrides of the Italian catalog (`messages/it-IT.json`), for tests. */
export const ITALIAN_MARKET_OVERRIDES: unknown = itIT;

/** Germany's overrides of the German catalog (`messages/de-DE.json`), for tests. */
export const GERMAN_MARKET_OVERRIDES: unknown = deDE;
/** The Estonian texts over the English catalog (`messages/ee.json`), for tests. */
export const ESTONIAN_OVERRIDES: unknown = ee;
/** The Norwegian texts over the English catalog (`messages/no.json`), for tests. */
export const NORWEGIAN_OVERRIDES: unknown = no;
/** The Greek texts of Cyprus over the English catalog (`messages/cy.json`), for tests. */
export const CYPRIOT_OVERRIDES: unknown = cy;
/** The Swedish texts over the English catalog (`messages/se.json`), for tests. */
export const SWEDISH_OVERRIDES: unknown = se;

/** Switzerland's texts over the German, French and Italian catalogs, for tests. */
export const SWISS_MARKET_OVERRIDES: Readonly<Record<"de-CH" | "fr-CH" | "it-CH", unknown>> = {
	"de-CH": deCH,
	"fr-CH": frCH,
	"it-CH": itCH,
};

/** Ireland's overrides of the English catalog (`messages/en-IE.json`), for tests. */
export const IRISH_MARKET_OVERRIDES: unknown = enIE;

/** Malta's overrides of the English catalog (`messages/en-MT.json`), for tests. */
export const MALTESE_MARKET_OVERRIDES: unknown = enMT;

/** The Dutch texts over the English catalog (`messages/nl.json`), for tests. */
export const DUTCH_OVERRIDES: unknown = nl;

/** The Danish texts over the English catalog (`messages/da.json`), for tests. */
export const DANISH_OVERRIDES: unknown = da;

/** The Icelandic texts over the English catalog (`messages/is.json`), for tests. */
export const ICELANDIC_OVERRIDES: unknown = isIS;

/** Belgium's overrides of the Dutch and French catalogs (`nl-BE.json`, `fr-BE.json`), for tests. */
export const BELGIAN_MARKET_OVERRIDES: Readonly<Record<"nl-BE" | "fr-BE", unknown>> = {
	"nl-BE": nlBE,
	"fr-BE": frBE,
};
