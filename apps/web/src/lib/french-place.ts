import type { PlaceForms, PlaceRef } from "./place-ref";
import { isSwissCanton, isSwissDistrict, lowerFirst, swissDistrictNoun } from "./swiss-place";

/*
 * French joins a place to "à" and "de" by its article: "Pharmacie de garde à Le Mans" and "Les
 * pharmacies de Issoire" are wrong. The catalogs write the preposition with the place
 * ("{placeAt}", "{placeOf}"), and this module gives both forms from the place's label:
 *
 * - a commune whose name starts with an article contracts it, lower-cased: "Le Mans" → "au Mans",
 *   "du Mans"; "Les Sables-d'Olonne" → "aux Sables-d'Olonne", "des Sables-d'Olonne". "La" and "L’"
 *   never contract and keep their capital: "à La Rochelle", "de L’Isle-Adam";
 * - "de" elides before a vowel or a Y, accented capitals included: "d’Issoire", "d’Évreux",
 *   "d’Yssingeaux". Before an H only for the communes of `MUTE_H_COMMUNES`, whose own town hall
 *   writes the elision ("Ville d’Hyères"): most h of place names are aspirated ("de Haguenau",
 *   "du Havre", "Ville de Houilles"), and a name does not say which it is, so "de" stays rather
 *   than a guessed elision;
 * - a French department takes its article from `FR_DEPARTMENT_ARTICLES` ("dans le Puy-de-Dôme",
 *   "de l’Ain", "en Guadeloupe"), as its name, unlike a commune's, does not carry it;
 * - a Swiss canton reads as the Confederation's French texts name it, "canton" and its article
 *   included (`CH_CANTON_ARTICLES`: "dans le canton de Vaud", "du canton du Valais", "du canton
 *   des Grisons"), and a Swiss district by the noun its label starts with ("dans le district de
 *   Lausanne", "du Bezirk Zürich", `~/lib/swiss-place`);
 * - the markets a French catalog shows by name ("Pharmacies de garde en France") take "en".
 *
 * Any other place (a French region, a Belgian province outside its phrase, a Swiss district whose
 * label names no kind of district) has no article data: it takes the commune's rules, which only
 * ever change an article written in the name or elide "de".
 */

/** The two forms of a place in a French sentence: "à" (where) and "de" (of). */
export type FrenchPlaceForms = PlaceForms;

