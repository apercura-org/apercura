import type { SearchAliasTable } from "./types";

/**
 * The Netherlands: everyday Dutch words for the kinds of place the market lists ("apotheek",
 * "ziekenhuis", "polikliniek"), in their usual forms (`apotheken`, `ziekenhuizen`), with English
 * and French lists for visitors who search in those languages. The market lists places, not the
 * people who work in them: a search for a pharmacist reads as a pharmacy. GPs, dentists,
 * physiotherapists, psychologists, midwives and care homes have no open national list and are not
 * listed (docs/data-requests/nl-big-register.md).
 */
export const NL_SEARCH_ALIASES = {
	nl: {
		listings: {
			ziekenhuis: [
				"ziekenhuis",
				"ziekenhuizen",
				"algemeen ziekenhuis",
				"academisch ziekenhuis",
				"academisch medisch centrum",
				"universitair medisch centrum",
				"UMC",
				"medisch centrum",
				"kinderziekenhuis",
				"spoedeisende hulp",
				"spoedeisendehulp",
				"SEH",
				"eerste hulp",
				"gasthuis",
				"kliniek",
			],
			buitenpolikliniek: [
				"buitenpolikliniek",
				"buitenpoli",
				"polikliniek",
				"poli",
				"poliklinieken",
				"specialist",
				"medisch specialist",
			],
			apotheek: [
				"apotheek",
				"apotheken",
				"apotheker",
				"apothekers",
				"ziekenhuisapotheek",
				"poliklinische apotheek",
				"dienstapotheek",
				"avondapotheek",
				"nachtapotheek",
				"medicijnen",
				"geneesmiddelen",
			],
		},
		unlisted: [
			"huisarts",
			"huisartsenpost",
			"huisartsenpraktijk",
			"tandarts",
			"mondhygiënist",
			"fysiotherapeut",
			"fysiotherapie",
			"psycholoog",
			"psychiater",
			"verloskundige",
			"kraamzorg",
			"verpleeghuis",
			"verzorgingshuis",
			"thuiszorg",
			"consultatiebureau",
			"diëtist",
			"logopedist",
			"opticien",
		],
	},
	en: {
		listings: {
			ziekenhuis: ["hospital", "A&E", "emergency department", "children's hospital"],
			buitenpolikliniek: ["outpatient clinic", "outpatients"],
			apotheek: ["pharmacy", "pharmacist", "chemist"],
		},
		unlisted: ["GP", "family doctor", "dentist", "physiotherapist", "psychologist", "midwife"],
	},
	fr: {
		listings: {
			ziekenhuis: ["hôpital", "urgences", "CHU"],
			buitenpolikliniek: ["consultations externes", "polyclinique"],
			apotheek: ["pharmacie", "pharmacien"],
		},
		unlisted: ["médecin généraliste", "dentiste", "kinésithérapeute", "psychologue"],
	},
} as const satisfies SearchAliasTable;
