import { professionFor } from "@apercura/core/taxonomy";
import { paletteDarkHex, paletteHex } from "@apercura/ui/tokens";
import type { Metadata, Viewport } from "next";
import { getTranslations } from "next-intl/server";
import {
	HREFLANGS,
	INDEXABLE_LOCALES,
	isIndexableLocale,
	LOCALE_TAGS,
	type Locale,
	marketLanguages,
	marketOf,
	OG_LOCALES,
} from "~/i18n/locales";
import type { Href } from "~/i18n/navigation";
import { type OgImage, ogImageFile, ogImagesOf } from "./og-files";
import { robotsFor } from "./robots";
import { absoluteUrl, siteOrigin } from "./site-url";

/** Search engines show about 60 characters of a title and 155 of a description. */
export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 155;

/** The brand, printed after every title and as the Open Graph site name. */
export const BRAND = "Apercura";

/** White paper (`theme-color`, the manifest) and the graphite ink of the site icons. */
export const THEME_COLOR = paletteHex.paper;
/** The dark theme's ground, the browser chrome's colour when the system is dark. */
export const THEME_COLOR_DARK = paletteDarkHex.paper;

/**
 * The viewport of every page: both colour schemes (~/lib/theme), the browser chrome matching
 * the ground of the system's.
 */
export const SITE_VIEWPORT: Viewport = {
	themeColor: [
		{ media: "(prefers-color-scheme: light)", color: THEME_COLOR },
		{ media: "(prefers-color-scheme: dark)", color: THEME_COLOR_DARK },
	],
	colorScheme: "light dark",
};
export const PAPER_COLOR = paletteHex.paper;

/** Open Graph locales (`og:locale`). English is the British catalogue. */
export { OG_LOCALES };
/** BCP 47 language tags of the page content (JSON-LD `inLanguage`). */
export const CONTENT_LANGUAGES: Record<Locale, string> = LOCALE_TAGS;

/** One static Open Graph image per profession, plus one for every other page (./og-files). */
export type { OgImage };

export function ogImageOf(professionCode: string): OgImage {
	// A UK practice: the directory's image (the profession images speak of France's practitioners).
	// A Czech facility, a Spanish centre, an Italian place, a German, Swiss, Polish or Irish facility, an
	// Estonian provider, a Norwegian establishment, a Lithuanian institution or a Cypriot facility too.
	if (
		professionCode.startsWith("GB_") ||
		professionCode.startsWith("CZ_") ||
		professionCode.startsWith("ES_") ||
		professionCode.startsWith("IT_") ||
		professionCode.startsWith("DE_") ||
		professionCode.startsWith("CH_") ||
		professionCode.startsWith("EE_") ||
		professionCode.startsWith("PL_") ||
		professionCode.startsWith("NO_") ||
		professionCode.startsWith("IE_") ||
		professionCode.startsWith("FI_") ||
		professionCode.startsWith("LT_") ||
		// A Slovenian doctor too: the profession images speak of France's practitioners.
		professionCode.startsWith("SI_") ||
		professionCode.startsWith("HR_") ||
		professionCode.startsWith("CY_") ||
		professionCode.startsWith("SE_") ||
		professionCode.startsWith("MT_") ||
		professionCode.startsWith("NL_") ||
		professionCode.startsWith("BE_") ||
		professionCode.startsWith("DK_") ||
		professionCode.startsWith("SK_") ||
		professionCode.startsWith("IS_")
	)
		return "annuaire";
	if (professionCode === "40") return "chirurgien-dentiste";
	if (professionCode === "50") return "sage-femme";
	if (professionCode === "60" || professionCode === "69") return "infirmier";
	// Every other French profession (physiotherapists, chiropodists, speech therapists and
	// orthoptists since #290, then the protected titles, occupational therapists, dietitians,
	// psychomotor therapists and foot orthotists): the directory's image, never a doctor's.
	if (professionCode !== "10" && professionFor(professionCode)) return "annuaire";
	return "medecin";
}

