import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import { euphonic, italianEuphony } from "./euphony";
import { placeText } from "./places";

describe("italianEuphony", () => {
	it.each([
		["ospedale a Aosta", "ospedale ad Aosta"],
		["Farmacie a Ancona: 12 strutture", "Farmacie ad Ancona: 12 strutture"],
		["a Alba", "ad Alba"],
		["(a Avellino)", "(ad Avellino)"],
		["a Àrbatax", "ad Àrbatax"],
	])("%j reads %j", (text, expected) => {
		expect(italianEuphony(text)).toBe(expected);
	});

	it.each([
		// Another vowel keeps the plain preposition; a word ending in a is not the preposition.
		"ospedale a Empoli",
		"farmacia a Imola",
		"a Roma",
		"Casa Alba",
		"ospedale ad Aosta",
		"dall’a Aosta",
		"Serie A Arezzo",
		"Policlinico A. Gemelli",
	])("leaves %j as it is", (text) => {
		expect(italianEuphony(text)).toBe(text);
	});
});

describe("euphonic", () => {
	const translator = (locale: "it-IT" | "it-CH" | "fr" | "es-ES") =>
		createTranslator({ locale, messages: messagesFor(locale), namespace: "PractitionerPage" });

	it("writes ad before a place that starts with an a, in Italy's and Switzerland's Italian", () => {
		for (const locale of ["it-IT", "it-CH"] as const) {
			const t = euphonic(translator(locale), locale);
			const values = { name: "Ospedale Regionale Umberto Parini", occupation: "ospedale" };
			// The place's own form says "ad" (`~/lib/italian-place`); the translator, a bare "a".
			const at = (place: string) => ({ place, placeAt: `a ${place}`, placeOf: `di ${place}` });
			expect(t("metaTitlePlace", { ...values, ...at("Aosta") })).toMatch(/ospedale ad Aosta/);
			expect(t("metaTitlePlace", { ...values, ...at("Bari") })).toMatch(/ospedale a Bari/);
			expect(t("metaTitlePlace", { ...values, ...placeText("Aosta", locale) })).toMatch(
				/ospedale ad Aosta/,
			);
		}
	});

	it("is the translator itself in any other language", () => {
		const t = translator("fr");
		expect(euphonic(t, "fr")).toBe(t);
		const es = translator("es-ES");
		expect(euphonic(es, "es-ES")).toBe(es);
	});
});
