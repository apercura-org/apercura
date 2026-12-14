/**
 * The pages of on-duty pharmacies of every market, and what each place's page is.
 *
 * - A place a rota Apercura reads covers (`DUTY_MARKETS`: Cyprus, Spain's and Italy's covered
 *   provinces) has the live page: who is on duty now and over the next days.
 * - A place of a market with pharmacy pages (`CARE_KINDS.pharmacy`) has the guide page: it says
 *   that Apercura does not receive the area's rota, then the official channels to ask
 *   (`DUTY_INFO`), the pharmacies an authority designates, the place's pharmacies and the rules of
 *   the night.
 * - A market without pharmacy pages (Austria, Belgium, Finland, Lithuania, Poland, Slovenia) has
 *   only its own page, the hub: no page below it.
 *
 * Every market has its hub: how duty works there, its official channels and its emergency numbers.
 */
import { type CareMarket, listingOfCareKind } from "../taxonomy/care-kinds";
import type { DutyMarketInfo } from "./channels";
import { dutyMarketOf, isDutyCovered, isDutyPharmacyListing } from "./markets";
import { BE_DUTY_INFO } from "./registry-be";
import { CH_DUTY_INFO } from "./registry-ch";
import { CY_DUTY_INFO } from "./registry-cy";
import { CZ_DUTY_INFO } from "./registry-cz";
import { AT_DUTY_INFO, DE_DUTY_INFO } from "./registry-de";
import { DK_DUTY_INFO } from "./registry-dk";
import { EE_DUTY_INFO } from "./registry-ee";
import { ES_DUTY_INFO } from "./registry-es";
import { FI_DUTY_INFO } from "./registry-fi";
import { FR_DUTY_INFO } from "./registry-fr";
import { GB_DUTY_INFO } from "./registry-gb";
import { HR_DUTY_INFO } from "./registry-hr";
import { IE_DUTY_INFO } from "./registry-ie";
import { IS_DUTY_INFO } from "./registry-is";
import { IT_DUTY_INFO } from "./registry-it";
import { LT_DUTY_INFO } from "./registry-lt";
import { LV_DUTY_INFO } from "./registry-lv";
import { MT_DUTY_INFO } from "./registry-mt";
import { NL_DUTY_INFO } from "./registry-nl";
import { NO_DUTY_INFO } from "./registry-no";
import { PL_DUTY_INFO } from "./registry-pl";
import { SE_DUTY_INFO } from "./registry-se";
import { SI_DUTY_INFO } from "./registry-si";
import { SK_DUTY_INFO } from "./registry-sk";

/** Every market's facts, by ISO 3166-1 alpha-2 code. */
export const DUTY_INFO: Readonly<Record<CareMarket, DutyMarketInfo>> = {
	FR: FR_DUTY_INFO,
	AT: AT_DUTY_INFO,
	GB: GB_DUTY_INFO,
	CZ: CZ_DUTY_INFO,
	ES: ES_DUTY_INFO,
	IT: IT_DUTY_INFO,
	DE: DE_DUTY_INFO,
	CH: CH_DUTY_INFO,
	EE: EE_DUTY_INFO,
	PL: PL_DUTY_INFO,
	NO: NO_DUTY_INFO,
	IE: IE_DUTY_INFO,
	FI: FI_DUTY_INFO,
	LT: LT_DUTY_INFO,
	SI: SI_DUTY_INFO,
	CY: CY_DUTY_INFO,
	LV: LV_DUTY_INFO,
	SE: SE_DUTY_INFO,
	MT: MT_DUTY_INFO,
	HR: HR_DUTY_INFO,
	NL: NL_DUTY_INFO,
	BE: BE_DUTY_INFO,
	DK: DK_DUTY_INFO,
	SK: SK_DUTY_INFO,
	IS: IS_DUTY_INFO,
};

/** The market's facts, or null for a country that is not a market. */
export function dutyInfoOf(country: string): DutyMarketInfo | null {
	return DUTY_INFO[country.toUpperCase() as CareMarket] ?? null;
}

/** The listing of the market's pharmacies (`CARE_KINDS.pharmacy`), or null where it has none. */
export function dutyPharmacyListingOf(country: string): string | null {
	const market = country.toUpperCase() as CareMarket;
	if (!(market in DUTY_INFO)) return null;
	return listingOfCareKind("pharmacy", market);
}

/** What a place's page of on-duty pharmacies is: the live rota, the guide, or none. */
export type DutyPlaceLevel = "live" | "guide";

/**
 * The page a place of the market has, by its department's code: the live rota where one covers
 * it, the guide where the market has pharmacy pages, null where it has none (the market's hub
 * only).
 */
export function dutyPlaceLevel(
	country: string,
	departmentCode: string | null | undefined,
): DutyPlaceLevel | null {
	if (isDutyCovered(country, departmentCode)) return "live";
	if (dutyPharmacyListingOf(country)) return "guide";
	return null;
}

/** Whether the market has pages below its hub (a rota, or pharmacy pages). */
export function hasDutyPlacePages(country: string): boolean {
	return dutyMarketOf(country) !== null || dutyPharmacyListingOf(country) !== null;
}

/**
 * Whether a listing of the market is one of its pharmacies' (`isDutyPharmacyListing`, or the
 * market's pharmacy listing): its pages link to the pharmacies on duty of their place.
 */
export function isDutyListing(country: string, listingSlug: string): boolean {
	return (
		isDutyPharmacyListing(country, listingSlug) || dutyPharmacyListingOf(country) === listingSlug
	);
}
