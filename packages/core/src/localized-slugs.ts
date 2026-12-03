/**
 * The URL slugs of each language of a market of several languages (#262): Switzerland's German
 * (`/ch`), French (`/ch-fr`) and Italian (`/ch-it`) pages, Belgium's Dutch (`/be`) and French
 * (`/be-fr`) ones. A page's slugs in the database stay one per listing and place (the German or
 * Dutch listing slug, the place's own slug): they key the read models, the catalogs and the
 * search. Each language's URLs write them in that language instead:
 *
 * - a listing under its name in the language (`CH_LISTING_SLUGS_BY_LANGUAGE`,
 *   `BE_LISTING_SLUGS_BY_LANGUAGE`: `/ch-fr/pharmacies`, `/be-fr/maisons-de-repos`);
 * - a canton under its official name in the language (`CH_CANTON_NAMES`: `/ch/spital/genf`,
 *   `/ch-fr/hopitaux/geneve`, `/ch-it/ospedali/ginevra`), a Belgian province or the Brussels
 *   Region under theirs (`BE_PROVINCE_NAMES`: `/be/woonzorgcentra/luik`,
 *   `/be-fr/maisons-de-repos/anvers`), a municipality of Brussels under its name in the language
 *   (`BE_BRUSSELS_MUNICIPALITIES`: `…/brussel-hoofdstad/elsene`, `…/bruxelles-capitale/ixelles`).
 *
 * Every other place keeps its one slug in every language: a district or a commune has one official
 * name (`Biel/Bienne` is one name), and GeoNames' other names are exonyms, not official ones. A
 * Belgian municipality outside Brussels keeps its one slug too, though its page names it in the
 * page's language where Statbel gives it two names (`Gent` / `Gand`, `localizedPlaceName`, #358).
 * Practitioner, facility and establishment pages keep theirs too: a page's slug is its own name
 * as its source writes it, with its key.
 *
 * Pure data and functions, no other import than the plain tables, so the links of every client
 * island can use them.
 */
import {
	BE_BRUSSELS_MUNICIPALITIES,
	BE_MUNICIPALITY_NAMES,
	BE_PROVINCE_NAMES,
	BE_PROVINCES,
} from "./country/be-places";
import { CH_CANTON_NAMES, CH_CANTONS } from "./country/ch-cantons";
import { slugify, slugifyDe } from "./slugify";
import { BE_LISTING_SLUGS_BY_LANGUAGE } from "./taxonomy/be";
import { CH_LISTING_SLUGS_BY_LANGUAGE } from "./taxonomy/ch";

/** The markets whose languages have URL slugs of their own. */
export const LOCALIZED_SLUG_MARKETS = ["CH", "BE"] as const;
export type LocalizedSlugMarket = (typeof LOCALIZED_SLUG_MARKETS)[number];

/** A two-way table of one kind of slug: stored slug → URL slug, and back. */
export interface SlugTable {
	/** The URL slug of a stored slug, the stored slug itself when the language has no other. */
	localize(slug: string): string;
	/** The stored slug a URL slug of the language stands for, or null when it is not one. */
	canonical(slug: string): string | null;
	/** Every stored slug the language writes otherwise, with its URL slug. */
	entries(): [stored: string, localized: string][];
}

/** The URL slugs of one language of a market. */
export interface LanguageSlugs {
	/** Listing slugs (`apotheke` → `pharmacies`). */
	listing: SlugTable;
	/** Slugs of the places in a listing's first place segment: regions and departments. */
	top: SlugTable;
	/** Slugs of the places below a department, by the department's stored slug. */
	local(departmentSlug: string): SlugTable | null;
}

function table(pairs: Iterable<readonly [string, string]>): SlugTable {
	const forward = new Map<string, string>();
	const backward = new Map<string, string>();
	for (const [stored, localized] of pairs) {
		if (stored === localized) continue;
		forward.set(stored, localized);
		backward.set(localized, stored);
	}
	return {
		localize: (slug) => forward.get(slug) ?? slug,
		canonical: (slug) => backward.get(slug) ?? null,
		entries: () => [...forward.entries()],
	};
}

/** A slug of a name in a language: German spells its umlauts out, as the stored slugs do. */
const slugIn = (language: string, name: string) =>
	language === "de" ? slugifyDe(name) : slugify(name);

/** A canton's stored slug: its first official name, umlauts spelled out (`Bern / Berne` → `bern`). */
export const chCantonSlug = (name: string) => slugifyDe(name.split("/")[0] ?? name);

