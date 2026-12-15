import "server-only";

import type { SearchQuery } from "@apercura/core";
import { type EuropeanCountry, europeanPlaceOf } from "@apercura/core/geo";
import { holdsPatientList, publishesNewPatients } from "@apercura/core/new-patients";
import { type MarketCountry, marketOf } from "~/i18n/locales";
import type { Locale } from "~/i18n/routing";
import { type AreaGap, areaGapNamed, areaGapOf } from "~/lib/area-gaps";
import { resolveSearchTerm } from "~/lib/listing-index";
import { listAreas, mayHaveRegionalGap, type RegionalGap, regionalGap } from "~/lib/regional-gap";
import { whoFilter } from "~/lib/search-who";
import { type NearGap, nearGapOf } from "./near-gap";
import { getListingCoverage } from "./queries/hubs";
import { type PostcodePoint, postcodePoint } from "./queries/postcodes";
import {
	countNewPatientsStated,
	type EstablishmentResult,
	findEstablishments,
	listingAround,
	type PlaceSuggestion,
	type PractitionerSearch,
	practiceSitesNamed,
	type SearchResult,
	searchPractitioners,
	suggestPlaces,
} from "./queries/search";
import { isOpenMarket, namedEuropeanPlace, placesOfQuery } from "./search-redirect";

/** The establishments a name names, shown above the practitioners: the closest matches. */
export const ESTABLISHMENTS_SHOWN = 5;

/** The filter "takes new patients" of a list of results. */
export type NewPatientsFilter = {
	/** Whether the list keeps only those who take new patients. */
	on: boolean;
	/**
	 * How many practitioners of the search, filter aside, say whether they take new patients; null
	 * where a public list says it for them (Slovenia).
	 */
	stated: number | null;
};

export type SearchOutcome =
	| { kind: "start" }
	| { kind: "rpps_missing"; rpps: string }
	| { kind: "unknown_place"; candidates: PlaceSuggestion[] }
	| { kind: "ambiguous_place"; candidates: PlaceSuggestion[] }
	/**
	 * The practitioners found, the establishments a name names (first page only), and the name
	 * of the place searched, when one was.
	 */
	| {
			kind: "results";
			results: SearchResult[];
			hasNext: boolean;
			establishments: EstablishmentResult[];
			placeName: string | null;
			/** Null for the kinds of care that hold no list of patients (a pharmacy, a hospital). */
			newPatients: NewPatientsFilter | null;
			/**
			 * The search the list answers when it is not the one typed: the place "Qui ?" named,
			 * listed as "Où ?" would list it (its pages' links are that search's).
			 */
			listed?: SearchQuery;
			/**
			 * The postcode "Où ?" named, whose point the list is ordered from, nearest first
			 * (#366), and the area its market's sources leave out that it lies in, if any.
			 */
			postcode?: { point: PostcodePoint; gap: NearGap | null; listingSlug: string | null };
	  }
	/**
	 * "Qui ?" names care the market does not list: said so, with the directory to browse, and
	 * never practitioners whose name merely looks like the word (`whoFilter`).
	 */
	| { kind: "unlisted" }
	/**
	 * The care asked is listed in other areas of the market, not in the place's yet (pharmacies
	 * in München, where Germany lists those of Thüringen and Brandenburg): a gap, not a typo.
	 */
	| { kind: "regional_gap"; listingSlug: string; gap: RegionalGap }
	/**
	 * Nothing found in a place, said with what the directory knows of it (#347), never widened
	 * without a word: the care asked is listed around it (`around`: the nearest places that list
	 * it, and its department's page), or the place lies in an area its market's sources leave out
	 * (`gap`: the north of Cyprus, Åland, Brussels' non-Flemish places). `place` is null for a town
	 * of such an area the market has no place for ("Kyrenia"), named as typed (`where`).
	 */
	| {
			kind: "none_here";
			place: PlaceSuggestion | null;
			where: string;
			listingSlug: string | null;
			around: ListingAround | null;
			gap: AreaGap | null;
	  }
	/** The place is in a country Apercura does not cover yet ("Berlin", "Allemagne"). */
	| { kind: "not_covered"; country: EuropeanCountry };

/**
 * The practitioners of a search, and its filter on new patients where the kind asked holds a list
 * of patients (`listingSlug`, null for a name or a place alone): asked of any other kind, it is
 * ignored rather than answered with nobody.
 */
