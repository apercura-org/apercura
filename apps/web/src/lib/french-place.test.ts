import { CH_CANTON_NAMES, CH_CANTONS } from "@apercura/core/country";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import fr from "../../messages/fr.json";
import frBE from "../../messages/fr-BE.json";
import frCH from "../../messages/fr-CH.json";
import {
	CH_CANTON_ARTICLES,
	FR_DEPARTMENT_ARTICLES,
	frenchPlaceForms,
	MUTE_H_COMMUNES,
} from "./french-place";
import { countryText, placeInText, placeText } from "./places";

const commune = (label: string) => frenchPlaceForms(label);
const department = (label: string, code: string) =>
	frenchPlaceForms(label, { country: "FR", kind: "department", code });

describe("a French commune's forms", () => {
	it.each([
		["Issoire (63)", "à Issoire (63)", "d’Issoire (63)"],
		["Annecy", "à Annecy", "d’Annecy"],
		["Évreux", "à Évreux", "d’Évreux"],
		["Yssingeaux", "à Yssingeaux", "d’Yssingeaux"],
		["Œting", "à Œting", "d’Œting"],
		["Lyon (69)", "à Lyon (69)", "de Lyon (69)"],
		// No elision before an H: Haguenau's is aspirated, and a name does not say which is.
		["Haguenau", "à Haguenau", "de Haguenau"],
		["La Rochelle", "à La Rochelle", "de La Rochelle"],
		["L’Isle-Adam", "à L’Isle-Adam", "de L’Isle-Adam"],
		["L'Haÿ-les-Roses", "à L'Haÿ-les-Roses", "de L'Haÿ-les-Roses"],
		["Le Mans (72)", "au Mans (72)", "du Mans (72)"],
		["Le Havre", "au Havre", "du Havre"],
		["Les Sables-d’Olonne (85)", "aux Sables-d’Olonne (85)", "des Sables-d’Olonne (85)"],
		["Les Abymes", "aux Abymes", "des Abymes"],
		// A typed place, as the search's "Où ?" received it.
		["le havre", "au havre", "du havre"],
		// Belgium's and Switzerland's communes alike.
		["Le Rœulx", "au Rœulx", "du Rœulx"],
		["Le Locle", "au Locle", "du Locle"],
	])("%s: %s, %s", (label, at, of) => {
		expect(commune(label)).toEqual({ at, of });
	});

	it("contracts a whole article only", () => {
		expect(commune("Lens")).toEqual({ at: "à Lens", of: "de Lens" });
		expect(commune("Lesneven")).toEqual({ at: "à Lesneven", of: "de Lesneven" });
		expect(commune("Lamballe")).toEqual({ at: "à Lamballe", of: "de Lamballe" });
	});
});

describe("a French department's forms", () => {
	it.each([
		["Puy-de-Dôme (63)", "63", "dans le Puy-de-Dôme (63)", "du Puy-de-Dôme (63)"],
		["Ain (01)", "01", "dans l’Ain (01)", "de l’Ain (01)"],
		["Landes (40)", "40", "dans les Landes (40)", "des Landes (40)"],
		["Gironde (33)", "33", "dans la Gironde (33)", "de la Gironde (33)"],
		[
			"Territoire de Belfort (90)",
			"90",
			"dans le Territoire de Belfort (90)",
			"du Territoire de Belfort (90)",
		],
		["Hauts-de-Seine (92)", "92", "dans les Hauts-de-Seine (92)", "des Hauts-de-Seine (92)"],
		["Hérault (34)", "34", "dans l’Hérault (34)", "de l’Hérault (34)"],
		["Corse-du-Sud (2A)", "2A", "dans la Corse-du-Sud (2A)", "de la Corse-du-Sud (2A)"],
		["Haute-Corse (2B)", "2b", "dans la Haute-Corse (2B)", "de la Haute-Corse (2B)"],
		["Paris (75)", "75", "à Paris (75)", "de Paris (75)"],
		["Guadeloupe (971)", "971", "en Guadeloupe (971)", "de la Guadeloupe (971)"],
		["Martinique (972)", "972", "en Martinique (972)", "de la Martinique (972)"],
		["Guyane (973)", "973", "en Guyane (973)", "de la Guyane (973)"],
		["La Réunion (974)", "974", "à La Réunion (974)", "de La Réunion (974)"],
		["Mayotte (976)", "976", "à Mayotte (976)", "de Mayotte (976)"],
	])("%s: %s, %s", (label, code, at, of) => {
		expect(department(label, code)).toEqual({ at, of });
	});

	it("has the article of every department, Corsica's and the overseas ones included", () => {
		const metropolitan = Array.from({ length: 95 }, (_, index) =>
			String(index + 1).padStart(2, "0"),
		).flatMap((code) => (code === "20" ? ["2A", "2B"] : [code]));
		const codes = [...metropolitan, "971", "972", "973", "974", "976"];
		expect(codes).toHaveLength(101);
		expect(codes.filter((code) => !FR_DEPARTMENT_ARTICLES[code])).toEqual([]);
	});

	it("takes the commune's rules outside France, and for a place it has no article for", () => {
		expect(frenchPlaceForms("Ain", { country: "CH", kind: "department", code: "01" })).toEqual({
			at: "à Ain",
			of: "d’Ain",
		});
		expect(
			frenchPlaceForms("Île de Clipperton", { country: "FR", kind: "department", code: "989" }),
		).toEqual({ at: "à Île de Clipperton", of: "d’Île de Clipperton" });
		expect(frenchPlaceForms("Vaud", { country: "FR", kind: "region", code: "VD" })).toEqual({
			at: "à Vaud",
			of: "de Vaud",
		});
	});
});

