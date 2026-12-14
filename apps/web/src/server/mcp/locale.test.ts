import { describe, expect, it } from "vitest";
import { LANGUAGES, languageLocale, MARKETS, pageLocaleFor, textLocaleFor } from "./locale";

describe("the locales of a tool's answer", () => {
	it("links a market's own pages when no language is asked", () => {
		expect(pageLocaleFor("FR", undefined)).toBe("fr");
		expect(pageLocaleFor("CY", undefined)).toBe("el-CY");
		expect(pageLocaleFor("CH", undefined)).toBe("de-CH");
	});

	it("links the market's pages in the language asked where it has them, else its own", () => {
		expect(pageLocaleFor("FR", "en")).toBe("en");
		expect(pageLocaleFor("CH", "fr")).toBe("fr-CH");
		expect(pageLocaleFor("BE", "fr")).toBe("fr-BE");
		expect(pageLocaleFor("ES", "en")).toBe("es-ES");
		expect(pageLocaleFor("GB", "fr")).toBe("en-GB");
	});

	it("words the notices in the language asked, English by default", () => {
		expect(textLocaleFor("FR", undefined)).toBe("en");
		expect(textLocaleFor("FR", "fr")).toBe("fr");
		expect(textLocaleFor("ES", "es")).toBe("es-ES");
		expect(textLocaleFor("CY", "en")).toBe("en");
		expect(textLocaleFor("CY", "el")).toBe("el-CY");
		expect(languageLocale("xx")).toBe("en");
	});

	it("lists every catalog language and every open market", () => {
		expect(LANGUAGES).toContain("en");
		expect(LANGUAGES).toContain("el");
		expect(new Set(LANGUAGES).size).toBe(LANGUAGES.length);
		expect(MARKETS[0]).toBe("FR");
		expect(MARKETS).toContain("CY");
	});
});
