import {
	CATALOG_LANGUAGES,
	LOCALES,
	type Locale,
	MARKET_COUNTRIES,
	MARKET_LOCALES,
	type MarketCountry,
	marketLocaleFor,
} from "~/i18n/locales";

/*
 * The languages and markets of the MCP server's tools. A tool answers in two locales:
 *
 * - the page's (`pageLocale`): the locale of the market's pages in the language asked when the
 *   market offers it (`/fr-en` for English in France, `/ch-fr` for French in Switzerland), else
 *   the market's own (`/es` for English in Spain). Its URLs, its labels of professions and its
 *   credit lines are those of that page, word for word;
 * - the text's (`textLocale`): the language asked, for the notices the tool adds from the
 *   catalogs (call the pharmacy before you go, the emergency numbers), so an English speaker
 *   reads them in English even about a Spanish page.
 */

/** The catalog languages (ISO 639-1): every language a page or a notice is written in. */
export const LANGUAGES = [...new Set(Object.values(CATALOG_LANGUAGES))].sort() as [
	string,
	...string[],
];

export type Language = (typeof CATALOG_LANGUAGES)[Locale];

/** The default language of a tool's notices. */
export const DEFAULT_LANGUAGE: Language = "en";

/** The open markets (ISO 3166-1 alpha-2), France first. */
export const MARKETS = MARKET_COUNTRIES as [MarketCountry, ...MarketCountry[]];

export function isMarket(value: string): value is MarketCountry {
	return (MARKET_COUNTRIES as readonly string[]).includes(value);
}

function isLanguage(value: string): value is Language {
	return (LANGUAGES as readonly string[]).includes(value);
}

/** The first locale whose catalog is in `language` (English when it is none of them). */
export function languageLocale(language: string | undefined): Locale {
	const wanted = language && isLanguage(language) ? language : DEFAULT_LANGUAGE;
	return LOCALES.find((locale) => CATALOG_LANGUAGES[locale] === wanted) ?? "en";
}

/**
 * The locale of a market's pages for a language (see the module's comment); without one, the
 * market's own pages (`/fr`, `/es`), which are its canonical, indexed ones.
 */
export function pageLocaleFor(market: MarketCountry, language: string | undefined): Locale {
	return language ? marketLocaleFor(market, languageLocale(language)) : MARKET_LOCALES[market];
}

/**
 * The locale of a tool's notices: the page's when it is in the language asked (its market's own
 * words), else the language's first locale.
 */
export function textLocaleFor(market: MarketCountry, language: string | undefined): Locale {
	const page = pageLocaleFor(market, language);
	const asked = languageLocale(language);
	return CATALOG_LANGUAGES[page] === CATALOG_LANGUAGES[asked] ? page : asked;
}