describe("a commune whose h is mute", () => {
	it.each([
		["Hyères (83)", "d’Hyères (83)"],
		["Hyères", "d’Hyères"],
		["Hendaye (64)", "d’Hendaye (64)"],
		["Hérouville-Saint-Clair (14)", "d’Hérouville-Saint-Clair (14)"],
		["Hénin-Beaumont (62)", "d’Hénin-Beaumont (62)"],
		["Héricourt (70)", "d’Héricourt (70)"],
	])("%s elides de: %s", (label, of) => {
		expect(commune(label).of).toBe(of);
		expect(commune(label).at).toBe(`à ${label}`);
	});

	it.each([
		// Aspirated: their town hall writes "de".
		"Haguenau (67)",
		"Houilles (78)",
		"Honfleur (14)",
		"Hem (59)",
		// Another commune of the same name, in another department.
		"Héricourt (62)",
	])("%s keeps de", (label) => {
		expect(commune(label).of).toBe(`de ${label}`);
	});

	it("lists each commune once, with its department", () => {
		const names = MUTE_H_COMMUNES.map(({ name }) => name);
		expect(new Set(names).size).toBe(names.length);
		for (const { name, department } of MUTE_H_COMMUNES) {
			expect(name).toMatch(/^H/);
			expect(FR_DEPARTMENT_ARTICLES[department]).toBeDefined();
		}
	});
});

describe("a Swiss canton's forms", () => {
	const canton = (code: string) =>
		frenchPlaceForms(CH_CANTON_NAMES[code]?.fr ?? "", { country: "CH", kind: "region", code });

	it.each([
		["VD", "dans le canton de Vaud", "du canton de Vaud"],
		["VS", "dans le canton du Valais", "du canton du Valais"],
		["JU", "dans le canton du Jura", "du canton du Jura"],
		["TI", "dans le canton du Tessin", "du canton du Tessin"],
		["GR", "dans le canton des Grisons", "du canton des Grisons"],
		["AG", "dans le canton d’Argovie", "du canton d’Argovie"],
		["UR", "dans le canton d’Uri", "du canton d’Uri"],
		["OW", "dans le canton d’Obwald", "du canton d’Obwald"],
		[
			"AR",
			"dans le canton d’Appenzell Rhodes-Extérieures",
			"du canton d’Appenzell Rhodes-Extérieures",
		],
		["GE", "dans le canton de Genève", "du canton de Genève"],
		["BS", "dans le canton de Bâle-Ville", "du canton de Bâle-Ville"],
		["SG", "dans le canton de Saint-Gall", "du canton de Saint-Gall"],
		["NW", "dans le canton de Nidwald", "du canton de Nidwald"],
	])("%s: %s, %s", (code, at, of) => {
		expect(canton(code)).toEqual({ at, of });
	});

	it("has the article of every canton", () => {
		expect(Object.keys(CH_CANTON_ARTICLES).sort()).toEqual(Object.keys(CH_CANTONS).sort());
	});
});

describe("a Swiss district's forms", () => {
	const district = (label: string) =>
		frenchPlaceForms(label, { country: "CH", kind: "department", code: "2225" });

	it.each([
		["District de Lausanne", "dans le district de Lausanne", "du district de Lausanne"],
		["District de la Sarine", "dans le district de la Sarine", "du district de la Sarine"],
		["District d'Aigle", "dans le district d'Aigle", "du district d'Aigle"],
		["Canton de Genève", "dans le canton de Genève", "du canton de Genève"],
		[
			"Arrondissement administratif Jura bernois",
			"dans l’arrondissement administratif Jura bernois",
			"de l’arrondissement administratif Jura bernois",
		],
		// Another language's noun keeps its capital, and its gender ("die Region").
		["Bezirk Zürich", "dans le Bezirk Zürich", "du Bezirk Zürich"],
		["Wahlkreis St. Gallen", "dans le Wahlkreis St. Gallen", "du Wahlkreis St. Gallen"],
		["Kanton Zug", "dans le Kanton Zug", "du Kanton Zug"],
		["Distretto di Lugano", "dans le Distretto di Lugano", "du Distretto di Lugano"],
		["Region Albula", "dans la Region Albula", "de la Region Albula"],
	])("%s: %s, %s", (label, at, of) => {
		expect(district(label)).toEqual({ at, of });
	});

	it("takes the commune's rules for a label that names no kind of district", () => {
		expect(district("Le Locle")).toEqual({ at: "au Locle", of: "du Locle" });
	});
});

