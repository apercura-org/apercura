import { isPlaceNameText, isValidRpps, type SearchQuery } from "@apercura/core";
import { dutyMarketOf, isDutyCovered, isDutySearch } from "@apercura/core/duty";
import { type EuropeanPlace, europeanPlaceOf, isEuropeanCityOf } from "@apercura/core/geo";
import { holdsPatientList } from "@apercura/core/new-patients";
import {
	type Locale,
	MARKET_COUNTRIES,
	type MarketCountry,
	marketLocaleFor,
	marketOf,
} from "~/i18n/locales";
import type { Href } from "~/i18n/navigation";
import { areaGapNamed } from "~/lib/area-gaps";
import { standoutPlace } from "~/lib/homonyms";
import { listingLabel, translateSearchTerm } from "~/lib/listing-index";
import { postcodePoint } from "./queries/postcodes";
import {
	departmentLandingTarget,
	type LandingTarget,
	landingTarget,
	listingHubExists,
	matchPlaces,
	matchPlacesAcross,
	type PlaceSuggestion,
	placeSiteCounts,
	practitionerSlugByRpps,
} from "./queries/search";
import { timed } from "./server-timing";

/**
 * The request header the proxy gives a search page whose query it has looked up and found no
 * page for (`searchRedirect` returned null): the page does not run the same lookups again
 * (#255). The proxy removes any copy a client sends.
 */
export const SEARCH_CHECKED_HEADER = "x-apercura-search-checked";

/** Where a search goes: a page, in a locale (another market's when the place is there). */
export type SearchRedirect = { href: Href; locale: Locale };

/** Whether a country (ISO code) is one of the open markets. */
export function isOpenMarket(code: string): code is MarketCountry {
	return (MARKET_COUNTRIES as readonly string[]).includes(code);
}

/**
 * The European country or city "Où ?" names (`@apercura/core/geo`), when the place is typed
 * without a postcode: "Allemagne", "Austria", "Berlin", "München"… Null for anything else.
 */
export function namedEuropeanPlace(query: SearchQuery): EuropeanPlace | null {
	return query.where && !query.postcode ? europeanPlaceOf(query.where) : null;
}

/** "Où ?" as typed, with its department hint. */
function typedWhere(query: SearchQuery): string {
	return [query.where || query.postcode, query.departmentHint ? `(${query.departmentHint})` : null]
		.filter(Boolean)
		.join(" ");
}

function listingHref(target: LandingTarget): Href {
	return {
		pathname: "/[specialite]/[dept]/[[...rest]]",
		params: {
			specialite: target.listingSlug,
			dept: target.deptSlug,
			rest: target.communeSlug ? [target.communeSlug] : undefined,
		},
	};
}

/**
 * The place a name means among the homonyms of a market, alone, when one stands out
 * (`standoutPlace`: Vilnius the capital, not the village Vilnius in Kupiškis), counting the
 * places of care only for a main city its places' level and population do not settle; else
 * every homonym, for the search to ask which. The communes of a postcode are all kept.
 */
async function likeliestPlaces(
	country: MarketCountry,
	places: PlaceSuggestion[],
	query: SearchQuery,
): Promise<PlaceSuggestion[]> {
	if (places.length < 2 || query.postcode) return places;
	const found =
		standoutPlace(places, country, query.where) ??
		(isEuropeanCityOf(query.where, country)
			? standoutPlace(
					places,
					country,
					query.where,
					await placeSiteCounts(
						country,
						places.map((place) => place.id),
					),
				)
			: null);
	return found ? [found] : places;
}

async function placesIn(country: MarketCountry, query: SearchQuery): Promise<PlaceSuggestion[]> {
	const places = await timed(query.postcode ? "postcode" : "places", () =>
		matchPlaces({
			country,
			where: query.where,
			...(query.postcode ? { postcode: query.postcode } : {}),
			...(query.departmentHint ? { departmentHint: query.departmentHint } : {}),
			...(query.placeId ? { placeId: query.placeId } : {}),
		}),
	);
	return likeliestPlaces(country, places, query);
}

/**
 * The places of `country` "Où ?" names, and the name they were found by: the name as typed, else,
 * for a city of that country typed in another language ("Rome", "Milan", "Prague"), its own name
 * ("Roma", "Milano", "Praha"), which the market's places carry. Of homonyms, only the one that
 * stands out when one does (`likeliestPlaces`): several places mean the search asks which.
 */
