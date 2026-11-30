import type { SearchAliasTable } from "./types";

/**
 * Croatia: everyday words for the four kinds of contracted doctor ("liječnik", "obiteljski
 * liječnik", "zubar", "pedijatar"), with their feminine, plural and inflected forms, which
 * Croatian builds rather than ending in "s". Care the insurer's doctor lists do not cover
 * (hospitals, pharmacies, emergency services, specialists) reads as "not listed here yet". A
 * short English list helps visitors who search in English.
 */
export const HR_SEARCH_ALIASES = {
	hr: {
		listings: {
			"obiteljska-medicina": [
				"liječnik",
				"liječnica",
				"liječnici",
				"liječnika",
				"obiteljski liječnik",
				"obiteljska liječnica",
				"obiteljski liječnici",
				"obiteljskog liječnika",
				"liječnik opće medicine",
				"liječnica opće medicine",
				"doktor opće medicine",
				"doktorica opće medicine",
				"opća medicina",
				"obiteljska medicina",
				"opća praksa",
				"obiteljski doktor",
				"izabrani liječnik",
				"ambulanta opće medicine",
				"ordinacija opće medicine",
				"doktor",
				"doktorica",
				"doktora",
			],
			pedijatrija: [
				"pedijatar",
				"pedijatrica",
				"pedijatri",
				"pedijatra",
				"dječji liječnik",
				"dječja liječnica",
				"dječji doktor",
				"liječnik za djecu",
				"doktor za djecu",
				"dječji dispanzer",
				"pedijatrijska ambulanta",
			],
			ginekologija: [
				"ginekolog",
				"ginekologinja",
				"ginekolozi",
				"ginekologa",
				"ginekološka ordinacija",
				"ginekološka ambulanta",
				"zdravstvena zaštita žena",
				"izabrani ginekolog",
			],
			"dentalna-medicina": [
				"zubar",
				"zubarica",
				"zubari",
				"zubara",
				"stomatolog",
				"stomatologinja",
				"stomatolozi",
				"stomatologa",
				"stomatologija",
				"doktor dentalne medicine",
				"doktorica dentalne medicine",
				"stomatološka ordinacija",
				"zubna ordinacija",
				"zubna ambulanta",
				"dentist",
			],
		},
		unlisted: [
			"bolnica",
			"hitna",
			"hitna pomoć",
			"ljekarna",
			"ljekarnik",
			"dežurna ljekarna",
			"optičar",
			"laboratorij",
			"specijalist",
			"poliklinika",
		],
	},
	en: {
		listings: {
			"obiteljska-medicina": ["GP", "general practitioner", "family doctor", "doctor"],
			pedijatrija: ["paediatrician", "pediatrician", "children's doctor"],
			ginekologija: ["gynaecologist", "gynecologist"],
			"dentalna-medicina": ["dentist", "dental"],
		},
		unlisted: ["hospital", "pharmacy"],
	},
} as const satisfies SearchAliasTable;
