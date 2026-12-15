import { countryAdapter } from "@apercura/core/country";

/**
 * The time zone a place's civil days are read in, from its market and its region's code (a French
 * department, a Spanish province). A place without a known region takes its market's: an absence
 * must still start and end.
 */
export function scheduleTimeZone(country: string, regionCode: string | null): string {
	const adapter = countryAdapter(country);
	if (regionCode === null) return adapter.defaultTimeZone;
	try {
		return adapter.timeZoneOf(regionCode);
	} catch {
		return adapter.defaultTimeZone;
	}
}