export async function placesOfQuery(
	country: MarketCountry,
	query: SearchQuery,
): Promise<{ places: PlaceSuggestion[]; where: string }> {
	const places = await placesIn(country, query);
	if (places.length > 0 || query.postcode) return { places, where: query.where };
	const named = namedEuropeanPlace(query);
	if (named?.kind !== "city" || named.country.code !== country || !named.city) {
		return { places, where: query.where };
	}
	if (named.city.toLowerCase() === query.where.trim().toLowerCase()) {
		return { places, where: query.where };
	}
	return { places: await placesIn(country, { ...query, where: named.city }), where: named.city };
}

/**
 * The page of on-duty pharmacies a search for one names in a market with a rota
 * (`DUTY_MARKETS`): the market's without a place or with the country itself, a department's or a
 * commune's when "Où ?" names one place of the market its rotas cover. Null when it names none,
 * several, or one outside the rotas: the search then reads the query as before.
 */
async function dutyTarget(
	country: MarketCountry,
	query: SearchQuery,
	named: EuropeanPlace | null,
): Promise<Href | null> {
	if (!query.where && !query.postcode) return "/pharmacie-de-garde";
	if (named?.kind === "country" && named.country.code === country) return "/pharmacie-de-garde";
	const { places } = await placesOfQuery(country, query);
	const [place] = places;
	if (!place || places.length > 1) return null;
	// A place no rota of the market covers: the search reads the query as before.
	const department = place.kind === "department" ? place.code : place.departmentCode;
	if (!isDutyCovered(country, department)) return null;
	if (place.kind === "department") {
		return { pathname: "/pharmacie-de-garde/[dept]", params: { dept: place.slug } };
	}
	if (place.kind === "region" || !place.departmentSlug) return null;
	return {
		pathname: "/pharmacie-de-garde/[dept]/[commune]",
		params: { dept: place.departmentSlug, commune: place.slug },
	};
}

/**
 * A market whose places "Où ?" names, with the listing page of the care asked there, if any:
 * the place's own, else its department's (`around`) when the place lists none of that care.
 */
type PlaceMarket = {
	country: MarketCountry;
	found: { places: PlaceSuggestion[]; where: string };
	target: LandingTarget | null;
	around: boolean;
};

/**
 * The listing page of a listing slug for a place of a market: the place's own when it lists
 * someone, else its department's ("hôpital" in Limassol, whose hospital is in Kato Polemidia,
 * lands on the Limassol district's hospitals), else null, and the search lists what it finds.
 * The department's page is looked up only when the place's is empty.
 */
async function listingTargetOf(
	listingSlug: string,
	place: PlaceSuggestion,
	country: MarketCountry,
): Promise<{ target: LandingTarget; around: boolean } | null> {
	const own = await timed("listing", () => landingTarget(listingSlug, place, country));
	if (own) return { target: own, around: false };
	const department = await timed("listing", () =>
		departmentLandingTarget(listingSlug, place, country),
	);
	return department ? { target: department, around: true } : null;
}

/** How well a market's listing page answers: the place's own, its department's, none. */
function targetRank(market: PlaceMarket): number {
	if (!market.target) return 0;
	return market.around ? 1 : 2;
}

/**
 * 1 when a market's places bear the name typed, 0 when they were found by another of their names
 * (`directory.place_names`): a place called so outranks one also known so.
 */
function ownNameRank(market: PlaceMarket): number {
	return market.found.places.some((place) => place.alias === null) ? 1 : 0;
}

/** The largest population among a market's places, or null when one of them has none. */
function populationOf(found: { places: PlaceSuggestion[] }): number | null {
	let largest = 0;
	for (const place of found.places) {
		if (place.population === null) return null;
		largest = Math.max(largest, place.population);
	}
	return largest;
}

/**
 * The market a place typed in "Où ?" is searched in. A search stays in its market (`home`) unless
 * the place clearly belongs to another one:
 *
 * 1. the market whose main city the name is (`named`, `@apercura/core/geo`: "Bergen" is Norway's
 *    city, not the German Gemeinde), when that market knows it;
 * 2. else `home`, when it knows the place: its name, or a postcode of that market (a postcode is
 *    only ever read in the market searched, `parseSearchPostcode`: `33100` in Finland is Tampere's,
 *    never Bordeaux's);
 * 3. else, for a place name only (never a postcode, a number or a text no place name normalises
 *    to), the other markets that know a place of that name, in one indexed query
 *    bound in time (`matchPlacesAcross`, other names included: "Helsingfors" is Finland's): a
 *    market whose place bears the name itself, then the one with a listing page for the care
 *    asked there,
 *    then the largest place when every one carries its population (most markets publish none),
 *    then the order of the markets. A listing page of the place itself ranks above its
 *    department's.
 *
 * Null when no market knows the place.
 */
