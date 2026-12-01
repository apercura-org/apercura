import { LOCALE_PREFIXES, LOCALES, type Locale, MARKET_LOCALES, marketOf } from "~/i18n/locales";

/**
 * The file names of the Open Graph images, outside the locales (`/og/…`). Plain data with no
 * framework import: the routes, the metadata and the tests share them.
 *
 * Every image is printed in the language of the page that shares it, from its locale's catalog:
 * France's in French keep their names (`/og/annuaire.png`, `/og/medecin.png`), every other
 * locale's are marked with its path segment, as the practitioner cards are with their market's
 * (`/og/gb.annuaire.png`, `/og/fr-en.medecin.png`, `/og/ch-fr.annuaire.png`).
 */

/** The generic images: one per profession of France's register, and the directory's. */
export const OG_IMAGES = [
	"medecin",
	"chirurgien-dentiste",
	"sage-femme",
	"infirmier",
	"annuaire",
] as const;

export type OgImage = (typeof OG_IMAGES)[number];

/**
 * The generic images of a locale: France's professions in the languages of France's pages (the
 * profession images speak of France's practitioners), the directory's in every locale.
 */
export function ogImagesOf(locale: Locale): readonly OgImage[] {
	return marketOf(locale) === "FR" ? OG_IMAGES : ["annuaire"];
}

/** The path segment of a locale (`fr`, `fr-en`, `gb`, `ch-fr`). */
const segmentOf = (locale: Locale) => LOCALE_PREFIXES[locale].slice(1);

/** The locales whose files carry their segment: all but France's French. */
const MARKED_LOCALES = LOCALES.filter((locale) => locale !== "fr");

/** The file of a generic image in a locale (`annuaire.png`, `gb.annuaire.png`). */
export function ogImageFile(image: OgImage, locale: Locale): string {
	return locale === "fr" ? `${image}.png` : `${segmentOf(locale)}.${image}.png`;
}

/** The image and the locale a file names, or null for any other file (never a fallback). */
export function parseOgImageFile(file: string): { image: OgImage; locale: Locale } | null {
	if (!file.endsWith(".png")) return null;
	const name = file.slice(0, -4);
	const dot = name.indexOf(".");
	const locale =
		dot < 0
			? "fr"
			: MARKED_LOCALES.find((candidate) => segmentOf(candidate) === name.slice(0, dot));
	const image = name.slice(dot + 1);
	if (!locale || !(ogImagesOf(locale) as readonly string[]).includes(image)) return null;
	return { image: image as OgImage, locale };
}

/** Every generic image file, for the build to prerender. */
export function ogImageFiles(): string[] {
	return LOCALES.flatMap((locale) => ogImagesOf(locale).map((image) => ogImageFile(image, locale)));
}

/**
 * The segment naming a page's own card in a locale (a practitioner's, an establishment's), without
 * its extension: `market` (the page's segment marked with its market, `gb.{slug}`, or the bare slug
 * for France and the markets whose keys tell them apart) in the market's own locale, else the slug
 * marked with the locale's segment (`fr-en.{slug}`, `ch-fr.{slug}`): the card is then printed in
 * that language.
 */
export function localizedCardSegment(locale: Locale, market: string, slug: string): string {
	return locale === MARKET_LOCALES[marketOf(locale)] ? market : `${segmentOf(locale)}.${slug}`;
}

/**
 * The locale a card segment is marked with and the rest of it, when it is marked with a locale
 * that is not its market's own (`fr-en.camille-exemple-19999990013`); null otherwise (the segment
 * is then the card of the market's own locale).
 */
export function parseLocalizedCardSegment(
	segment: string,
): { locale: Locale; slug: string } | null {
	const dot = segment.indexOf(".");
	if (dot < 0) return null;
	const locale = LOCALES.find(
		(candidate) =>
			candidate !== MARKET_LOCALES[marketOf(candidate)] &&
			segmentOf(candidate) === segment.slice(0, dot),
	);
	return locale ? { locale, slug: segment.slice(dot + 1) } : null;
}
