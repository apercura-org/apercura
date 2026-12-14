import { FR_DEPARTMENT_ARTICLES } from "./french-place";
import type { PlaceForms, PlaceRef } from "./place-ref";
import { isSwissCanton, isSwissDistrict, swissDistrictNoun } from "./swiss-place";

/*
 * German joins a place to "in" (where) and "von" (of) without an article for a town, a Land or a
 * country ("in München", "in Tirol", "von Bayern"), and with its article, contracted with the
 * preposition, for a name that takes one: "im Saarland", "in der Steiermark", "in der Schweiz",
 * "im Landkreis München", "in der Region Hannover". The German catalogs write "{placeAt}" and
 * "{placeOf}" for "in {place}" and "von {place}"; this module gives both forms:
 *
 * - a Kreis by its label: a label that names a Kreis ("Landkreis München", "Kreis Unna",
 *   "Rhein-Sieg-Kreis", "Hochsauerlandkreis", "Märkischer Kreis") or the Regionalverband
 *   Saarbrücken is masculine ("im Landkreis München", "im Märkischen Kreis"); the Region Hannover
 *   and the Städteregion Aachen feminine ("in der Region Hannover"). A kreisfreie Stadt is a town;
 * - the Länder (`DE_STATE_ARTICLES`: only the Saarland takes one) and the Austrian Bundesländer
 *   (`AT_STATE_ARTICLES`: only the Steiermark) by their official code;
 * - a Swiss canton with "Kanton", as Swiss German names it ("im Kanton Zürich": the canton,
 *   not its chief town), a Swiss district by the noun its label starts with ("im Bezirk Zürich",
 *   "im Wahlkreis St. Gallen", "in der Region Albula", `~/lib/swiss-place`);
 * - a French department, on France's German pages, with "Département" ("im Département
 *   Puy-de-Dôme (63)"), as German names them; Paris and the overseas collectivities that are no
 *   department keep the town's form;
 * - the markets German pages name (`COUNTRY_ARTICLES`: "in der Schweiz"; "in Deutschland",
 *   "in Österreich", "in Frankreich" take none).
 */

/** The article a German place name takes: masculine or neuter (`im`, `vom`), or feminine. */
type GermanArticle = "dem" | "der";

/** The Länder that take an article, by their official code (AGS): only the Saarland. */
export const DE_STATE_ARTICLES: Readonly<Record<string, GermanArticle>> = {
	"10": "dem", // das Saarland
};

/** The Bundesländer that take an article, by their Statistik Austria number: the Steiermark. */
export const AT_STATE_ARTICLES: Readonly<Record<string, GermanArticle>> = {
	"6": "der", // die Steiermark
};

/** The markets a German page names that take an article: die Schweiz. */
const COUNTRY_ARTICLES: Readonly<Record<string, GermanArticle>> = { CH: "der" };

/**
 * The French department codes that are no department: the overseas collectivities the places
 * import lists with the departments (Saint-Pierre-et-Miquelon, Saint-Barthélemy…), whose name
 * takes the town's form, as Paris's does.
 */
const FR_NOT_DEPARTMENTS: ReadonlySet<string> = new Set([
	"75",
	"975",
	"977",
	"978",
	"984",
	"986",
	"987",
	"988",
	"989",
]);

/** A town's forms: "in München", "von München". */
const town = (label: string): PlaceForms => ({ at: `in ${label}`, of: `von ${label}` });

/** The forms of a name with its article: "im Saarland", "vom Saarland", "in der Steiermark". */
function withArticle(label: string, article: GermanArticle): PlaceForms {
	return article === "dem"
		? { at: `im ${label}`, of: `vom ${label}` }
		: { at: `in der ${label}`, of: `von der ${label}` };
}

/** A label that names a Kreis: "Landkreis München", "Kreis Unna", "Rhein-Sieg-Kreis". */
const KREIS = /^\S*kreis\b|kreis$/iu;

/** A Kreis's feminine names: the Region Hannover, the Städteregion Aachen. */
const FEMININE_KREIS = /^(?:Region|Städteregion) /u;

/** A Kreis's masculine names that name no Kreis: the Regionalverband Saarbrücken. */
const MASCULINE_KREIS = /^Regionalverband /u;

/** The forms of a German Kreis's label, or null for a kreisfreie Stadt (a town). */
function kreisForms(label: string): PlaceForms | null {
	if (FEMININE_KREIS.test(label)) return withArticle(label, "der");
	if (!KREIS.test(label) && !MASCULINE_KREIS.test(label)) return null;
	// An adjective before "Kreis" takes the dative's ending: "im Märkischen Kreis".
	return withArticle(label.replace(/er Kreis$/u, "en Kreis"), "dem");
}

/** The forms of a Swiss district's label by its noun, or null for a label that names none. */
function swissDistrictForms(label: string): PlaceForms | null {
	const kind = swissDistrictNoun(label);
	if (!kind) return null;
	return withArticle(label, kind.feminine ? "der" : "dem");
}

/** The "in" and "von" forms of a place as a German page displays it (`label`). */
export function germanPlaceForms(label: string, place?: PlaceRef | null): PlaceForms {
	if (!place) return town(label);
	if (place.kind === "country") {
		const article = COUNTRY_ARTICLES[place.code];
		return article ? withArticle(label, article) : town(label);
	}
	if (isSwissCanton(place)) return withArticle(`Kanton ${label}`, "dem");
	if (isSwissDistrict(place)) return swissDistrictForms(label) ?? town(label);
	if (place.country === "DE") {
		if (place.kind === "region") {
			const article = DE_STATE_ARTICLES[place.code];
			return article ? withArticle(label, article) : town(label);
		}
		if (place.kind === "department") return kreisForms(label) ?? town(label);
	}
	if (place.country === "AT" && place.kind === "department") {
		const article = AT_STATE_ARTICLES[place.code];
		return article ? withArticle(label, article) : town(label);
	}
	if (place.country === "FR" && place.kind === "department") {
		const code = place.code.toUpperCase();
		if (FR_DEPARTMENT_ARTICLES[code] && !FR_NOT_DEPARTMENTS.has(code)) {
			return withArticle(`Département ${label}`, "dem");
		}
	}
	return town(label);
}
