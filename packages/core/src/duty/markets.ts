/**
 * The markets whose pharmacies on duty Apercura shows, one entry each: the market's rota (its
 * `RegistrySource` with `provides: ["duty"]`, imported every hour by `etl:duty`), the time zone
 * its pages print hours in, and what links to its pages of on-duty pharmacies. A market without
 * an entry has no such pages (they answer 404) and its searches for a pharmacy on duty go to its
 * pharmacies' listing, as before.
 *
 * Adding a rota (Madrid, Navarra, Friuli Venezia Giulia…) is one entry here once its import is in
 * `packages/etl/src/duty/sources.ts`, plus the route segment of the market's language in
 * `apps/web/src/i18n/routing.ts` when it is not already Spanish's, Italian's or another listed
 * one's (`farmacias-de-guardia`, `farmacie-di-turno`).
 */
import { CY_PHARMACY } from "../taxonomy/cy";
import { CY_DUTY_TIME_ZONE } from "./cy";

export type DutyMarket = {
	/** The rotas of the market (`RegistrySource.id`, `directory.pharmacy_duty.source`). */
	readonly sources: readonly string[];
	/** The time zone of the market's hours: days and times are printed in it. */
	readonly timeZone: string;
	/** Profession codes of the pages a rota names: a pharmacy's page shows its own duty. */
	readonly pharmacyProfessions: readonly string[];
	/** Listing slugs of the market's pharmacies, whose pages link to the pharmacies on duty. */
	readonly pharmacyListings: readonly string[];
	/** The numbers to call in an emergency, printed beside the rota (the first is 112). */
	readonly emergencyNumbers: readonly string[];
};

export const DUTY_MARKETS: Readonly<Record<string, DutyMarket>> = {
	CY: {
		sources: ["cy-diimereyonta"],
		timeZone: CY_DUTY_TIME_ZONE,
		pharmacyProfessions: [CY_PHARMACY],
		pharmacyListings: ["farmakeia"],
		// 112, and 199, the national emergency number Cyprus keeps beside it.
		emergencyNumbers: ["112", "199"],
	},
};

/** The market's duty settings, or null for a market without a rota. */
export function dutyMarketOf(country: string): DutyMarket | null {
	return DUTY_MARKETS[country.toUpperCase()] ?? null;
}

/** Whether a page of the market's profession `professionCode` can be on a rota. */
export function isDutyPharmacy(country: string, professionCode: string): boolean {
	return dutyMarketOf(country)?.pharmacyProfessions.includes(professionCode) ?? false;
}

/** Whether a listing of the market is one of its pharmacies' (`DutyMarket.pharmacyListings`). */
export function isDutyPharmacyListing(country: string, listingSlug: string): boolean {
	return dutyMarketOf(country)?.pharmacyListings.includes(listingSlug) ?? false;
}
