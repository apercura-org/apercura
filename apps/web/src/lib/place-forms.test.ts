import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import { CATALOG_LANGUAGES, LOCALES, type Locale } from "~/i18n/locales";
import { euphonic } from "./euphony";
import { PLACE_FORM_LANGUAGES, placeForms } from "./place-forms";
import { countryText, placeInText, placeText } from "./places";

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
 * A bare preposition before a place, by catalog language: the place's own form (`{placeAt}`,
 * `{placeOf}`, `{whereAt}`, `{whereOf}`) says it instead, with the article the place takes. A
 * preposition no place changes is left alone ("near {where}", "in der Nähe von {where}", "vicino
 * a" before a postcode reads `{whereAt}` too). French has its own guard (`french-place.test.ts`).
 */
const BARE_PREPOSITION: Readonly<Record<string, RegExp>> = {
	en: /(?:^|[^\p{L}])(?:[Ii]n|[Oo]f|[Oo]n) \{(?:place|where)\}/u,
	de: /(?:^|[^\p{L}])(?:[Ii]n \{(?:place|where)\}|[Ii]m \{(?:place|where)\}|[Vv]o[nm] \{place\})/u,
	it: /(?:^|[^\p{L}])(?:a|ad|in|di|nel|nella|del|della) \{(?:place|where)\}/u,
};

/** Messages whose `{place}` is not a place: a practice's or an establishment's name. */
const NOT_A_PLACE = new Set(["Practitioner.mapPin"]);

describe.each(LOCALES.filter((locale) => BARE_PREPOSITION[CATALOG_LANGUAGES[locale]]))(
	"the %s catalog",
	(locale) => {
		it("never puts a bare preposition before a place", () => {
			const pattern = BARE_PREPOSITION[CATALOG_LANGUAGES[locale]] as RegExp;
			const found = [...flatten(messagesFor(locale))]
				.filter(([key, message]) => !NOT_A_PLACE.has(key) && pattern.test(message))
				.map(([key]) => key);
			expect(found).toEqual([]);
		});
	},
);

describe("placeForms", () => {
	it("has forms for the languages whose catalogs write them", () => {
		expect([...PLACE_FORM_LANGUAGES].sort()).toEqual(["de", "en", "fr", "it"]);
		expect(Object.keys(BARE_PREPOSITION).sort()).toEqual(["de", "en", "it"]);
	});

	it("leaves the label alone in any other language", () => {
		const ref = { country: "NL", kind: "department", code: "27" };
		expect(placeForms("nl", "Den Haag", ref)).toEqual({ at: "Den Haag", of: "Den Haag" });
		expect(placeForms("es", "Madrid")).toEqual({ at: "Madrid", of: "Madrid" });
	});
});

/** A translator of `namespace` in `locale`, with the d eufonica as the pages use it. */
function translator(locale: Locale, namespace: "Listing" | "DutyInfo" | "Directory") {
	return euphonic(createTranslator({ locale, messages: messagesFor(locale), namespace }), locale);
}

describe("a place in each language's texts", () => {
	const listing = "Farmacie";

	it("writes an Italian region with in and its article", () => {
		const t = translator("it-IT", "Listing");
		const toscana = { kind: "region", code: "09", name: "Toscana", departmentCode: null } as const;
		const marche = { kind: "region", code: "11", name: "Marche", departmentCode: null } as const;
		const aosta = {
			kind: "department",
			code: "007",
			name: "Aosta",
			departmentCode: "007",
		} as const;
		expect(t("title", { listing, ...placeInText(toscana, "it-IT", t) })).toBe(
			"Farmacie in Toscana",
		);
		expect(t("title", { listing, ...placeInText(marche, "it-IT", t) })).toBe(
			"Farmacie nelle Marche",
		);
		expect(t("title", { listing, ...placeInText(aosta, "it-IT", t) })).toBe("Farmacie ad Aosta");
		expect(t("communesHeading", { listing, ...placeInText(marche, "it-IT", t) })).toMatch(
			/delle Marche$/,
		);
	});

	it("writes a Swiss canton with its noun, in each of Switzerland's languages", () => {
		const ticino = { kind: "region", code: "TI", name: "Ticino", departmentCode: null } as const;
		const title = (locale: "de-CH" | "fr-CH" | "it-CH") => {
			const t = translator(locale, "Listing");
			return t("title", { listing: "X", ...placeInText(ticino, locale, t) });
		};
		expect(title("de-CH")).toBe("X im Kanton Tessin");
		expect(title("fr-CH")).toBe("X dans le canton du Tessin");
		expect(title("it-CH")).toBe("X nel Cantone Ticino");
	});

	it("writes a German Kreis and an Austrian Bundesland with their article", () => {
		const t = translator("de-DE", "Listing");
		const kreis = {
			kind: "department",
			code: "09184",
			name: "Landkreis München",
			departmentCode: "09184",
		} as const;
		expect(t("title", { listing: "Apotheken", ...placeInText(kreis, "de-DE", t) })).toBe(
			"Apotheken im Landkreis München",
		);
		const at = translator("de-AT", "Listing");
		const steiermark = {
			kind: "department",
			code: "6",
			name: "Steiermark",
			departmentCode: "6",
		} as const;
		expect(at("title", { listing: "Apotheken", ...placeInText(steiermark, "de-AT", at) })).toBe(
			"Apotheken in der Steiermark",
		);
	});

	it("writes a UK area with the and an island with on", () => {
		const t = translator("en-GB", "Listing");
		const wight = {
			kind: "department",
			code: "E06000046",
			name: "Isle of Wight",
			departmentCode: null,
		} as const;
		expect(t("title", { listing: "Pharmacies", ...placeInText(wight, "en-GB", t) })).toBe(
			"Pharmacies on the Isle of Wight",
		);
	});

	it("names a market with its article", () => {
		const it_ = translator("it-IT", "DutyInfo");
		expect(it_("channelsMarketIntro", countryText("Italia", "IT", "it-IT"))).toContain(
			"specifico in Italia:",
		);
		expect(countryText("United Kingdom", "GB", "en-GB").placeAt).toBe("in the United Kingdom");
		expect(countryText("Schweiz", "CH", "de-CH").placeAt).toBe("in der Schweiz");
	});

	it("reads a typed place as a town", () => {
		expect(placeText("Aosta", "it-IT").placeAt).toBe("ad Aosta");
		expect(placeText("München", "de-DE").placeAt).toBe("in München");
		expect(placeText("Leeds", "en-GB").placeAt).toBe("in Leeds");
	});
});