async function marketOfPlace(
	query: SearchQuery,
	home: MarketCountry,
	here: MarketCountry,
	named: EuropeanPlace | null,
): Promise<PlaceMarket | null> {
	const withTarget = async (
		country: MarketCountry,
		found: { places: PlaceSuggestion[]; where: string },
	): Promise<PlaceMarket> => {
		const term = query.who ? translateSearchTerm(query.who, here, country) : null;
		// A postcode several places share (no point for it yet): the first, never "which place?".
		const place = found.places.length === 1 || query.postcode ? found.places[0] : undefined;
		const listing =
			term?.kind === "listing" && place ? await listingTargetOf(term.slug, place, country) : null;
		return { country, found, target: listing?.target ?? null, around: listing?.around ?? false };
	};
	const city =
		named?.kind === "city" && isOpenMarket(named.country.code) ? named.country.code : null;
	const first = city && city !== home ? [city, home] : [home];
	const own = await Promise.all(first.map((country) => placesOfQuery(country, query)));
	for (const [index, found] of own.entries()) {
		const country = first[index];
		if (country && found.places.length > 0) return withTarget(country, found);
	}
	if (query.postcode || !isPlaceNameText(query.where)) return null;

	const others = MARKET_COUNTRIES.filter((country) => !first.includes(country));
	const across = await timed("across", () =>
		matchPlacesAcross(others, query.where, query.departmentHint),
	);
	const markets = await Promise.all(
		others
			.filter((country) => across.has(country))
			.map(async (country) =>
				withTarget(country, {
					places: await likeliestPlaces(country, across.get(country) ?? [], query),
					where: query.where,
				}),
			),
	);
	const populations = markets.map(({ found }) => populationOf(found));
	const byPopulation = populations.every((population) => population !== null);
	const ranked = markets
		.map((market, order) => ({ market, order, population: populations[order] ?? 0 }))
		.sort(
			(a, b) =>
				ownNameRank(b.market) - ownNameRank(a.market) ||
				targetRank(b.market) - targetRank(a.market) ||
				(byPopulation ? b.population - a.population : 0) ||
				a.order - b.order,
		);
	return ranked[0]?.market ?? null;
}

/**
 * The page a search query names, if any: an RPPS number goes to its
 * practitioner page, a specialty in one place to its listing page, a specialty
 * alone to its hub. Applied by the proxy (a real 307 before anything renders)
 * and again by the page for client-side navigations.
 *
 * A search runs in the market of its page (`locale`), or the one the visitor chose in the form
 * (`chosen`, the `pays` parameter), whose format alone reads "Où ?" as a postcode (`query`, parsed
 * for that market). It stays there unless the place clearly belongs to another market
 * (`marketOfPlace`: "Bergen" is Norway's city, not a German Gemeinde; a place name that market
 * does not know, found elsewhere), in the visitor's language when that market offers it
 * (`marketLocaleFor`): "Qui ?" is carried over by kind of care (`translateSearchTerm`), to the
 * listing page of the place when there is one, else to its department's when that one lists
 * the care (`listingTargetOf`), else to that market's search with the place set (and the
 * listing, or the name typed).
 *
 * A country typed in "Où ?" (`@apercura/core/geo`) moves the search to that market when it is
 * open ("Autriche": its hub for the care asked, its search for a name, else its home); a country
 * not covered yet, or a city of one that no market knows ("Berlin"), stays on this page, whose
 * search says so and lists the open countries.
 *
 * Asked only for those who take new patients (`newPatients`), a search stays a search, in its
 * market: a hub or a listing page lists everyone.
 */
