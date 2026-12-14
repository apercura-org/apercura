import "server-only";

import { parseSearchQuery } from "@apercura/core";
import type { Locale, MarketCountry } from "~/i18n/locales";
import { placeHint, placeName } from "~/lib/places";
import { resolvePlace } from "~/server/queries/places";
import { type PlaceSuggestion, suggestPlaces } from "~/server/queries/search";
import type { PlaceRef } from "~/server/queries/types";
import { placesOfQuery } from "~/server/search-redirect";

/*
 * A place named in a tool's input, read as the search's "Where?" reads it (`placesOfQuery`: its
 * name, a postcode, a department hint, another language's name of a city), then resolved to the
 * place and department of its pages as the pages resolve their slugs (`resolvePlace`).
 */

export type PlaceLookup =
	| {
			kind: "found";
			department: PlaceRef;
			/** The commune or arrondissement; null for a department or a region. */
			place: PlaceRef | null;
			isCity: boolean;
	  }
	| { kind: "ambiguous"; candidates: PlaceSuggestion[] }
	| { kind: "unknown"; candidates: PlaceSuggestion[] };

/** At most this many candidates are returned for a name several places bear. */
const CANDIDATES = 10;

export async function lookupPlace(
	market: MarketCountry,
	text: string,
	placeId?: number,
): Promise<PlaceLookup> {
	const query = parseSearchQuery(
		{ quoi: "", ou: text, lieu: placeId ? String(placeId) : null },
		market,
	);
	const { places } = await placesOfQuery(market, query);
	if (places.length === 0) {
		return { kind: "unknown", candidates: await suggestPlaces(text, 5, market) };
	}
	if (places.length > 1 && !query.postcode) {
		return { kind: "ambiguous", candidates: places.slice(0, CANDIDATES) };
	}
	const found = places[0] as PlaceSuggestion;
	const isArea = found.kind === "department" || found.kind === "region";
	const departmentSlug = isArea ? found.slug : found.departmentSlug;
	if (!departmentSlug) return { kind: "unknown", candidates: [] };
	let resolution = await resolvePlace(market, departmentSlug, isArea ? null : found.slug);
	if (resolution.kind === "moved") {
		resolution = await resolvePlace(market, resolution.departmentSlug, resolution.placeSlug);
	}
	if (resolution.kind !== "found") return { kind: "unknown", candidates: [] };
	return {
		kind: "found",
		department: resolution.department,
		place: resolution.place,
		isCity: resolution.isCity,
	};
}

/** A candidate place as a tool returns it: its id (`place_id`), name and area. */
export function candidateOf(place: PlaceSuggestion, market: MarketCountry, locale: Locale) {
	return {
		placeId: place.id,
		name: placeName(place, locale),
		area: placeHint(place, market, locale) || null,
		kind: place.kind,
	};
}

/** The sentence a tool answers with when a place is unknown or ambiguous. */
export function placeProblem(lookup: Exclude<PlaceLookup, { kind: "found" }>): string {
	return lookup.kind === "ambiguous"
		? "Several places bear this name. Call the tool again with the place_id of the one meant."
		: "No place of this market bears this name. Check the spelling, or try a postcode or a larger place.";
}
