import { englishPlaceForms } from "./english-place";
import { frenchPlaceForms } from "./french-place";
import { germanPlaceForms } from "./german-place";
import { italianPlaceForms } from "./italian-place";
import type { PlaceForms, PlaceRef } from "./place-ref";

/*
 * The place forms of each language whose catalogs write the preposition with the place
 * ("{placeAt}", "{placeOf}"), because the preposition or its article depends on the place: French
 * ("au Mans", "dans le canton de Vaud"), Italian ("in Toscana", "nelle Marche"), German ("im
 * Saarland", "in der Steiermark") and English ("in the North East", "on the Isle of Wight").
 * Every other language's catalogs write the place bare, as a label ("Apteki – Kraków") or after
 * a preposition that never changes ("en", "i", "in" in Dutch): there both forms are the label.
 */

/** The languages with place forms, and the function that gives them. */
const FORMS_BY_LANGUAGE: Readonly<
	Record<string, (label: string, place?: PlaceRef | null) => PlaceForms>
> = {
	fr: frenchPlaceForms,
	it: italianPlaceForms,
	de: germanPlaceForms,
	en: englishPlaceForms,
};

/** The languages whose catalogs write `{placeAt}` and `{placeOf}` for a place with its preposition. */
export const PLACE_FORM_LANGUAGES: readonly string[] = Object.keys(FORMS_BY_LANGUAGE);

/**
 * A place's forms in a catalog's `language` (`CATALOG_LANGUAGES`): `at` with its preposition of
 * place ("au Mans", "in Toscana", "im Landkreis München", "in the North East") and `of` with its
 * preposition of belonging ("du Mans", "della Toscana", "vom Landkreis München", "of the North
 * East"). In a language without place forms, both are the label.
 */
export function placeForms(language: string, label: string, place?: PlaceRef | null): PlaceForms {
	const forms = FORMS_BY_LANGUAGE[language];
	return forms ? forms(label, place) : { at: label, of: label };
}