async function practitionersOf(
	query: SearchQuery,
	search: PractitionerSearch & { country: MarketCountry; page: number },
	listingSlug: string | null,
) {
	const filterable = holdsPatientList(search.country, listingSlug);
	const on = filterable && query.newPatients === true;
	const [found, stated] = await Promise.all([
		searchPractitioners({ ...search, newPatients: on }),
		filterable && !publishesNewPatients(search.country)
			? countNewPatientsStated({ ...search, nowMs: Date.now() })
			: null,
	]);
	return { ...found, newPatients: filterable ? { on, stated } : null };
}

export type ListingAround = NonNullable<Awaited<ReturnType<typeof listingAround>>>;

/**
 * What a search lists once no page answers it (`searchRedirect` found none): the search page's
 * rules, shared by the page (`/[locale]/recherche`) and the MCP server's `search_care`, so both
 * answer the same query the same way. The market searched is the locale's.
 */
export async function searchOutcome(
	query: SearchQuery,
	page: number,
	locale: Locale,
): Promise<SearchOutcome> {
	const country = marketOf(locale);
	if (query.rpps && country === "FR") return { kind: "rpps_missing", rpps: query.rpps };
	const term = query.who ? resolveSearchTerm(query.who, country) : null;
	const filter = whoFilter(query.who, term);
	// A postcode is a point, not a name (#366): the places of care nearest it, nearest first,
	// never the places that share it (Slovenia's 1000) nor the whole city around it.
	if (query.postcode && !query.near) {
		const point = await postcodePoint(country, query.postcode);
		if (point) return nearPostcode(query, point, term, filter, page, country);
	}
	const wantsPlace = Boolean((query.where || query.postcode) && !query.near);
	// A place of a country not covered yet: a country at once, a city once no market knows it.
	const named = wantsPlace ? namedEuropeanPlace(query) : null;
	const outside = named && !isOpenMarket(named.country.code) ? named : null;
	if (outside?.kind === "country") return { kind: "not_covered", country: outside.country };
	// A city of this market typed in another language ("Rome" on /it) is found by its own name.
	const places = wantsPlace ? (await placesOfQuery(country, query)).places : [];
	// A postcode several places share, without a point yet: the first of them (the largest), never
	// "which place?" (#366).
	const place = places.length === 1 || query.postcode ? (places[0] ?? null) : null;

	if (wantsPlace && places.length > 1 && !query.postcode) {
		return { kind: "ambiguous_place", candidates: places };
	}
	if (wantsPlace && places.length === 0) {
		if (outside) return { kind: "not_covered", country: outside.country };
		// The start of a postcode no place answers ("20"): the places of care nearest its codes,
		// when they lie together (Hamburg's 20…).
		const start = query.postcode ? null : await postcodePoint(country, query.where);
		if (start) return nearPostcode(query, start, term, filter, page, country);
		// A town of an area the market's sources leave out, which it has no place for ("Kyrenia").
		const gap = query.postcode ? null : areaGapNamed(query.where, country);
		if (gap) {
			return {
				kind: "none_here",
				place: null,
				where: query.where,
				listingSlug: term?.kind === "listing" ? term.slug : null,
				around: null,
				gap,
			};
		}
		return {
			kind: "unknown_place",
			candidates: await suggestPlaces(query.where || query.postcode || "", 5, country),
		};
	}
	if (!query.who && !place && !query.near) return { kind: "start" };
	// Care the market does not list: nobody, rather than names that look like the word.
	if (filter === null) return { kind: "unlisted" };

	const listingSlug = term?.kind === "listing" ? term.slug : null;
	// Only those who take new patients: nobody found means nobody who says so, never that the place
	// lists none of the care, and an establishment named states nothing of the kind.
	const onlyNewPatients = query.newPatients === true && holdsPatientList(country, listingSlug);
	// A name also finds the establishments it names ("Hôpital Lariboisière"), above the
	// practitioners, on the first page; near the visitor, the list is by distance only.
	const byName =
		"name" in filter && page === 1 && !query.near && !onlyNewPatients ? filter.name : null;
	// A place of care without a page of its own, named as an establishment ("Zdravstveni dom
	// Tolmin", "ZD Ljubljana"): the practitioners who work there, rather than names (#288).
	const siteIds =
		"name" in filter
			? await practiceSitesNamed({
					query: filter.name,
					country,
					...(place ? { placeId: place.id } : {}),
				})
			: [];
	const [found, establishments] = await Promise.all([
		practitionersOf(
			query,
			{
				country,
				...(siteIds.length > 0 ? { siteIds } : filter),
				...(place ? { placeId: place.id, placeKind: place.kind } : {}),
				...(query.near ? { near: query.near } : {}),
				page,
			},
			listingSlug,
		),
		byName
			? findEstablishments({
					query: byName,
					country,
					...(place ? { placeId: place.id } : {}),
					limit: ESTABLISHMENTS_SHOWN,
				})
			: [],
	]);
	// "Qui ?" alone named a place of a country not covered yet, and nobody bears that name.
	if (
		found.results.length === 0 &&
		establishments.length === 0 &&
		page === 1 &&
		query.who &&
		!place &&
		!query.near
	) {
		const typed = europeanPlaceOf(query.who);
		if (typed && !isOpenMarket(typed.country.code)) {
			return { kind: "not_covered", country: typed.country };
		}
		// "Qui ?" alone named one place of this market and nobody bears that name ("Scuol"): its
		// places of care, as "Où ?" would have listed them (#288).
		const named = (await placesOfQuery(country, { who: "", where: query.who })).places;
		const town = named.length === 1 ? named[0] : undefined;
		if (town) {
			const inTown = await practitionersOf(
				query,
				{ country, placeId: town.id, placeKind: town.kind, page },
				null,
			);
			if (inTown.results.length > 0) {
				return {
					kind: "results",
					...inTown,
					establishments: [],
					placeName: town.name,
					listed: {
						who: "",
						where: query.who,
						...(onlyNewPatients ? { newPatients: true as const } : {}),
					},
				};
			}
		}
	}
	// A kind of care the market lists only in some areas, searched outside them (no
	// establishment named either). Never in a market of one national source (Finland).
	if (
		found.results.length === 0 &&
		establishments.length === 0 &&
		page === 1 &&
		place &&
		!onlyNewPatients &&
		term?.kind === "listing" &&
		mayHaveRegionalGap(country)
	) {
		const coverage = await getListingCoverage(country, term.slug);
		const gap = regionalGap(
			coverage.departments,
			place.departmentCode,
			listAreas(country, coverage.registries),
		);
		if (gap) return { kind: "regional_gap", listingSlug: term.slug, gap };
	}
	// Nothing in the place: the nearest places that list the care asked, or the area its market
	// does not cover, rather than an empty list or a silent widening to the department (#347).
	if (
		found.results.length === 0 &&
		establishments.length === 0 &&
		page === 1 &&
		place &&
		!query.near &&
		!onlyNewPatients
	) {
		const gap = areaGapOf(country, place, listingSlug);
		const around = listingSlug ? await listingAround(listingSlug, place, country) : null;
		if (gap || around) {
			return { kind: "none_here", place, where: place.name, listingSlug, around, gap };
		}
	}
	// A French establishment of FINESS+ (#323) named above is not repeated among the results.
	const shown = new Set(establishments.map((establishment) => establishment.slug));
	const results = found.results.filter((result) => !shown.has(result.slug));
	return {
		kind: "results",
		...found,
		results,
		establishments,
		placeName: place?.name ?? null,
	};
}

