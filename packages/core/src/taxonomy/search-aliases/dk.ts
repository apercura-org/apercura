import type { SearchAliasTable } from "./types";

/**
 * Denmark: everyday Danish words for a pharmacy ("apotek", plural "apoteker", "apoteket") and its
 * branches ("apoteksfilial", "filial"), with English and German lists for visitors who search in
 * those languages. The market lists places, not the people who work in them: a search for a
 * pharmacist (also "apoteker" in Danish) reads as a pharmacy. Hospitals, GPs, dentists,
 * physiotherapists, psychologists and care homes have no open national list yet (SOR,
 * docs/data-requests/dk-sor.md) and are not listed.
 */
export const DK_SEARCH_ALIASES = {
	da: {
		listings: {
			apoteker: [
				"apotek",
				"apoteket",
				"apoteker",
				"apotekerne",
				"apoteksfilial",
				"apoteksfilialer",
				"filial",
				"farmaceut",
				"farmakonom",
				"medicin",
				"receptmedicin",
				"recept",
				"håndkøbsmedicin",
				"døgnapotek",
				"vagtapotek",
			],
		},
		unlisted: [
			"læge",
			"praktiserende læge",
			"egen læge",
			"lægehus",
			"lægevagt",
			"speciallæge",
			"tandlæge",
			"tandklinik",
			"fysioterapeut",
			"fysioterapi",
			"kiropraktor",
			"psykolog",
			"psykiater",
			"jordemoder",
			"sygehus",
			"hospital",
			"skadestue",
			"akutmodtagelse",
			"plejehjem",
			"hjemmepleje",
			"sundhedsplejerske",
			"optiker",
			"fodterapeut",
			"diætist",
		],
	},
	en: {
		listings: {
			apoteker: ["pharmacy", "pharmacist", "chemist", "drugstore"],
		},
		unlisted: [
			"GP",
			"family doctor",
			"doctor",
			"hospital",
			"emergency",
			"dentist",
			"physiotherapist",
			"psychologist",
			"midwife",
		],
	},
	de: {
		listings: { apoteker: ["Apotheke", "Apotheker"] },
		unlisted: ["Hausarzt", "Zahnarzt", "Krankenhaus"],
	},
} as const satisfies SearchAliasTable;