function swissLanguage(language: "de" | "fr" | "it"): LanguageSlugs {
	const listing = language === "de" ? {} : CH_LISTING_SLUGS_BY_LANGUAGE[language];
	return {
		listing: table(Object.entries(listing)),
		top: table(
			Object.entries(CH_CANTONS).map(([code, canton]) => [
				chCantonSlug(canton.name),
				slugIn(language, CH_CANTON_NAMES[code]?.[language] ?? canton.name),
			]),
		),
		local: () => null,
	};
}

/** The Brussels-Capital Region's stored slug (`bruxelles-capitale-brussel-hoofdstad`). */
const BRUSSELS_REGION = BE_PROVINCES["04000"]?.slug ?? "bruxelles-capitale-brussel-hoofdstad";

function belgianLanguage(language: "nl" | "fr"): LanguageSlugs {
	const listing = language === "fr" ? BE_LISTING_SLUGS_BY_LANGUAGE.fr : {};
	// "Ixelles / Elsene": French first, Dutch second; a name without a slash is both.
	const brussels = table(
		Object.values(BE_BRUSSELS_MUNICIPALITIES).map((name) => {
			const [fr = name, nl = fr] = name.split(" / ");
			return [slugify(name), slugify(language === "fr" ? fr : nl)] as const;
		}),
	);
	return {
		listing: table(Object.entries(listing)),
		top: table(
			Object.entries(BE_PROVINCES).map(([code, province]) => [
				province.slug,
				slugify(BE_PROVINCE_NAMES[code]?.[language] ?? province.name),
			]),
		),
		local: (departmentSlug) => (departmentSlug === BRUSSELS_REGION ? brussels : null),
	};
}

const LANGUAGES: Readonly<Record<LocalizedSlugMarket, Readonly<Record<string, LanguageSlugs>>>> = {
	CH: { de: swissLanguage("de"), fr: swissLanguage("fr"), it: swissLanguage("it") },
	BE: { nl: belgianLanguage("nl"), fr: belgianLanguage("fr") },
};

/**
 * The URL slugs of a market's pages in a language (`"CH"`, `"fr"`), or null for a market whose
 * slugs are the same in every language (every market of one language, and France's interface
 * translations).
 */
export function languageSlugs(market: string, language: string): LanguageSlugs | null {
	return LANGUAGES[market as LocalizedSlugMarket]?.[language] ?? null;
}

/** Every language with URL slugs of its own, by market (`{ CH: ["de", "fr", "it"], … }`). */
export function localizedSlugLanguages(): Record<LocalizedSlugMarket, string[]> {
	return { CH: Object.keys(LANGUAGES.CH), BE: Object.keys(LANGUAGES.BE) };
}

/** A place as a page names it: its kind, its code in its market and its stored name. */
export type NamedPlace = { kind: string; code: string; name: string };

/**
 * A place's name in a language of a market of several languages, where the market names it in
 * each, as its URL slug already is (#280): a Belgian province or the Brussels-Capital Region under
 * its official name in the language (`BE_PROVINCE_NAMES`: `Luik` on `/be`, `Flandre orientale`
 * on `/be-fr`), a municipality of Brussels under its name in the language
 * (`BE_BRUSSELS_MUNICIPALITIES`: `Elsene`, `Ixelles`), another Belgian municipality under
 * Statbel's name of it in the language (`BE_MUNICIPALITY_NAMES`: `Gand` on `/be-fr`, `Bergen` on
 * `/be`, #358; its URL slug stays its stored name's), a Swiss canton under its official name in
 * the language (`CH_CANTON_NAMES`: `Genf`, `Genève`, `Ginevra`). Every other place keeps its stored
 * name, in every language and market.
 */
export function localizedPlaceName(market: string, language: string, place: NamedPlace): string {
	if (market === "BE" && (language === "nl" || language === "fr")) {
		if (place.kind === "department") return BE_PROVINCE_NAMES[place.code]?.[language] ?? place.name;
		const brussels = place.kind === "commune" ? BE_BRUSSELS_MUNICIPALITIES[place.code] : undefined;
		if (brussels) {
			// "Ixelles / Elsene": French first, Dutch second; a name without a slash is both.
			const [fr = brussels, nl = fr] = brussels.split(" / ");
			return language === "fr" ? fr : nl;
		}
		const other = place.kind === "commune" ? BE_MUNICIPALITY_NAMES[place.code] : undefined;
		return other?.[language] ?? place.name;
	}
	if (market === "CH" && (language === "de" || language === "fr" || language === "it")) {
		if (place.kind === "region") return CH_CANTON_NAMES[place.code]?.[language] ?? place.name;
	}
	return place.name;
}
