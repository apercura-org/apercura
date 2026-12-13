/**
 * The markets whose pharmacies on duty Apercura shows, one entry each: the market's rota (its
 * `RegistrySource` with `provides: ["duty"]`, imported every hour by `etl:duty`), the time zone
 * its pages print hours in, and what links to its pages of on-duty pharmacies. A market without
 * an entry has no such pages (they answer 404) and its searches for a pharmacy on duty go to its
 * pharmacies' listing, as before.
 *
 * Adding a rota is one entry here once its import is in
 * `packages/etl/src/duty/sources.ts`, plus the route segment of the market's language in
 * `apps/web/src/i18n/routing.ts` when it is not already Spanish's, Italian's or another listed
 * one's (`farmacias-de-guardia`, `farmacie-di-turno`).
 */
import { CY_PHARMACY } from "../taxonomy/cy";
import { ES_PHARMACY } from "../taxonomy/es";
import { IT_PHARMACY } from "../taxonomy/it";
import { CY_DUTY_TIME_ZONE } from "./cy";
import { ES_DUTY_SOURCES, ES_DUTY_TIME_ZONE } from "./es";
import { IT_DUTY_SOURCES, IT_DUTY_TIME_ZONE } from "./it";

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
	/**
	 * The departments (codes) the rotas cover, when they cover only part of the market (Spain's
	 * cities and provinces); absent when they cover all of it. The pages of a department outside
	 * them answer 404, nothing links to them, and a search for a pharmacy on duty there reads as
	 * before.
	 */
	readonly departments?: readonly string[];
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
	ES: {
		sources: Object.keys(ES_DUTY_SOURCES),
		timeZone: ES_DUTY_TIME_ZONE,
		pharmacyProfessions: [ES_PHARMACY],
		pharmacyListings: ["farmacias"],
		emergencyNumbers: ["112"],
		departments: [...new Set(Object.values(ES_DUTY_SOURCES))],
	},
	IT: {
		sources: Object.keys(IT_DUTY_SOURCES),
		timeZone: IT_DUTY_TIME_ZONE,
		pharmacyProfessions: [IT_PHARMACY],
		pharmacyListings: ["farmacie"],
		// 112, and 118, the medical emergency number, which still answers everywhere.
		emergencyNumbers: ["112", "118"],
		departments: [...new Set(Object.values(IT_DUTY_SOURCES).flat())],
	},
};

/** The market's duty settings, or null for a market without a rota. */
export function dutyMarketOf(country: string): DutyMarket | null {
	return DUTY_MARKETS[country.toUpperCase()] ?? null;
}

/**
 * Whether the market's rotas cover the department `departmentCode` (a market without a list of
 * departments covers them all); false in a market without a rota.
 */
export function isDutyCovered(country: string, departmentCode: string | null | undefined): boolean {
	const market = dutyMarketOf(country);
	if (!market) return false;
	if (!market.departments) return true;
	return departmentCode !== null && departmentCode !== undefined
		? market.departments.includes(departmentCode)
		: false;
}

/** Whether a page of the market's profession `professionCode` can be on a rota. */
export function isDutyPharmacy(country: string, professionCode: string): boolean {
	return dutyMarketOf(country)?.pharmacyProfessions.includes(professionCode) ?? false;
}

/** Whether a listing of the market is one of its pharmacies' (`DutyMarket.pharmacyListings`). */
export function isDutyPharmacyListing(country: string, listingSlug: string): boolean {
	return dutyMarketOf(country)?.pharmacyListings.includes(listingSlug) ?? false;
}
