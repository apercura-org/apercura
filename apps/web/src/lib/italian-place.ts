import type { PlaceForms, PlaceRef } from "./place-ref";
import { isSwissCanton, isSwissDistrict, lowerFirst, swissDistrictNoun } from "./swiss-place";

/*
 * Italian joins a town to "a" and "di" ("a Roma", "di Roma"), with the d eufonica before an a
 * ("ad Aosta", `~/lib/euphony`), but a region to "in" and to "di" with its article ("in
 * Toscana", "della Toscana", "nel Lazio", "nelle Marche"). The Italian catalogs write "{placeAt}"
 * and "{placeOf}" for "a {place}" and "di {place}"; this module gives both forms:
 *
 * - Italy's regions by their ISTAT code (`IT_REGION_FORMS`): "in Valle d'Aosta", "nel Lazio",
 *   "nelle Marche", "dell’Emilia-Romagna";
 * - the provinces whose name is no town's (`IT_PROVINCE_FORMS`, by name: "nel Verbano-Cusio-Ossola",
 *   "nella provincia di Monza e della Brianza"); a province named after its chief town reads as
 *   the town ("a Roma", "ad Aosta");
 * - the towns whose name starts with an article that contracts (`IT_ARTICLE_TOWNS`: "alla
 *   Spezia", "all’Aquila");
 * - a Swiss canton as the Confederation's Italian texts name it (`CH_CANTON_FORMS`: "nel Cantone
 *   di Zurigo", "nel Cantone dei Grigioni", "nel Cantone Ticino"), a Swiss district by the noun
 *   its label starts with ("nel distretto di Lugano", "nel Bezirk Zürich", `~/lib/swiss-place`);
 * - the markets an Italian page names: "in Italia", "dell’Italia", "in Svizzera".
 *
 * A French department on France's Italian pages has no article data here: it reads as a town
 * ("a Puy-de-Dôme (63)"), as before.
 */

/** How a region joins "in" (`at`: `in`, `nel`, `nelle`) and "di" (`of`: its article with "di"). */
type ItalianRegionForm = {
	at: "in" | "nel" | "nella" | "nelle";
	of: "del" | "della" | "dell’" | "delle";
};

/** Italy's twenty regions by ISTAT code. */
export const IT_REGION_FORMS: Readonly<Record<string, ItalianRegionForm>> = {
	"01": { at: "in", of: "del" }, // Piemonte
	"02": { at: "in", of: "della" }, // Valle d'Aosta
	"03": { at: "in", of: "della" }, // Lombardia
	"04": { at: "in", of: "del" }, // Trentino-Alto Adige
	"05": { at: "in", of: "del" }, // Veneto
	"06": { at: "in", of: "del" }, // Friuli-Venezia Giulia
	"07": { at: "in", of: "della" }, // Liguria
	"08": { at: "in", of: "dell’" }, // Emilia-Romagna
	"09": { at: "in", of: "della" }, // Toscana
	"10": { at: "in", of: "dell’" }, // Umbria
	"11": { at: "nelle", of: "delle" }, // Marche
	"12": { at: "nel", of: "del" }, // Lazio
	"13": { at: "in", of: "dell’" }, // Abruzzo
	"14": { at: "in", of: "del" }, // Molise
	"15": { at: "in", of: "della" }, // Campania
	"16": { at: "in", of: "della" }, // Puglia
	"17": { at: "in", of: "della" }, // Basilicata
	"18": { at: "in", of: "della" }, // Calabria
	"19": { at: "in", of: "della" }, // Sicilia
	"20": { at: "in", of: "della" }, // Sardegna
};

/**
 * The provinces whose name is no town's, by the name the places import gives them (ISTAT's):
 * an area's name takes its article ("nel Medio Campidano"); a name made of several towns' takes
 * "provincia di", as the province's official name does ("nella provincia di Barletta-Andria-Trani").
 */
export const IT_PROVINCE_FORMS: Readonly<Record<string, ItalianRegionForm | "provincia">> = {
	"Verbano-Cusio-Ossola": { at: "nel", of: "del" },
	"Medio Campidano": { at: "nel", of: "del" },
	"Sulcis Iglesiente": { at: "nel", of: "del" },
	Ogliastra: { at: "in", of: "dell’" },
	"Monza e della Brianza": "provincia",
	"Barletta-Andria-Trani": "provincia",
	"Gallura Nord-Est Sardegna": "provincia",
};

/** Towns whose name starts with an article that contracts with "a" and "di". */
export const IT_ARTICLE_TOWNS: Readonly<Record<string, PlaceForms>> = {
	"La Spezia": { at: "alla Spezia", of: "della Spezia" },
	"L'Aquila": { at: "all’Aquila", of: "dell’Aquila" },
	"L’Aquila": { at: "all’Aquila", of: "dell’Aquila" },
};

