import type { SearchAliasTable } from "./types";

/**
 * Iceland: everyday Icelandic words for the kinds of place the market lists ("apótek",
 * "lyfjaútibú", "læknastöð"), in their usual forms (`apótekið`, `lyfjabúðir`, `læknastofa`), with
 * English and French lists for visitors who search in those languages. The market lists places,
 * not the people who work in them: a search for a pharmacist reads as a pharmacy. Hospitals,
 * health centres (heilsugæslustöðvar), GPs, dentists, physiotherapists and psychologists have no
 * open national list and are not listed.
 */
export const IS_SEARCH_ALIASES = {
	is: {
		listings: {
			lyfjabudir: [
				"apótek",
				"apótekið",
				"lyfjabúð",
				"lyfjabúðir",
				"lyfsala",
				"lyfjaverslun",
				"lyfjafræðingur",
				"lyf",
				"lyfseðill",
				"netapótek",
			],
			lyfjautibu: ["lyfjaútibú", "útibú", "lyfjaafgreiðsla"],
			heilsugaeslustodvar: ["heilsugæsla", "heilsugæslustöð", "heilsugæslustöðvar"],
			laeknastodvar: [
				"læknastöð",
				"læknastöðvar",
				"læknastofa",
				"læknastofur",
				"læknasetur",
				"læknavakt",
				"klíník",
				"sérfræðilæknir",
				"skurðstofa",
			],
		},
		unlisted: [
			"sjúkrahús",
			"spítali",
			"Landspítali",
			"bráðamóttaka",
			"heimilislæknir",
			"tannlæknir",
			"sjúkraþjálfari",
			"sjúkraþjálfun",
			"sálfræðingur",
			"geðlæknir",
			"ljósmóðir",
			"hjúkrunarheimili",
			"sjóntækjafræðingur",
		],
	},
	en: {
		listings: {
			lyfjabudir: ["pharmacy", "pharmacist", "chemist", "drugstore"],
			lyfjautibu: ["pharmacy branch", "pharmacy outlet"],
			heilsugaeslustodvar: ["health centre", "health center", "primary care centre"],
			laeknastodvar: ["medical centre", "medical center", "clinic", "private clinic"],
		},
		unlisted: [
			"hospital",
			"A&E",
			"GP",
			"family doctor",
			"dentist",
			"physiotherapist",
			"psychologist",
		],
	},
	fr: {
		listings: {
			lyfjabudir: ["pharmacie", "pharmacien"],
			lyfjautibu: ["antenne de pharmacie", "succursale de pharmacie"],
			laeknastodvar: ["centre médical", "clinique"],
		},
		unlisted: ["hôpital", "urgences", "médecin généraliste", "dentiste", "kinésithérapeute"],
	},
} as const satisfies SearchAliasTable;
