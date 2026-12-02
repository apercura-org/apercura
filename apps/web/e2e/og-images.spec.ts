import { readFileSync } from "node:fs";
import { type APIRequestContext, expect, test } from "@playwright/test";
import { LOCALE_PREFIXES, LOCALES, type Locale } from "../src/i18n/locales";
import { ogImageFile, ogImageFiles } from "../src/lib/og-files";
import { parse } from "./seo-html";

/*
 * The share images follow the page's locale and market: every home shares the directory's image
 * printed in its language, with its text alternative from the same catalog, in its Open Graph
 * and Twitter cards; practitioner and establishment pages share their own card in the page's
 * language. Every image is a small 1200 × 630 PNG. Against the SYNTHETIC fixtures.
 */

const PRACTITIONER = "camille-exemple-19999990013";
const ESTABLISHMENT = "centre-hospitalier-fictif-2a9999001";

/** Width and height of a PNG, from its IHDR chunk. */
function pngSize(body: Buffer): { width: number; height: number } {
	expect(body.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
	expect(body.subarray(12, 16).toString("ascii")).toBe("IHDR");
	return { width: body.readUInt32BE(16), height: body.readUInt32BE(20) };
}

/** An image answers 200, a PNG of 1200 × 630, drawn (not empty) and light. */
async function expectShareImage(request: APIRequestContext, url: string) {
	const response = await request.get(new URL(url).pathname);
	expect(response.status(), url).toBe(200);
	expect(response.headers()["content-type"], url).toBe("image/png");
	const body = await response.body();
	expect(pngSize(body), url).toEqual({ width: 1200, height: 630 });
	expect(body.length, url).toBeGreaterThan(5_000);
	expect(body.length, url).toBeLessThan(60_000);
}

/** The Open Graph and Twitter images of a page, from its server HTML. */
async function shareImagesOf(request: APIRequestContext, path: string) {
	const response = await request.get(path);
	expect(response.status(), path).toBe(200);
	const page = parse(await response.text());
	return {
		images: page.meta("og:image"),
		alts: page.meta("og:image:alt"),
		twitter: page.meta("twitter:image"),
		twitterAlts: page.meta("twitter:image:alt"),
	};
}

/**
 * The catalog files a locale reads, the most specific first (as ~/i18n/catalogs merges them: the
 * market's texts over its language's, over the English source).
 */
const LAYERS: Record<Locale, readonly string[]> = {
	fr: ["fr"],
	en: ["en"],
	de: ["de"],
	es: ["es"],
	it: ["it"],
	"de-AT": ["at", "de"],
	"en-GB": ["gb", "en"],
	"cs-CZ": ["cz", "en"],
	"es-ES": ["es-ES", "es"],
	"it-IT": ["it-IT", "it"],
	"de-DE": ["de-DE", "de"],
	"de-CH": ["de-CH", "de"],
	"fr-CH": ["fr-CH", "fr"],
	"it-CH": ["it-CH", "it"],
	"et-EE": ["ee", "en"],
	"pl-PL": ["pl", "en"],
	"nb-NO": ["no", "en"],
	"en-IE": ["en-IE", "en"],
	"fi-FI": ["fi", "en"],
	"lt-LT": ["lt", "en"],
	"sl-SI": ["si", "en"],
	"el-CY": ["cy", "en"],
	"lv-LV": ["lv", "en"],
	"sv-SE": ["se", "en"],
	"en-MT": ["en-MT", "en"],
	"hr-HR": ["hr", "en"],
	"nl-NL": ["nl", "en"],
	"nl-BE": ["nl-BE", "nl", "en"],
	"fr-BE": ["fr-BE", "fr"],
	"da-DK": ["da", "en"],
	"sk-SK": ["sk", "en"],
	"is-IS": ["is", "en"],
};

type OgCatalog = {
	OgImage?: { titles?: Record<string, string> };
	taxonomy?: { profession?: Record<string, string> };
};

const catalog = (file: string): OgCatalog =>
	JSON.parse(readFileSync(new URL(`../messages/${file}.json`, import.meta.url), "utf8"));

/** A generic image's title in a locale's catalog: its text alternative. */
function titleOf(locale: Locale, image: string): string {
	for (const file of LAYERS[locale]) {
		const title = catalog(file).OgImage?.titles?.[image];
		// Swiss Standard German writes no "ß" (~/i18n/catalogs).
		if (title) return locale === "de-CH" ? title.replaceAll("ß", "ss") : title;
	}
	throw new Error(`No ${image} title for ${locale}`);
}

/** The kind an establishment's card prints in a catalog: its listing's profession label (#323). */
function kindOf(file: string, listing: string): string {
	const label = catalog(file).taxonomy?.profession?.[listing];
	if (!label) throw new Error(`No ${listing} kind in ${file}.json`);
	return label;
}

const directoryTitle = (locale: Locale) => titleOf(locale, "annuaire");

test.describe("every home shares the directory's image in its language", () => {
	for (const locale of LOCALES) {
		const path = LOCALE_PREFIXES[locale];
		test(`${path} (${locale})`, async ({ request, baseURL }) => {
			const origin = new URL(baseURL ?? "").origin;
			const share = await shareImagesOf(request, path);
			const url = `${origin}/og/${ogImageFile("annuaire", locale)}`;
			expect(share.images).toEqual([url]);
			expect(share.alts).toEqual([directoryTitle(locale)]);
			expect(share.twitter).toEqual([url]);
			expect(share.twitterAlts).toEqual([directoryTitle(locale)]);
			await expectShareImage(request, url);
		});
	}

	test("the international home shares the English one", async ({ request, baseURL }) => {
		const origin = new URL(baseURL ?? "").origin;
		const share = await shareImagesOf(request, "/");
		expect(share.images).toEqual([`${origin}/og/fr-en.annuaire.png`]);
		expect(share.alts).toEqual([directoryTitle("en")]);
		expect(share.twitter).toEqual(share.images);
	});
});

test("no locale but France's French shares France's French image", () => {
	const french = directoryTitle("fr");
	for (const locale of LOCALES.filter((other) => other !== "fr")) {
		expect(directoryTitle(locale), locale).not.toBe(french);
	}
});

test("every generic image is prerendered, one per locale and image", async ({ request }) => {
	for (const file of ogImageFiles()) {
		const response = await request.get(`/og/${file}`);
		expect(response.status(), file).toBe(200);
		expect(response.headers()["content-type"], file).toBe("image/png");
	}
	for (const file of ["gb.medecin.png", "fr.annuaire.png", "xx.annuaire.png", "inconnu.png"]) {
		expect((await request.get(`/og/${file}`)).status(), file).toBe(404);
	}
});

test.describe("a practitioner's card", () => {
	test("is in English on France's English page, with an English alternative", async ({
		request,
		baseURL,
	}) => {
		const origin = new URL(baseURL ?? "").origin;
		const share = await shareImagesOf(request, `/fr-en/practitioner/${PRACTITIONER}`);
		expect(share.images).toEqual([
			`${origin}/og/praticien/fr-en.${PRACTITIONER}.png`,
			`${origin}/og/fr-en.medecin.png`,
		]);
		expect(share.alts[0]).toBe("Dr Camille Exemple, General practitioner, Paris 15e");
		expect(share.alts[1]).toBe(titleOf("en", "medecin"));
		expect(share.twitter).toEqual([share.images[0]]);
		expect(share.twitterAlts).toEqual([share.alts[0]]);
		for (const url of share.images) await expectShareImage(request, url ?? "");
	});

	test("is in French on France's French page", async ({ request, baseURL }) => {
		const origin = new URL(baseURL ?? "").origin;
		const share = await shareImagesOf(request, `/fr/praticien/${PRACTITIONER}`);
		expect(share.images[0]).toBe(`${origin}/og/praticien/${PRACTITIONER}.png`);
		expect(share.alts[0]).toBe("Dr Camille Exemple, Médecin généraliste, Paris 15e");
	});

	test("answers 404 under a locale of another market", async ({ request }) => {
		// Switzerland's French: the slug is read as a Swiss key, which a French one is not.
		expect((await request.get(`/og/praticien/ch-fr.${PRACTITIONER}.png`)).status()).toBe(404);
	});
});

test.describe("an establishment's card", () => {
	test("is the page's first image, in the page's language", async ({ request, baseURL }) => {
		const origin = new URL(baseURL ?? "").origin;
		for (const [path, file, alt] of [
			[
				`/fr/etablissement/${ESTABLISHMENT}`,
				`${ESTABLISHMENT}.png`,
				`Centre Hospitalier Fictif, ${kindOf("fr", "hopital")}, Ajaccio`,
			],
			[
				`/fr-en/establishment/${ESTABLISHMENT}`,
				`fr-en.${ESTABLISHMENT}.png`,
				`Centre Hospitalier Fictif, ${kindOf("en", "hopital")}, Ajaccio`,
			],
		] as const) {
			const share = await shareImagesOf(request, path);
			expect(share.images[0], path).toBe(`${origin}/og/etablissement/${file}`);
			expect(share.alts[0], path).toBe(alt);
			expect(share.twitter, path).toEqual([share.images[0]]);
			await expectShareImage(request, share.images[0] ?? "");
		}
	});

	test("answers 404 for an unknown number or another market's locale", async ({ request }) => {
		for (const file of [
			"centre-hospitalier-fictif-2a9999002.png",
			`ch-fr.${ESTABLISHMENT}.png`,
			"inconnu.png",
		]) {
			expect((await request.get(`/og/etablissement/${file}`)).status(), file).toBe(404);
		}
	});
});