/**
 * The generic Open Graph image of a page in `locale` (`app/og/[image]`), printed in its language:
 * the directory's for a profession the locale has no image of.
 */
export function ogImageUrl(image: OgImage, locale: Locale): string {
	const shown = ogImagesOf(locale).includes(image) ? image : "annuaire";
	return `${siteOrigin()}/og/${ogImageFile(shown, locale)}`;
}

/**
 * The generic Open Graph image of a page in `locale`, as metadata: 1200 × 630, with its text
 * alternative from the catalog it is printed from.
 */
export async function localeOgImage(locale: Locale, name: OgImage = "annuaire") {
	const image = ogImagesOf(locale).includes(name) ? name : "annuaire";
	const t = await getTranslations({ locale, namespace: "OgImage" });
	return {
		url: ogImageUrl(image, locale),
		width: 1200,
		height: 630,
		alt: t(`titles.${image}`),
		type: "image/png",
	};
}

/** The Open Graph image of one practitioner page (`app/og/praticien/[file]`). */
export const practitionerOgImageUrl = (segment: string) =>
	`${siteOrigin()}/og/praticien/${encodeURIComponent(segment)}.png`;

/** The Open Graph image of one establishment page (`app/og/etablissement/[file]`). */
export const establishmentOgImageUrl = (segment: string) =>
	`${siteOrigin()}/og/etablissement/${encodeURIComponent(segment)}.png`;

/** A page's own Open Graph image, shown before its generic one (`image`). */
export type OwnOgImage = { url: string; alt: string };

/**
 * Ownership tokens of Google Search Console and Bing Webmaster Tools, as `<meta>` tags
 * (`google-site-verification`, `msvalidate.01`) on every page; nothing when unset. Static pages
 * bake them: set the variables at build time.
 */
export function siteVerification(env: {
	GOOGLE_SITE_VERIFICATION?: string | undefined;
	BING_SITE_VERIFICATION?: string | undefined;
}): Metadata["verification"] {
	const google = env.GOOGLE_SITE_VERIFICATION?.trim();
	const bing = env.BING_SITE_VERIFICATION?.trim();
	if (!google && !bing) return undefined;
	return {
		...(google ? { google } : {}),
		...(bing ? { other: { "msvalidate.01": bing } } : {}),
	};
}

/**
 * The first candidate that fits `max` characters; when none does, the last
 * one cut at a word boundary with an ellipsis. Candidates go from the most to
 * the least detailed.
 */
