/*
 * French joins a place to "à" and "de" by its article: "Pharmacie de garde à Le Mans" and "Les
 * pharmacies de Issoire" are wrong. The catalogs write the preposition with the place
 * ("{placeAt}", "{placeOf}"), and this module gives both forms from the place's label:
 *
 * - a commune whose name starts with an article contracts it, lower-cased: "Le Mans" → "au Mans",
 *   "du Mans"; "Les Sables-d'Olonne" → "aux Sables-d'Olonne", "des Sables-d'Olonne". "La" and "L’"
 *   never contract and keep their capital: "à La Rochelle", "de L’Isle-Adam";
 * - "de" elides before a vowel or a Y, accented capitals included: "d’Issoire", "d’Évreux",
 *   "d’Yssingeaux". Never before an H: an aspirated h keeps "de" ("de Haguenau", "du Havre"), and a
 *   name does not say whether its h is aspirated, so "de" stays rather than a guessed elision;
 * - a French department takes its article from `FR_DEPARTMENT_ARTICLES` ("dans le Puy-de-Dôme",
 *   "de l’Ain", "en Guadeloupe"), as its name, unlike a commune's, does not carry it;
 * - the markets a French catalog shows by name ("Pharmacies de garde en France") take "en".
 *
 * Any other place (a region, a Swiss canton or district) has no article data: it takes the
 * commune's rules, which only ever change an article written in the name or elide "de", so it
 * reads as before otherwise ("à Vaud").
 */

/** The two forms of a place in a French sentence: "à" (where) and "de" (of). */
export type FrenchPlaceForms = { at: string; of: string };

/** What a label names, when known: its market, kind of place and official code. */
export type FrenchPlaceRef = { country: string; kind: string; code: string };

/**
 * How a French department joins its preposition: `le`, `la`, `l’` or `les` ("dans le Nord",
 * "du Nord"), `en` for an overseas department named without its article ("en Guadeloupe", "de la
 * Guadeloupe"), `none` for a name that takes the commune's rules ("à Paris", "à Mayotte", "à La
 * Réunion", whose article is part of its name).
 */
export type DepartmentArticle = "le" | "la" | "l’" | "les" | "en" | "none";

/**
 * The article of every French department (INSEE code), and of the overseas collectivities the
 * places import lists as departments. Île de Clipperton (989) has none here: it takes the
 * commune's rules, as nobody practises there.
 */
export const FR_DEPARTMENT_ARTICLES: Readonly<Record<string, DepartmentArticle>> = {
	"01": "l’", // Ain
	"02": "l’", // Aisne
	"03": "l’", // Allier
	"04": "les", // Alpes-de-Haute-Provence
	"05": "les", // Hautes-Alpes
	"06": "les", // Alpes-Maritimes
	"07": "l’", // Ardèche
	"08": "les", // Ardennes
	"09": "l’", // Ariège
	"10": "l’", // Aube
	"11": "l’", // Aude
	"12": "l’", // Aveyron
	"13": "les", // Bouches-du-Rhône
	"14": "le", // Calvados
	"15": "le", // Cantal
	"16": "la", // Charente
	"17": "la", // Charente-Maritime
	"18": "le", // Cher
	"19": "la", // Corrèze
	"2A": "la", // Corse-du-Sud
	"2B": "la", // Haute-Corse
	"21": "la", // Côte-d'Or
	"22": "les", // Côtes-d'Armor
	"23": "la", // Creuse
	"24": "la", // Dordogne
	"25": "le", // Doubs
	"26": "la", // Drôme
	"27": "l’", // Eure
	"28": "l’", // Eure-et-Loir
	"29": "le", // Finistère
	"30": "le", // Gard
	"31": "la", // Haute-Garonne
	"32": "le", // Gers
	"33": "la", // Gironde
	"34": "l’", // Hérault
	"35": "l’", // Ille-et-Vilaine
	"36": "l’", // Indre
	"37": "l’", // Indre-et-Loire
	"38": "l’", // Isère
	"39": "le", // Jura
	"40": "les", // Landes
	"41": "le", // Loir-et-Cher
	"42": "la", // Loire
	"43": "la", // Haute-Loire
	"44": "la", // Loire-Atlantique
	"45": "le", // Loiret
	"46": "le", // Lot
	"47": "le", // Lot-et-Garonne
	"48": "la", // Lozère
	"49": "le", // Maine-et-Loire
	"50": "la", // Manche
	"51": "la", // Marne
	"52": "la", // Haute-Marne
	"53": "la", // Mayenne
	"54": "la", // Meurthe-et-Moselle
	"55": "la", // Meuse
	"56": "le", // Morbihan
	"57": "la", // Moselle
	"58": "la", // Nièvre
	"59": "le", // Nord
	"60": "l’", // Oise
	"61": "l’", // Orne
	"62": "le", // Pas-de-Calais
	"63": "le", // Puy-de-Dôme
	"64": "les", // Pyrénées-Atlantiques
	"65": "les", // Hautes-Pyrénées
	"66": "les", // Pyrénées-Orientales
	"67": "le", // Bas-Rhin
	"68": "le", // Haut-Rhin
	"69": "le", // Rhône
	"70": "la", // Haute-Saône
	"71": "la", // Saône-et-Loire
	"72": "la", // Sarthe
	"73": "la", // Savoie
	"74": "la", // Haute-Savoie
	"75": "none", // Paris
	"76": "la", // Seine-Maritime
	"77": "la", // Seine-et-Marne
	"78": "les", // Yvelines
	"79": "les", // Deux-Sèvres
	"80": "la", // Somme
	"81": "le", // Tarn
	"82": "le", // Tarn-et-Garonne
	"83": "le", // Var
	"84": "le", // Vaucluse
	"85": "la", // Vendée
	"86": "la", // Vienne
	"87": "la", // Haute-Vienne
	"88": "les", // Vosges
	"89": "l’", // Yonne
	"90": "le", // Territoire de Belfort
	"91": "l’", // Essonne
	"92": "les", // Hauts-de-Seine
	"93": "la", // Seine-Saint-Denis
	"94": "le", // Val-de-Marne
	"95": "le", // Val-d'Oise
	"971": "en", // Guadeloupe
	"972": "en", // Martinique
	"973": "en", // Guyane
	"974": "none", // La Réunion
	"975": "none", // Saint-Pierre-et-Miquelon
	"976": "none", // Mayotte
	"977": "none", // Saint-Barthélemy
	"978": "none", // Saint-Martin
	"984": "les", // Terres australes et antarctiques françaises
	"986": "none", // Wallis-et-Futuna
	"987": "en", // Polynésie française
	"988": "en", // Nouvelle-Calédonie
};

