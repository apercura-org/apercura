import "server-only";

import { SK_LIST_REGIONS, SK_REGIONS } from "@apercura/core/country";
import type { MarketCountry } from "~/i18n/locales";
import { type AreaGap, areaGapOf } from "~/lib/area-gaps";
import {
	type CoverageArea,
	listAreas,
	mayHaveRegionalGap,
	type RegionalGap,
	regionalGap,
} from "~/lib/regional-gap";
import { getListingCoverage } from "./queries/hubs";
import type { PlaceSuggestion } from "./queries/search";

/**
 * Why the places of care listed near a postcode may all lie away from it (#366): the postcode is
 * in an area its market's sources leave out. The search still lists the nearest, and says so
 * first, as a search in a place says it finds none there (#347):
 *
 * - an area left out whatever is searched (`AreaGap`: the north of Cyprus, Åland) or some of whose
 *   places of care are on no list (Brussels);
 * - a kind of care listed only in some areas (`RegionalGap`: Germany's pharmacies in Thüringen and
 *   Brandenburg, Bratislava's pharmacies);
 * - a market whose every list is a region's (Slovakia's two regions' registers): any search
 *   outside them.
 */
export type NearGap = { kind: "area"; gap: AreaGap } | { kind: "regional"; gap: RegionalGap };

/** Markets whose every list is a region's, by region code: Slovakia's, whatever is searched. */
const REGIONAL_MARKETS: Readonly<
	Partial<Record<MarketCountry, { covered: readonly string[]; name: (code: string) => string }>>
> = {
	SK: {
		covered: [...new Set(Object.values(SK_LIST_REGIONS))],
		name: (code) => SK_REGIONS[code]?.name ?? code,
	},
};

/** The gap a search near a postcode in `place` falls in, for a kind of care or none. */
export async function nearGapOf(
	country: MarketCountry,
	place: PlaceSuggestion | null,
	listingSlug: string | null,
): Promise<NearGap | null> {
	if (!place) return null;
	const area = areaGapOf(country, place, listingSlug);
	if (area) return { kind: "area", gap: area };
	if (listingSlug && mayHaveRegionalGap(country)) {
		const coverage = await getListingCoverage(country, listingSlug);
		const gap = regionalGap(
			coverage.departments,
			place.departmentCode,
			listAreas(country, coverage.registries),
		);
		if (gap) return { kind: "regional", gap };
		return null;
	}
	const market = REGIONAL_MARKETS[country];
	if (!market || !place.regionCode || market.covered.includes(place.regionCode)) return null;
	const named = (code: string): CoverageArea => ({ code, name: market.name(code) });
	return {
		kind: "regional",
		gap: {
			area: named(place.regionCode),
			covered: market.covered.map(named).sort((a, b) => a.name.localeCompare(b.name)),
		},
	};
}