/**
 * The places of care nearest a postcode's point, nearest first, with what "Qui ?" asks (#366):
 * a kind, a name or the places of care it names, or anyone. On the first page, the area its
 * market's sources leave out that the postcode lies in, if any (`nearGapOf`): the list then says
 * so before the nearest it has.
 */
async function nearPostcode(
	query: SearchQuery,
	point: PostcodePoint,
	term: ReturnType<typeof resolveSearchTerm>,
	filter: ReturnType<typeof whoFilter>,
	page: number,
	country: MarketCountry,
): Promise<SearchOutcome> {
	if (filter === null) return { kind: "unlisted" };
	const listingSlug = term?.kind === "listing" ? term.slug : null;
	const siteIds = "name" in filter ? await practiceSitesNamed({ query: filter.name, country }) : [];
	const [found, gap] = await Promise.all([
		practitionersOf(
			query,
			{
				country,
				...(siteIds.length > 0 ? { siteIds } : filter),
				near: { lat: point.lat, lon: point.lon },
				page,
			},
			listingSlug,
		),
		page === 1 ? nearGapOf(country, point.place, listingSlug) : null,
	]);
	return {
		kind: "results",
		...found,
		establishments: [],
		placeName: null,
		postcode: { point, gap, listingSlug },
	};
}
