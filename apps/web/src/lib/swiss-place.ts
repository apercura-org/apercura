/*
 * A Swiss district's label says what kind of district it is, in the language of its canton:
 * "Bezirk Zürich", "District de Lausanne", "Distretto di Lugano", "Verwaltungskreis Thun",
 * "Wahlkreis St. Gallen", "Region Albula", "Arrondissement administratif Jura bernois", and for a
 * canton without districts "Kanton Zug" or "Canton de Genève" (the Federal Statistical Office's
 * names). A sentence takes such a label with the article of that noun ("dans le district de
 * Lausanne", "im Bezirk Zürich", "nel distretto di Lugano"), as it does a common noun, not a
 * town's preposition ("à District de Lausanne", "in Bezirk Zürich"). The label keeps the
 * language it is written in: each language's pages give it the article its own grammar gives
 * that noun.
 */

/** The noun a Swiss district's label starts with, and how each language's pages treat it. */
export type SwissDistrictNoun = {
	/** The noun as the label writes it ("District", "Bezirk"). */
	noun: string;
	/** Its gender for an article: feminine for "Region", masculine (or neuter) for every other. */
	feminine: boolean;
	/** A French noun a French sentence writes in lower case ("dans le district de Lausanne"). */
	french: boolean;
	/** An Italian noun an Italian sentence writes in lower case ("nel distretto di Lugano"). */
	italian: boolean;
};

/** The nouns the districts' labels start with (the Federal Statistical Office's names). */
const SWISS_DISTRICT_NOUNS: readonly SwissDistrictNoun[] = [
	{ noun: "Arrondissement", feminine: false, french: true, italian: false },
	{ noun: "Bezirk", feminine: false, french: false, italian: false },
	{ noun: "Canton", feminine: false, french: true, italian: false },
	{ noun: "District", feminine: false, french: true, italian: false },
	{ noun: "Distretto", feminine: false, french: false, italian: true },
	{ noun: "Kanton", feminine: false, french: false, italian: false },
	{ noun: "Region", feminine: true, french: false, italian: false },
	{ noun: "Verwaltungskreis", feminine: false, french: false, italian: false },
	{ noun: "Wahlkreis", feminine: false, french: false, italian: false },
];

/** The noun a Swiss district's label starts with, or null for a label that names none. */
export function swissDistrictNoun(label: string): SwissDistrictNoun | null {
	return SWISS_DISTRICT_NOUNS.find(({ noun }) => label.startsWith(`${noun} `)) ?? null;
}

/** The label with its first letter in lower case ("District de Lausanne" → "district de Lausanne"). */
export function lowerFirst(label: string): string {
	return label.charAt(0).toLowerCase() + label.slice(1);
}

/** True for a Swiss district (a department of the Swiss market). */
export function isSwissDistrict(place: { country: string; kind: string } | null | undefined) {
	return place?.country === "CH" && place.kind === "department";
}

/** True for a Swiss canton (a region of the Swiss market). */
export function isSwissCanton(place: { country: string; kind: string } | null | undefined) {
	return place?.country === "CH" && place.kind === "region";
}