/**
 * The markets a French catalog names as a place (a market's hub: "Pharmacies de garde en
 * France"): France and the markets with French pages, Belgium and Switzerland, all feminine.
 */
const COUNTRIES_TAKING_EN: ReadonlySet<string> = new Set(["FR", "BE", "CH"]);

/**
 * A capital or small vowel or Y, accented ones included, before which "de" elides. Never H: see
 * the module's comment.
 */
const ELIDING = /^[AEIOUYÀÂÄÉÈÊËÎÏÔÖÙÛÜŒÆaeiouyàâäéèêëîïôöùûüœæ]/u;

/** A leading article that contracts with "à" and "de" ("Le Mans", "Les Abymes"). */
const CONTRACTING_ARTICLE = /^(les|le)\s+(?=\S)/iu;

/** "de" before `text`, elided before a vowel or a Y: "de Paris", "d’Issoire". */
function de(text: string): string {
	return ELIDING.test(text) ? `d’${text}` : `de ${text}`;
}

/** The forms of a commune's label (or of any place without article data). */
function communeForms(label: string): FrenchPlaceForms {
	const match = CONTRACTING_ARTICLE.exec(label);
	if (match) {
		const rest = label.slice(match[0].length);
		return match[1]?.toLowerCase() === "les"
			? { at: `aux ${rest}`, of: `des ${rest}` }
			: { at: `au ${rest}`, of: `du ${rest}` };
	}
	// "La Rochelle", "L’Isle-Adam": the article stays, capital and all.
	return { at: `à ${label}`, of: de(label) };
}

/** The forms of a French department's label from its article. */
function departmentForms(label: string, article: DepartmentArticle): FrenchPlaceForms {
	switch (article) {
		case "le":
			return { at: `dans le ${label}`, of: `du ${label}` };
		case "la":
			return { at: `dans la ${label}`, of: `de la ${label}` };
		case "l’":
			return { at: `dans l’${label}`, of: `de l’${label}` };
		case "les":
			return { at: `dans les ${label}`, of: `des ${label}` };
		case "en":
			return { at: `en ${label}`, of: `de la ${label}` };
		case "none":
			return communeForms(label);
	}
}

/**
 * The "à" and "de" forms of a place as a French page displays it (`label`, with its department's
 * code where it has one: "Puy-de-Dôme (63)", "Le Mans (72)"). `place` says what it names: a
 * French department takes its article ("dans le Puy-de-Dôme (63)"), a market "en"; without it,
 * or for any other place, the commune's rules ("au Mans (72)", "d’Issoire (63)").
 */
export function frenchPlaceForms(label: string, place?: FrenchPlaceRef | null): FrenchPlaceForms {
	if (place?.kind === "country" && COUNTRIES_TAKING_EN.has(place.code)) {
		return { at: `en ${label}`, of: de(label) };
	}
	if (place?.country === "FR" && place.kind === "department") {
		const article = FR_DEPARTMENT_ARTICLES[place.code.toUpperCase()];
		if (article) return departmentForms(label, article);
	}
	return communeForms(label);
}
