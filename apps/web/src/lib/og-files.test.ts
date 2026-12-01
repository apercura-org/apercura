import { describe, expect, it } from "vitest";
import { LOCALES, MARKET_LOCALES, marketOf } from "~/i18n/locales";
import {
	localizedCardSegment,
	OG_IMAGES,
	ogImageFile,
	ogImageFiles,
	ogImagesOf,
	parseLocalizedCardSegment,
	parseOgImageFile,
} from "./og-files";

describe("the generic Open Graph images", () => {
	it("keep France's French names, and mark every other locale's with its segment", () => {
		expect(ogImageFile("annuaire", "fr")).toBe("annuaire.png");
		expect(ogImageFile("medecin", "fr")).toBe("medecin.png");
		expect(ogImageFile("medecin", "en")).toBe("fr-en.medecin.png");
		expect(ogImageFile("annuaire", "en-GB")).toBe("gb.annuaire.png");
		expect(ogImageFile("annuaire", "fr-CH")).toBe("ch-fr.annuaire.png");
		expect(ogImageFile("annuaire", "el-CY")).toBe("cy.annuaire.png");
		expect(ogImageFile("annuaire", "fr-BE")).toBe("be-fr.annuaire.png");
	});

	it("print France's professions in France's languages only, the directory's in every locale", () => {
		for (const locale of LOCALES) {
			expect(ogImagesOf(locale), locale).toEqual(
				marketOf(locale) === "FR" ? OG_IMAGES : ["annuaire"],
			);
		}
	});

	it("are one file per locale and image, each read back as its locale and image", () => {
		const files = ogImageFiles();
		expect(new Set(files).size).toBe(files.length);
		expect(files).toHaveLength(LOCALES.length + 4 * 5);
		for (const locale of LOCALES) {
			for (const image of ogImagesOf(locale)) {
				expect(parseOgImageFile(ogImageFile(image, locale))).toEqual({ image, locale });
			}
		}
	});

	it("name no other file", () => {
		for (const file of [
			"annuaire",
			"annuaire.webp",
			"inconnu.png",
			"fr.annuaire.png",
			"gb.medecin.png",
			"xx.annuaire.png",
			"gb.annuaire.png.png",
			".png",
		]) {
			expect(parseOgImageFile(file), file).toBeNull();
		}
	});
});

describe("the cards of a page in a locale", () => {
	it("keep the market's own segment in the market's own locale", () => {
		expect(
			localizedCardSegment("fr", "camille-exemple-19999990013", "camille-exemple-19999990013"),
		).toBe("camille-exemple-19999990013");
		expect(localizedCardSegment("de-CH", "ch.spital-h1", "spital-h1")).toBe("ch.spital-h1");
		expect(localizedCardSegment("nl-BE", "be.wzc-v1", "wzc-v1")).toBe("be.wzc-v1");
	});

	it("mark the slug with the locale's segment in another locale of the market", () => {
		expect(
			localizedCardSegment("en", "camille-exemple-19999990013", "camille-exemple-19999990013"),
		).toBe("fr-en.camille-exemple-19999990013");
		expect(localizedCardSegment("fr-CH", "ch.spital-h1", "spital-h1")).toBe("ch-fr.spital-h1");
		expect(localizedCardSegment("fr-BE", "be.wzc-v1", "wzc-v1")).toBe("be-fr.wzc-v1");
	});

	it("read a marked segment back as its locale and slug, every other segment as none", () => {
		for (const locale of LOCALES) {
			const segment = localizedCardSegment(locale, "market.slug-1", "slug-1");
			expect(parseLocalizedCardSegment(segment), locale).toEqual(
				locale === MARKET_LOCALES[marketOf(locale)] ? null : { locale, slug: "slug-1" },
			);
		}
		// A market's own marker is not a locale's.
		for (const segment of ["gb.practice-a81001", "ch.spital-h1", "camille-exemple-19999990013"]) {
			expect(parseLocalizedCardSegment(segment), segment).toBeNull();
		}
	});
});
