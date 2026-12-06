import { austria } from "./at";
import { belgium } from "./be";
import { switzerland } from "./ch";
import { cyprus } from "./cy";
import { czechia } from "./cz";
import { germany } from "./de";
import { denmark } from "./dk";
import { estonia } from "./ee";
import { spain } from "./es";
import { finland } from "./fi";
import { france } from "./fr";
import { unitedKingdom } from "./gb";
import { croatia } from "./hr";
import { ireland } from "./ie";

export {
	IS_API_URLS,
	IS_DISCLAIMER_PAGE,
	IS_MEDICAL_CENTRES_PAGE,
	IS_MERGED_MUNICIPALITIES,
	IS_MUNICIPALITIES,
	IS_PERMISSION,
	IS_PHARMACIES_PAGE,
	IS_POST_TOWN_NOMINATIVES,
	IS_REGIONS,
	IS_SCHEME_IDS,
	iceland,
	isMunicipalityOf,
	isPostTownNominative,
	isRegionOfMunicipality,
} from "./is";

import { iceland } from "./is";
import { italy } from "./it";
import { lithuania } from "./lt";
import { latvia } from "./lv";
import { malta } from "./mt";
import { netherlands } from "./nl";
import { norway } from "./no";
import { poland } from "./pl";
import { sweden } from "./se";
import { slovenia } from "./si";
import { slovakia } from "./sk";
import type { CountryAdapter, CountryCode } from "./types";

export { AT_STATES, austria, VIENNA_CODE } from "./at";
export {
	BE_BRUSSELS_MUNICIPALITIES,
	BE_GERMAN_MUNICIPALITIES,
	BE_PROVINCE_NAMES,
	BE_PROVINCES,
	BE_SCHEME_IDS,
	belgium,
	beMunicipalityName,
	beProvinceOfGeonames,
} from "./be";
export {
	CH_ATTRIBUTION_DATE,
	CH_CANTON_NAMES,
	CH_CANTONS,
	CH_HOSPITAL_FIGURES_YEAR,
	CH_LIST_CANTONS,
	chCantonOfNumber,
	swissRegistriesForYear,
	switzerland,
} from "./ch";
export {
	CY_DISTRICTS,
	CY_PHARMACY_EDITION,
	CY_SCHEME_IDS,
	CY_STATE_LISTS_DATE,
	cyprus,
} from "./cy";
export { CZ_REGIONS, czechia, PRAGUE_CODE, PRAGUE_DISTRICT_CODE } from "./cz";
export {
	DE_BERLIN_PHARMACIES_AS_OF,
	DE_CARE_HOME_STATES,
	DE_HOSPICE_STATES,
	DE_LIST_STATES,
	DE_PHARMACY_STATES,
	DE_SCHEME_IDS,
	DE_STATES,
	DESTATIS_AS_OF,
	DESTATIS_REPORTING_YEAR,
	DESTATIS_YEAR,
	deOsmObject,
	germany,
} from "./de";
export {
	DK_COPYRIGHT_PAGE,
	DK_MUNICIPALITIES,
	DK_PERMISSION,
	DK_PHARMACIES_PAGE,
	DK_REGIONS,
	DK_SCHEME_IDS,
	denmark,
	dkRegionOfGeonames,
} from "./dk";
export { EE_COUNTIES, EE_PLACES_DATE, EE_SCHEME_IDS, estonia } from "./ee";
export { ES_COMMUNITIES, ES_PROVINCE_COMMUNITIES, spain } from "./es";
export { FI_COUNTIES, FI_PLACES_YEAR, FI_SCHEME_IDS, finland, HELSINKI_CODE } from "./fi";
export { FR_COG_PASSAGE_DATE, FR_COG_PASSAGE_URL, france } from "./fr";
export { GB_LONDON_REGION, GB_NATIONS, GB_REGIONS, gbNationOf, unitedKingdom } from "./gb";
export {
	croatia,
	HR_COUNTIES,
	HR_DOCTOR_LIST_IDS,
	HR_FACILITY_LIST_IDS,
	HR_LIST_IDS,
	HR_STREET_SOURCE_IDS,
	type HrListId,
	HZZO_LISTS_PAGE,
} from "./hr";
export {
	IE_CENSUS_YEAR,
	IE_COUNTIES,
	IE_HSE_ATLAS_DATE,
	IE_PROVINCES,
	ieCountyOfName,
	ireland,
} from "./ie";
export {
	ISTAT_BOUNDARIES_YEAR,
	IT_HOSPITAL_BEDS_YEAR,
	IT_REGIONS,
	italy,
	itRegionOfMinistryCode,
} from "./it";
export { LT_CITY_MUNICIPALITIES, LT_COUNTIES, lithuania } from "./lt";
export {
	LV_DEPARTMENT_REGIONS,
	LV_REGIONS,
	LV_SCHEME_IDS,
	LV_STATE_CITIES,
	latvia,
	lvRegionOf,
	RIGA_CODE,
} from "./lv";
export {
	MT_DISTRICTS,
	MT_LOCALITIES,
	MT_REGIONS,
	MT_SCHEME_IDS,
	type MtLocality,
	malta,
	mtDistrictOf,
	mtLocalityOfName,
	mtRegionOf,
} from "./mt";
export {
	NL_HOSPITALS_AS_OF,
	NL_PLACES_YEAR,
	NL_PROVINCES,
	NL_SCHEME_IDS,
	netherlands,
	nlProvinceOfCode,
} from "./nl";
export { NO_COUNTIES, NO_SCHEME_IDS, norway, OSLO_MUNICIPALITY } from "./no";
export {
	PL_OBTAINED_AT,
	PL_PRODUCED_AT,
	PL_TERC_AS_OF,
	PL_VOIVODESHIPS,
	poland,
	WARSAW_CODE,
} from "./pl";
export {
	GOTLAND_MUNICIPALITY,
	SE_COUNTIES,
	SE_HEALTH_CENTRE_COUNTIES,
	SE_SCHEME_IDS,
	SE_VGR_COUNTY,
	seCountyOfName,
	sweden,
} from "./se";
export { SI_LIST_IDS, SI_LOCATIONS_ID, SI_REGIONS, type SiListId, slovenia } from "./si";
export {
	SK_BBSK_PORTAL,
	SK_COVERED_REGIONS,
	SK_LIST_REGIONS,
	SK_REGIONS,
	SK_SCHEME_IDS,
	SK_TTSK_FACILITIES_AS_OF,
	SK_TTSK_PHARMACIES_AS_OF,
	SK_TTSK_PORTAL,
	skRegionOfDistrict,
	slovakia,
} from "./sk";
export * from "./types";