export function fitText(candidates: readonly string[], max: number): string {
	const fitting = candidates.find((candidate) => candidate.length <= max);
	if (fitting !== undefined) return fitting;
	const last = candidates.at(-1) ?? "";
	const cut = last.slice(0, max - 1);
	const space = cut.lastIndexOf(" ");
	return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:·–-]+$/, "")}…`;
}

/**
 * The short name of a place in a title: "Paris 13e" for "Paris 13e
 * Arrondissement"; a Lithuanian municipality or county under the abbreviations Lithuanian
 * addresses use ("Vilniaus m. sav." for "Vilniaus miesto savivaldybė", "Kauno r. sav.",
 * "Birštono sav.", "Vilniaus apskr."). Other communes and departments keep their name.
 */
export function shortPlaceName(name: string): string {
	return name
		.replace(/\s+arrondissement$/i, "")
		.replace(/ miesto savivaldybė$/, " m. sav.")
		.replace(/ rajono savivaldybė$/, " r. sav.")
		.replace(/ savivaldybė$/, " sav.")
		.replace(/ apskritis$/, " apskr.");
}

/** Real postal cities as title candidates, before dropping the location for length.
 * Zagreb's districts are separate places, while the public practice address names Zagreb.
 * A Vienna district's postal locality is Wien (not a guessed nearby city).
 */
export function practitionerSeoPlaces(
	place: string | null,
	country: string,
	addressLocality?: string | null,
): string[] {
	if (!place) return [];
	if (country === "AT" && place.startsWith("Wien-")) return [place, "Wien"];
	if (country === "HR" && addressLocality === "Zagreb" && place !== "Zagreb") {
		return [`Zagreb, ${place}`, "Zagreb"];
	}
	return [place];
}

export type PageMetadataInput = {
	locale: Locale;
	/** The page itself: its canonical URL, absolute on APP_URL. */
	href: Href;
	title: string;
	description: string;
	/** Indexing rule of the page; English pages are never indexed in v1 (`robotsFor`). */
	indexable: boolean;
	image?: OgImage;
	/** The page's own image (a practitioner's card), with `image` as the fallback. */
	ownImage?: OwnOgImage;
	type?: "website" | "profile";
	/**
	 * hreflang alternates (absolute URLs by language tag), printed only on an indexed page. By
	 * default, the page in the other languages of its market when it has several (`marketAlternates`).
	 */
	languages?: Record<string, string>;
};

/**
 * The institutional pages every open market prints from its language's catalog, written for no
 * market in particular (what the directory is, its principles, its licence, a town's list for
 * another site): one page in each market's language, a regional variant of the others like the
 * homes. The data and accessibility statements and the legal pages are written for each market's
 * sources and law: other pages, without these alternates.
 */
export const CROSS_MARKET_PATHS = ["/a-propos", "/open-source", "/sur-votre-site"] as const;

export type CrossMarketPath = (typeof CROSS_MARKET_PATHS)[number];

export const isCrossMarketPath = (path: string): path is CrossMarketPath =>
	(CROSS_MARKET_PATHS as readonly string[]).includes(path);

/** One page in every open market's indexed languages (`/at/ueber-uns`, `/de/ueber-uns`…). */
function everyMarketAlternates(href: Href): Record<string, string> {
	const languages: Record<string, string> = {};
	for (const locale of INDEXABLE_LOCALES) {
		const tag = HREFLANGS[locale];
		if (tag) languages[tag] = absoluteUrl(href, locale);
	}
	return languages;
}

/**
 * hreflang of the homes: every market's home in its indexed languages (Switzerland's three:
 * `/ch`, `/ch-fr`, `/ch-it`) and the international one (`x-default`, `/`), the country chooser
 * for every other visitor. Every home prints the same set. Below the homes, the institutional
 * pages share one set too (`crossMarketAlternates`); otherwise only a market of several
 * languages has alternates (`marketAlternates`). Pages in other locales are `noindex`
 * (hreflang never points at them).
 */
export function homeAlternates(): Record<string, string> {
	return { ...everyMarketAlternates("/"), "x-default": `${siteOrigin()}/` };
}

/**
 * hreflang of an institutional page (`CROSS_MARKET_PATHS`): the page in every open market's
 * indexed languages, as the homes, so `/de/ueber-uns`, `/at/ueber-uns` and `/ch/ueber-uns` read
 * as one page for Germany, Austria and Switzerland rather than as duplicates. No `x-default`:
 * the page has no international version (the homes' `x-default` is the country chooser, another
 * page). Every copy prints the same set, its own URL included.
 */
export function crossMarketAlternates(path: CrossMarketPath): Record<string, string> {
	return everyMarketAlternates(path);
}

/**
 * The hreflang alternates a sitemap prints beside an internal (French) path, the same set as the
 * page's head: the homes' (`/`), an institutional page's, and none for any other page.
 */
export function sitemapAlternates(path: string): Record<string, string> | undefined {
	if (path === "/") return homeAlternates();
	return isCrossMarketPath(path) ? crossMarketAlternates(path) : undefined;
}

/**
 * hreflang of a page below the homes in a market of several indexed languages (Switzerland: the
 * same facility, listing, hub or legal page under `/ch`, `/ch-fr` and `/ch-it`): each language's
 * URL of the page, and nothing towards another market, whose pages are other pages. Undefined for
 * a market of one indexed language, whose pages have no alternate.
 */
export function marketAlternates(href: Href, locale: Locale): Record<string, string> | undefined {
	const locales = marketLanguages(marketOf(locale));
	if (locales.length < 2 || !locales.includes(locale)) return undefined;
	const languages: Record<string, string> = {};
	for (const other of locales) {
		const tag = HREFLANGS[other];
		if (tag) languages[tag] = absoluteUrl(href, other);
	}
	return languages;
}

/**
 * The metadata of a public page: title, description, self canonical, robots
 * and complete Open Graph and Twitter cards (Next.js replaces a parent's
 * `openGraph` instead of merging it, so every page states all of it).
 *
 * hreflang only between indexed pages (`languages`: the homes and the institutional pages,
 * `crossMarketAlternates`, and the pages of a market of several languages, `marketAlternates`):
 * pages in other locales are `noindex`.
 */
export async function pageMetadata(input: PageMetadataInput): Promise<Metadata> {
	const indexed = isIndexableLocale(input.locale) && input.indexable;
	const languages = input.languages ?? marketAlternates(input.href, input.locale);
	return documentMetadata({
		url: absoluteUrl(input.href, input.locale),
		locale: input.locale,
		ogLocale: OG_LOCALES[input.locale],
		title: input.title,
		description: input.description,
		robots: robotsFor(input.locale, input.indexable),
		image: input.image,
		ownImage: input.ownImage,
		type: input.type,
		languages: indexed ? languages : undefined,
	});
}

/**
 * The metadata of a page from its absolute URL: `pageMetadata` for the pages of a
 * locale, and the international home, which lives outside the locales.
 */
export async function documentMetadata(input: {
	url: string;
	/** The page's language: its generic image and the image's text alternative are printed in it. */
	locale: Locale;
	ogLocale: string;
	title: string;
	description: string;
	robots: Metadata["robots"];
	image?: OgImage;
	ownImage?: OwnOgImage;
	type?: "website" | "profile";
	languages?: Record<string, string>;
}): Promise<Metadata> {
	const image = await localeOgImage(input.locale, input.image);
	// Crawlers take the first image they can read: the page's own, else the generic one.
	const images = input.ownImage
		? [{ ...image, url: input.ownImage.url, alt: input.ownImage.alt }, image]
		: [image];
	return {
		title: input.title,
		description: input.description,
		robots: input.robots,
		alternates: {
			canonical: input.url,
			...(input.languages ? { languages: input.languages } : {}),
		},
		openGraph: {
			type: input.type ?? "website",
			url: input.url,
			title: input.title,
			description: input.description,
			siteName: BRAND,
			locale: input.ogLocale,
			images,
		},
		twitter: {
			card: "summary_large_image",
			title: input.title,
			description: input.description,
			// The first Open Graph image, with its text alternative (`twitter:image:alt`).
			images: [{ url: images[0]?.url ?? image.url, alt: images[0]?.alt ?? image.alt }],
		},
	};
}

/**
 * A title without the brand (" · Apercura" after it, "Apercura · " before it). A candidate to
 * try before a less detailed one: the brand is the first thing a long title gives up, since
 * search engines print the site name beside the result anyway.
 */
export function withoutBrand(title: string): string {
	const suffix = ` · ${BRAND}`;
	const prefix = `${BRAND} · `;
	if (title.endsWith(suffix)) return title.slice(0, -suffix.length);
	if (title.startsWith(prefix)) return title.slice(prefix.length);
	return title;
}

/**
 * A title from the most to the least detailed candidate: the first that fits
 * TITLE_MAX, else the shortest, cut at a word boundary (`fitText`) when even
 * that one is too long (a very long name).
 */
export function pickTitle(candidates: readonly string[]): string {
	const fitting = candidates.find((candidate) => candidate.length <= TITLE_MAX);
	if (fitting !== undefined) return fitting;
	const shortest = [...candidates].sort((a, b) => a.length - b.length)[0];
	return shortest === undefined ? BRAND : fitText([shortest], TITLE_MAX);
}
