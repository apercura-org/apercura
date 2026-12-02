import { AT_SEARCH_ALIASES } from "./at";
import { BE_SEARCH_ALIASES } from "./be";
import { CH_SEARCH_ALIASES } from "./ch";
import { CY_SEARCH_ALIASES } from "./cy";
import { CZ_SEARCH_ALIASES } from "./cz";
import { DE_SEARCH_ALIASES } from "./de";
import { DK_SEARCH_ALIASES } from "./dk";
import { EE_SEARCH_ALIASES } from "./ee";
import { ES_SEARCH_ALIASES } from "./es";
import { FI_SEARCH_ALIASES } from "./fi";
import { FR_SEARCH_ALIASES } from "./fr";
import { GB_SEARCH_ALIASES } from "./gb";
import { HR_SEARCH_ALIASES } from "./hr";
import { IE_SEARCH_ALIASES } from "./ie";
import { IS_SEARCH_ALIASES } from "./is";
import { IT_SEARCH_ALIASES } from "./it";
import { LT_SEARCH_ALIASES } from "./lt";
import { LV_SEARCH_ALIASES } from "./lv";
import { MT_SEARCH_ALIASES } from "./mt";
import { NL_SEARCH_ALIASES } from "./nl";
import { NO_SEARCH_ALIASES } from "./no";
import { PL_SEARCH_ALIASES } from "./pl";
import { SE_SEARCH_ALIASES } from "./se";
import { SI_SEARCH_ALIASES } from "./si";
import { SK_SEARCH_ALIASES } from "./sk";
import type { SearchAliasTable } from "./types";

export * from "./types";
export {
	AT_SEARCH_ALIASES,
	BE_SEARCH_ALIASES,
	CH_SEARCH_ALIASES,
	CY_SEARCH_ALIASES,
	CZ_SEARCH_ALIASES,
	DE_SEARCH_ALIASES,
	DK_SEARCH_ALIASES,
	EE_SEARCH_ALIASES,
	ES_SEARCH_ALIASES,
	FI_SEARCH_ALIASES,
	FR_SEARCH_ALIASES,
	GB_SEARCH_ALIASES,
	HR_SEARCH_ALIASES,
	IE_SEARCH_ALIASES,
	IS_SEARCH_ALIASES,
	IT_SEARCH_ALIASES,
	LT_SEARCH_ALIASES,
	LV_SEARCH_ALIASES,
	MT_SEARCH_ALIASES,
	NL_SEARCH_ALIASES,
	NO_SEARCH_ALIASES,
	PL_SEARCH_ALIASES,
	SE_SEARCH_ALIASES,
	SI_SEARCH_ALIASES,
	SK_SEARCH_ALIASES,
};

/** The search aliases of each open market. */
export const SEARCH_ALIASES: Readonly<
	Record<
		| "FR"
		| "AT"
		| "GB"
		| "CZ"
		| "ES"
		| "IT"
		| "DE"
		| "CH"
		| "EE"
		| "PL"
		| "NO"
		| "IE"
		| "FI"
		| "LT"
		| "SI"
		| "HR"
		| "CY"
		| "LV"
		| "SE"
		| "MT"
		| "NL"
		| "BE"
		| "DK"
		| "SK"
		| "IS",
		SearchAliasTable
	>
> = {
	FR: FR_SEARCH_ALIASES,
	AT: AT_SEARCH_ALIASES,
	GB: GB_SEARCH_ALIASES,
	CZ: CZ_SEARCH_ALIASES,
	ES: ES_SEARCH_ALIASES,
	IT: IT_SEARCH_ALIASES,
	DE: DE_SEARCH_ALIASES,
	CH: CH_SEARCH_ALIASES,
	EE: EE_SEARCH_ALIASES,
	PL: PL_SEARCH_ALIASES,
	NO: NO_SEARCH_ALIASES,
	IE: IE_SEARCH_ALIASES,
	FI: FI_SEARCH_ALIASES,
	LT: LT_SEARCH_ALIASES,
	SI: SI_SEARCH_ALIASES,
	HR: HR_SEARCH_ALIASES,
	CY: CY_SEARCH_ALIASES,
	LV: LV_SEARCH_ALIASES,
	SE: SE_SEARCH_ALIASES,
	MT: MT_SEARCH_ALIASES,
	NL: NL_SEARCH_ALIASES,
	DK: DK_SEARCH_ALIASES,
	BE: BE_SEARCH_ALIASES,
	SK: SK_SEARCH_ALIASES,
	IS: IS_SEARCH_ALIASES,
};