export async function searchRedirect(
	query: SearchQuery,
	page: number,
	locale: Locale,
	chosen: MarketCountry | null = null,
): Promise<SearchRedirect | null> {
	const here = marketOf(locale);
	const home = chosen ?? here;
	const where = typedWhere(query);
	const elsewhere = (
		country: MarketCountry,
		who: string | null,
		ou: string = where,
	): SearchRedirect => ({
		href: {
			pathname: "/recherche",
			query: {
				...(who ? { quoi: who } : {}),
				...(ou ? { ou } : {}),
				...(query.near ? { pres: `${query.near.lat},${query.near.lon}` } : {}),
				...(query.newPatients ? { nouveaux: "1" } : {}),
				...(page > 1 ? { page: String(page) } : {}),
			},
		},
		locale: marketLocaleFor(country, locale),
	});
	/** Whether the filter on new patients keeps a listing of `country` a search. */
	const filtered = (country: MarketCountry, listingSlug: string): boolean =>
		query.newPatients === true && holdsPatientList(country, listingSlug);
	/** "Qui ?" as the search page of `country` reads it: its listing's label, a name, or nothing. */
	const whoIn = (country: MarketCountry): string | null => {
		if (!query.who) return null;
		const term = translateSearchTerm(query.who, here, country);
		if (term?.kind === "listing") {
			return listingLabel(term.slug, marketLocaleFor(country, locale)) ?? query.who;
		}
		return term ? null : query.who;
	};

	// An RPPS number names a French practitioner only.
	if (query.rpps && home === "FR") {
		const slug = isValidRpps(query.rpps) ? await practitionerSlugByRpps(query.rpps) : null;
		if (slug) {
			return {
				href: { pathname: "/praticien/[slug]", params: { slug } },
				locale: marketLocaleFor("FR", locale),
			};
		}
		return home === here ? null : elsewhere(home, query.who);
	}
	// A later page or a search near the visitor: the chosen market's search lists them.
	if (page !== 1 || query.near) return home === here ? null : elsewhere(home, whoIn(home));

	const named = namedEuropeanPlace(query);
	// A pharmacy on duty asked in a market with a rota ("pharmacie de garde", "διημερεύοντα
	// φαρμακεία"): its pages of on-duty pharmacies, the place's when "Où ?" names one. Any other
	// market reads the query as before (its pharmacies' listing).
	if (query.who && isDutySearch(query.who) && dutyMarketOf(home)) {
		const target = await dutyTarget(home, query, named);
		if (target) return { href: target, locale: marketLocaleFor(home, locale) };
	}

	// "Où ?" names a country. An open market is searched there, from its hub or its home
	// ("Autriche", "UK"); any other country is said not to be covered yet, on this page.
	if (named?.kind === "country") {
		const country = named.country.code;
		if (!isOpenMarket(country)) return null;
		const term = query.who ? translateSearchTerm(query.who, here, country) : null;
		const target = marketLocaleFor(country, locale);
		if (
			term?.kind === "listing" &&
			!filtered(country, term.slug) &&
			(await listingHubExists(term.slug, country))
		) {
			return {
				href: { pathname: "/[specialite]", params: { specialite: term.slug } },
				locale: target,
			};
		}
		const who = whoIn(country);
		return who ? elsewhere(country, who, "") : { href: "/", locale: target };
	}

	if (!query.where && !query.postcode) {
		const term = query.who ? translateSearchTerm(query.who, here, home) : null;
		if (
			term?.kind === "listing" &&
			!filtered(home, term.slug) &&
			(await listingHubExists(term.slug, home))
		) {
			return {
				href: { pathname: "/[specialite]", params: { specialite: term.slug } },
				locale: marketLocaleFor(home, locale),
			};
		}
		return home === here ? null : elsewhere(home, whoIn(home));
	}

	// A postcode with a point is searched around it, in its market (#366): the places of care
	// nearest it, of the kind asked, never the listing page of the place it is in.
	if (
		query.postcode &&
		(await timed("postcode", () => postcodePoint(home, query.postcode ?? "")))
	) {
		return home === here ? null : elsewhere(home, whoIn(home));
	}

	const chosenPlace = await marketOfPlace(query, home, here, named);
	if (chosenPlace) {
		const { country, found, target, around } = chosenPlace;
		// The place's own listing page. A place that lists none of the care asked is never
		// silently widened to its department's page (#347): the search says it lists none there,
		// and offers the nearest places that do and the department's page.
		if (target && !around && !filtered(country, target.listingSlug)) {
			return { href: listingHref(target), locale: marketLocaleFor(country, locale) };
		}
		// The page's own market lists what it finds (homonyms, no listing page, a name, a place
		// with none of the care), under the name its places carry ("Roma" for "Rome").
		return country === here
			? null
			: elsewhere(
					country,
					whoIn(country),
					found.where === query.where ? where : typedWhere({ ...query, where: found.where }),
				);
	}
	// No market knows the place. A town of an area an open market's sources leave out
	// ("Kyrenia"): that market's search says the area is not covered (#347).
	const gap = query.postcode ? null : areaGapNamed(query.where);
	if (gap && gap.country !== here) {
		return elsewhere(gap.country, whoIn(gap.country));
	}
	// Else this page says so when it is a city of a country not covered yet ("Berlin"), else the
	// chosen market's search does.
	if (named?.kind === "city") {
		if (!isOpenMarket(named.country.code)) return null;
		// A city of an open market its places do not know yet ("Barcelona" before Spain's places
		// are imported): that market's search says so, never "not covered".
		const country = named.country.code;
		if (country !== here) return elsewhere(country, whoIn(country));
	}
	return home === here ? null : elsewhere(home, whoIn(home));
}