describe("a place as the French texts take it", () => {
	it("gives a department its article and a commune its contraction", () => {
		const puy = {
			kind: "department",
			code: "63",
			name: "Puy-de-Dôme",
			departmentCode: "63",
		} as const;
		const t = createTranslator({ locale: "fr", messages: messagesFor("fr"), namespace: "Listing" });
		expect(placeInText(puy, "fr", t)).toEqual({
			place: "Puy-de-Dôme (63)",
			placeAt: "dans le Puy-de-Dôme (63)",
			placeOf: "du Puy-de-Dôme (63)",
		});
		const mans = { kind: "commune", code: "72181", name: "Le Mans", departmentCode: "72" } as const;
		expect(t("title", { listing: "Pharmacies", ...placeInText(mans, "fr", t) })).toBe(
			"Pharmacies au Mans (72)",
		);
	});

	it("keeps a Belgian province's phrase, and says its 'de' form", () => {
		const t = createTranslator({
			locale: "fr-BE",
			messages: messagesFor("fr-BE"),
			namespace: "Listing",
		});
		const liege = {
			kind: "department",
			code: "60000",
			name: "Liège",
			departmentCode: "60000",
		} as const;
		expect(placeInText(liege, "fr-BE", t)).toEqual({
			place: "dans la province de Liège",
			placeAt: "dans la province de Liège",
			placeOf: "de la province de Liège",
		});
	});

	it("names a Swiss canton with its noun", () => {
		const t = createTranslator({
			locale: "fr-CH",
			messages: messagesFor("fr-CH"),
			namespace: "Listing",
		});
		const valais = {
			kind: "region",
			code: "VS",
			name: "Valais / Wallis",
			departmentCode: null,
		} as const;
		expect(placeInText(valais, "fr-CH", t)).toEqual({
			place: "Valais",
			placeAt: "dans le canton du Valais",
			placeOf: "du canton du Valais",
		});
	});

	it("names a market with 'en'", () => {
		expect(countryText("France", "FR", "fr")).toEqual({
			place: "France",
			placeAt: "en France",
			placeOf: "de France",
		});
	});

	it("leaves the place alone in a language without place forms", () => {
		expect(placeText("Le Mans", "es")).toEqual({
			place: "Le Mans",
			placeAt: "Le Mans",
			placeOf: "Le Mans",
		});
	});
});

/** Every message of a catalog by its dotted key. */
function flatten(tree: unknown, prefix = "", out = new Map<string, string>()) {
	if (typeof tree === "string") out.set(prefix, tree);
	else if (Array.isArray(tree)) {
		for (const [index, item] of tree.entries()) flatten(item, `${prefix}.${index}`, out);
	} else if (tree && typeof tree === "object") {
		for (const [key, value] of Object.entries(tree)) {
			flatten(value, prefix ? `${prefix}.${key}` : key, out);
		}
	}
	return out;
}

/**
 * A bare preposition before an argument that holds a place: the place's own form
 * (`{placeAt}`, `{placeOf}`, `{whereAt}`, `{whereOf}`, `{nameAt}`) says it instead.
 */
const PREPOSITION_BEFORE_PLACE =
	/(?:^|[^\p{L}])(?:à|À|de|De|d’|du|des|au|aux|dans|en) \{(?:place|where|city|commune|area|region|department)\}/u;

/** Messages whose `{place}` is not a place: a practice's or an establishment's name. */
const NOT_A_PLACE = new Set(["Practitioner.mapPin"]);

describe.each([
	["fr", fr],
	["fr-CH", frCH],
	["fr-BE", frBE],
])("the %s catalog", (_, catalog) => {
	it("never puts a bare preposition before a place", () => {
		const found = [...flatten(catalog)]
			.filter(([key, message]) => !NOT_A_PLACE.has(key) && PREPOSITION_BEFORE_PLACE.test(message))
			.map(([key]) => key);
		expect(found).toEqual([]);
	});

	it("gives Belgium's communes their contraction", () => {
		const placeIn = flatten(catalog).get("Listing.placeIn");
		if (placeIn) expect(placeIn).toMatch(/other \{\{nameAt\}\}\}$/);
	});
});
