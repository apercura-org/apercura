/**
 * The words people type in the search's "Who?" field for a kind of care, beyond the official
 * labels of the catalogs (`taxonomy.listing.*`): everyday words ("dentiste", "GP", "zubař"),
 * abbreviations ("ophtalmo", "HNO"), feminine and plural forms the labels lack, names of the
 * field ("cardiologie" for "cardiologue").
 *
 * Plain data, one table per market, by language: the search compares them without case,
 * accents, punctuation or a trailing "s" (`apps/web/src/lib/listing-index.ts`), so a table
 * lists one spelling of a word, with its accents. A German word with an umlaut also matches
 * its spelling with `ae`, `oe`, `ue`, and `ß` matches `ss`.
 */

/**
 * Languages a market's aliases are written in: its interface languages (catalog languages), and
 * Russian in Estonia and Latvia, where about a quarter of people read it (no interface yet). A
 * word in Cyrillic letters is compared in Latin ones (`transliterateCyrillic`).
 */
export type SearchAliasLanguage =
	| "fr"
	| "en"
	| "de"
	| "es"
	| "it"
	| "cs"
	| "et"
	| "pl"
	| "nb"
	| "fi"
	| "lt"
	| "sl"
	| "hr"
	| "el"
	| "lv"
	| "sv"
	| "nl"
	| "ru"
	| "da"
	| "sk"
	| "is";

export type SearchAliases = {
	/**
	 * Words naming a listing, keyed by the listing slug they lead to. A slug of a profession the
	 * market maps but does not import yet (`pharmacien`, `masseur-kinesitherapeute` in France)
	 * reads as "not listed here yet" until the profession is imported, and leads to its listing
	 * from then on.
	 */
	readonly listings: Readonly<Record<string, readonly string[]>>;
	/** Local readings of ambiguous words; never exported into another market's care vocabulary.
	 * Italian "ambulatorio" means outpatient clinic locally, while the same Spanish word
	 * names primary care. These words still resolve and autocomplete in their own market. */
	readonly localListings?: Readonly<Record<string, readonly string[]>>;
	/** Words naming care the market does not list, with no slug of its own (pharmacies in Austria). */
	readonly unlisted?: readonly string[];
	/**
	 * Proper names of one institution people type for its pages ("CHUV", "HUG"), keyed by that
	 * word, with the name its pages carry: searched and suggested as a name (the word and its
	 * name), never read as a listing.
	 */
	readonly institutions?: Readonly<Record<string, string>>;
	/**
	 * Abbreviations of the words a place of care's name spells out, keyed by the abbreviation,
	 * with those words ("UZ": "Universitair Ziekenhuis"): a name typed with one is also searched
	 * with its words ("UZ Gent" finds "Universitair Ziekenhuis Gent"). The abbreviation may also
	 * name a listing (`listings`), as "UZ" names the hospitals.
	 */
	readonly abbreviations?: Readonly<Record<string, string>>;
};

/** A market's aliases by language. Every language of a market's table works on all its pages. */
export type SearchAliasTable = Readonly<Partial<Record<SearchAliasLanguage, SearchAliases>>>;
