import { type MarketCountry, marketOf, marketSegment } from "~/i18n/locales";
import type { Href } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import type { SearchTerm } from "./listing-index";

/*
 * What "Qui ?" means for a search and its suggestions. Client-safe: the search form reads the
 * listings' targets, the search page and the API the relevance rules.
 */

/**
 * How the practitioners of a search are filtered by its "Qui ?" (`resolveSearchTerm`): by a
 * listing of the market, by name when the text names no care, and not at all when it names
 * care the market does not list ("kiné" in France): null, nobody is listed, the page says the
 * care is not in the directory yet. A text that names care is never read as a name too, so
 * "kine" never lists Kintz or Khodja.
 */
export function whoFilter(
	who: string | undefined,
	term: SearchTerm | null,
): { listingSlug: string } | { name: string } | Record<string, never> | null {
	if (term?.kind === "listing") return { listingSlug: term.slug };
	if (term?.kind === "unlisted") return null;
	return who ? { name: who } : {};
}

/** Whether "Qui ?" suggests practitioners by name: from two letters, when the text names no care. */
export function suggestsNames(query: string, term: SearchTerm | null): boolean {
	return query.trim().length >= 2 && term === null;
}

/**
 * The page a suggested listing leads to. With no place in "Où ?", in the page's own market,
 * its hub when there is one (`/fr/chirurgien-dentiste`). Otherwise the search the form would
 * submit (`/recherche?quoi=…&ou=…&pays=…`), which `searchRedirect` sends to the listing page of
 * the place (a 307 in the proxy), to another market, or lists what it finds: the same rules as
 * a submitted search, without a second endpoint deciding them.
 */
export function listingSuggestionHref(input: {
	slug: string;
	/** The listing's label, written into "Qui ?". */
	label: string;
	/** The market-wide hub exists (`listingHubsOf`). */
	hub: boolean;
	/** "Où ?" as it stands. */
	where: string;
	/** The place a suggestion of "Où ?" named among the places of that name (`lieu`). */
	placeId?: number | undefined;
	market: MarketCountry;
	locale: Locale;
}): Href {
	const where = input.where.trim();
	if (!where && input.hub && input.market === marketOf(input.locale)) {
		return { pathname: "/[specialite]", params: { specialite: input.slug } };
	}
	return {
		pathname: "/recherche",
		query: {
			quoi: input.label,
			...(where ? { ou: where } : {}),
			...(where && input.placeId ? { lieu: String(input.placeId) } : {}),
			pays: marketSegment(input.market),
		},
	};
}