/**
 * Adapters of the markets the code supports: France, Austria, the United Kingdom, Czechia, Spain,
 * Italy, Germany, Switzerland, Poland, Estonia, Ireland, Norway, Finland, Lithuania, Slovenia, Latvia, Sweden, Malta, Croatia, the Netherlands, Belgium, Denmark, Slovakia and Iceland.
 */
export const COUNTRY_ADAPTERS: Readonly<Partial<Record<CountryCode, CountryAdapter>>> = {
	FR: france,
	AT: austria,
	GB: unitedKingdom,
	CZ: czechia,
	ES: spain,
	IT: italy,
	DE: germany,
	CH: switzerland,
	EE: estonia,
	PL: poland,
	NO: norway,
	IE: ireland,
	FI: finland,
	LT: lithuania,
	SI: slovenia,
	CY: cyprus,
	LV: latvia,
	SE: sweden,
	MT: malta,
	HR: croatia,
	NL: netherlands,
	BE: belgium,
	DK: denmark,
	SK: slovakia,
	IS: iceland,
};

/** The adapter of a market, or an error naming a country the code does not support yet. */
export function countryAdapter(code: string): CountryAdapter {
	const adapter = COUNTRY_ADAPTERS[code as CountryCode];
	if (!adapter) throw new RangeError(`No country adapter for "${code}"`);
	return adapter;
}

/** The adapter whose pages live under a path segment (`fr`, `at`, `gb`, `cz`, `es`, `it`, `de`, `ch`, `pl`, `ee`, `no`, `ie`, `lt`, `si`, `cy`, `lv`, `se`, `mt`, `hr`, `nl`, `be`, `sk`, `dk`, `is`), or undefined. */
export function adapterOfSegment(segment: string): CountryAdapter | undefined {
	return Object.values(COUNTRY_ADAPTERS).find((adapter) => adapter?.segment === segment);
}