/** What a label names, when known: its market, kind of place and official code. */
export type FrenchPlaceRef = PlaceRef;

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
 * How the Confederation's French texts join "canton" to each canton's name, by its official
 * abbreviation (the region code of the Swiss market): "de" ("le canton de Vaud"), "du" ("le
 * canton du Valais"), "des" ("le canton des Grisons") or "d’" ("le canton d’Argovie"). The page
 * gives the name (`localizedPlaceName`: "Vaud", "Valais", "Grisons"), this table its article.
 */
export const CH_CANTON_ARTICLES: Readonly<Record<string, "de" | "du" | "des" | "d’">> = {
	ZH: "de", // Zurich
	BE: "de", // Berne
	LU: "de", // Lucerne
	UR: "d’", // Uri
	SZ: "de", // Schwytz
	OW: "d’", // Obwald
	NW: "de", // Nidwald
	GL: "de", // Glaris
	ZG: "de", // Zoug
	FR: "de", // Fribourg
	SO: "de", // Soleure
	BS: "de", // Bâle-Ville
	BL: "de", // Bâle-Campagne
	SH: "de", // Schaffhouse
	AR: "d’", // Appenzell Rhodes-Extérieures
	AI: "d’", // Appenzell Rhodes-Intérieures
	SG: "de", // Saint-Gall
	GR: "des", // Grisons
	AG: "d’", // Argovie
	TG: "de", // Thurgovie
	TI: "du", // Tessin
	VD: "de", // Vaud
	VS: "du", // Valais
	NE: "de", // Neuchâtel
	GE: "de", // Genève
	JU: "du", // Jura
};

/**
 * Communes whose h is mute, so "de" elides before it ("d’Hyères", "d’Hendaye"): only those whose
 * own website writes the elision in its name ("Ville d’…", "Mairie d’…"), each with that source.
 * A commune with a department code matches its label with that code only ("Héricourt (70)": the
 * Héricourt of Pas-de-Calais is another commune), and its bare name. Every other h keeps "de".
 * Checked and left out, as their town hall writes "de": Houilles ("ville de Houilles",
 * https://www.ville-houilles.fr), Honfleur ("Mairie de Honfleur", https://www.ville-honfleur.com),
 * Harnes, Hem; and Herblay-sur-Seine, Hagondange, Hellemmes, whose sites write neither or both.
 */
export const MUTE_H_COMMUNES: readonly { name: string; department: string }[] = [
	// "Ville d'Hyères les Palmiers" (title and logo): https://www.hyeres.fr
	{ name: "Hyères", department: "83" },
	// "Ville d'Hendaye", "Mairie d'Hendaye": https://www.hendaye.fr
	{ name: "Hendaye", department: "64" },
	// "Ville d'Hérouville": https://www.herouville.net
	{ name: "Hérouville-Saint-Clair", department: "14" },
	// "Ville d'Hénin-Beaumont" (title): https://www.henin-beaumont.fr/site/
	{ name: "Hénin-Beaumont", department: "62" },
	// "Ville d'Hazebrouck" (title): https://www.ville-hazebrouck.fr
	{ name: "Hazebrouck", department: "59" },
	// "Site officiel de la ville d'Haubourdin" (title): https://www.haubourdin.fr
	{ name: "Haubourdin", department: "59" },
	// "Ville d'Halluin": https://www.halluin.fr
	{ name: "Halluin", department: "59" },
	// "Ville d'Héricourt" (title), "Mairie d’Héricourt": https://www.hericourt.com
	{ name: "Héricourt", department: "70" },
	// "ville d'Hennebont": https://www.hennebont.bzh
	{ name: "Hennebont", department: "56" },
	// "ville d'Hirson", "Mairie d'Hirson": https://www.ville-hirson.fr
	{ name: "Hirson", department: "02" },
];

/** The labels of `MUTE_H_COMMUNES`: each name alone and with its department ("Hyères (83)"). */
const MUTE_H_LABELS: ReadonlySet<string> = new Set(
	MUTE_H_COMMUNES.flatMap(({ name, department }) => [name, `${name} (${department})`]),
);

/**
 * The markets a French catalog names as a place (a market's hub: "Pharmacies de garde en
 * France"): France and the markets with French pages, Belgium and Switzerland, all feminine.
 */
const COUNTRIES_TAKING_EN: ReadonlySet<string> = new Set(["FR", "BE", "CH"]);

/**
 * A capital or small vowel or Y, accented ones included, before which "de" elides. An H only for
 * `MUTE_H_COMMUNES`: see the module's comment.
 */
const ELIDING = /^[AEIOUYÀÂÄÉÈÊËÎÏÔÖÙÛÜŒÆaeiouyàâäéèêëîïôöùûüœæ]/u;

/** A leading article that contracts with "à" and "de" ("Le Mans", "Les Abymes"). */
const CONTRACTING_ARTICLE = /^(les|le)\s+(?=\S)/iu;

/** "de" before `text`, elided before a vowel, a Y or a mute h: "de Paris", "d’Issoire", "d’Hyères". */
function de(text: string): string {
	return ELIDING.test(text) || MUTE_H_LABELS.has(text) ? `d’${text}` : `de ${text}`;
}

/** The forms of a Swiss canton: "dans le canton de Vaud", "du canton du Valais". */
function cantonForms(label: string, code: string): FrenchPlaceForms | null {
	const article = CH_CANTON_ARTICLES[code.toUpperCase()];
	if (!article) return null;
	const name = article === "d’" ? `d’${label}` : `${article} ${label}`;
	return { at: `dans le canton ${name}`, of: `du canton ${name}` };
}

/**
 * The forms of a Swiss district by the noun its label starts with: a French noun in lower case
 * ("dans le district de Lausanne", "de l’arrondissement administratif Jura bernois"), another
 * language's as written, masculine but for "Region" ("dans le Bezirk Zürich", "dans la Region
 * Albula").
 */
function districtForms(label: string): FrenchPlaceForms | null {
	const kind = swissDistrictNoun(label);
	if (!kind) return null;
	const text = kind.french ? lowerFirst(label) : label;
	if (ELIDING.test(text)) return { at: `dans l’${text}`, of: `de l’${text}` };
	return kind.feminine
		? { at: `dans la ${text}`, of: `de la ${text}` }
		: { at: `dans le ${text}`, of: `du ${text}` };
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
 * French department takes its article ("dans le Puy-de-Dôme (63)"), a Swiss canton or district
 * its noun's ("dans le canton de Vaud", "dans le district de Lausanne"), a market "en"; without
 * it, or for any other place, the commune's rules ("au Mans (72)", "d’Issoire (63)").
 */
export function frenchPlaceForms(label: string, place?: FrenchPlaceRef | null): FrenchPlaceForms {
	if (place?.kind === "country" && COUNTRIES_TAKING_EN.has(place.code)) {
		return { at: `en ${label}`, of: de(label) };
	}
	if (place?.country === "FR" && place.kind === "department") {
		const article = FR_DEPARTMENT_ARTICLES[place.code.toUpperCase()];
		if (article) return departmentForms(label, article);
	}
	if (place && isSwissCanton(place)) return cantonForms(label, place.code) ?? communeForms(label);
	if (isSwissDistrict(place)) return districtForms(label) ?? communeForms(label);
	return communeForms(label);
}