/**
 * How the Confederation's Italian texts join "Cantone" to each canton's name, by its official
 * abbreviation: "di" ("Cantone di Zurigo"), "dei" ("Cantone dei Grigioni"), "del" ("Cantone del
 * Vallese", "del Giura") or nothing ("Cantone Ticino"). The page gives the name
 * (`localizedPlaceName`: "Zurigo", "Grigioni"), this table its article.
 */
export const CH_CANTON_FORMS: Readonly<Record<string, "di" | "dei" | "del" | "">> = {
	ZH: "di", // Zurigo
	BE: "di", // Berna
	LU: "di", // Lucerna
	UR: "di", // Uri
	SZ: "di", // Svitto
	OW: "di", // Obvaldo
	NW: "di", // Nidvaldo
	GL: "di", // Glarona
	ZG: "di", // Zugo
	FR: "di", // Friburgo
	SO: "di", // Soletta
	BS: "di", // Basilea Città
	BL: "di", // Basilea Campagna
	SH: "di", // Sciaffusa
	AR: "di", // Appenzello Esterno
	AI: "di", // Appenzello Interno
	SG: "di", // San Gallo
	GR: "dei", // Grigioni
	AG: "di", // Argovia
	TG: "di", // Turgovia
	TI: "", // Ticino
	VD: "di", // Vaud
	VS: "del", // Vallese
	NE: "di", // Neuchâtel
	GE: "di", // Ginevra
	JU: "del", // Giura
};

/** The article "di" takes before the markets an Italian page names: "dell’Italia". */
const COUNTRY_ARTICLES: Readonly<Record<string, "della" | "dell’">> = {
	IT: "dell’",
	CH: "della",
	FR: "della",
};

/** A word starting with an a, before which "a" takes its d eufonica. */
const STARTS_WITH_A = /^[aAàÀáÁâÂ]/u;

/** A word starting with a vowel, before which an article elides ("nell’Arrondissement"). */
const STARTS_WITH_VOWEL = /^[aeiouAEIOUàèéìòùÀÈÉÌÒÙ]/u;

const join = (article: string, label: string) =>
	article.endsWith("’") ? `${article}${label}` : `${article} ${label}`;

/** A town's forms: "a Roma", "ad Aosta", "di Roma". */
function town(label: string): PlaceForms {
	const article = IT_ARTICLE_TOWNS[label];
	if (article) return article;
	return { at: `${STARTS_WITH_A.test(label) ? "ad" : "a"} ${label}`, of: `di ${label}` };
}

function regionForms(label: string, form: ItalianRegionForm): PlaceForms {
	return { at: `${form.at} ${label}`, of: join(form.of, label) };
}

/** The forms of a Swiss district's label by its noun, or null for a label that names none. */
function swissDistrictForms(label: string): PlaceForms | null {
	const kind = swissDistrictNoun(label);
	if (!kind) return null;
	const text = kind.italian ? lowerFirst(label) : label;
	if (STARTS_WITH_VOWEL.test(text)) return { at: `nell’${text}`, of: `dell’${text}` };
	return kind.feminine
		? { at: `nella ${text}`, of: `della ${text}` }
		: { at: `nel ${text}`, of: `del ${text}` };
}

/** The "a" and "di" forms of a place as an Italian page displays it (`label`). */
export function italianPlaceForms(label: string, place?: PlaceRef | null): PlaceForms {
	if (!place) return town(label);
	if (place.kind === "country") {
		const article = COUNTRY_ARTICLES[place.code];
		return article ? { at: `in ${label}`, of: join(article, label) } : town(label);
	}
	if (isSwissCanton(place)) {
		const article = CH_CANTON_FORMS[place.code.toUpperCase()];
		if (article === undefined) return town(label);
		const name = article ? `Cantone ${article} ${label}` : `Cantone ${label}`;
		return { at: `nel ${name}`, of: `del ${name}` };
	}
	if (isSwissDistrict(place)) return swissDistrictForms(label) ?? town(label);
	if (place.country === "IT" && place.kind === "region") {
		const form = IT_REGION_FORMS[place.code];
		return form ? regionForms(label, form) : town(label);
	}
	if (place.country === "IT" && place.kind === "department") {
		const form = IT_PROVINCE_FORMS[label];
		if (form === "provincia") {
			return { at: `nella provincia di ${label}`, of: `della provincia di ${label}` };
		}
		if (form) return regionForms(label, form);
	}
	return town(label);
}
