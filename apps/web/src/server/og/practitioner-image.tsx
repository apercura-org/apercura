import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { getTranslations } from "next-intl/server";
import { LOCALE_TAGS, type Locale } from "~/i18n/locales";
import { genderOf, getTaxonomyLabels } from "~/lib/labels";
import { professionSlugOf } from "~/lib/market";
import { listsPractices } from "~/lib/markets";
import { localizedCardSegment } from "~/lib/og-files";
import { placeName } from "~/lib/places";
import { displayId, marketSegmentOf, type PractitionerKey } from "~/lib/practitioner-key";
import { type OwnOgImage, practitionerOgImageUrl, shortPlaceName } from "~/lib/seo";
import { cacheTags } from "~/server/cache-tags";
import { getPractitionerPage } from "~/server/queries/practitioner";
import { getStorage, storageConfigured } from "~/server/storage";
import { renderCard } from "./card";

/**
 * The Open Graph image of one practitioner page (`/og/praticien/{segment}.png`, ./card): name,
 * profession or specialty, commune and the Apercura lockup, in the language of the page that
 * shares it (the market's own under its segment, `gb.{slug}`, another of the market's locales
 * under its own, `fr-en.{slug}`, `ch-fr.{slug}`: ~/lib/og-files). The photo only when the owner
 * published one on the page. Rendered once per language and cached with the page's own tags, so
 * an import or an owner's edit that changes the page renders it again.
 */

/** The identity of a page in its market (what an image URL names). */
export type OgKey = Pick<PractitionerKey, "country" | "idScheme" | "nationalId">;

/** What the image prints, and its text alternative. */
export type PractitionerCard = {
	name: string;
	occupation: string;
	place: string | null;
	rpps: string;
	photoKey: string | null;
};

/**
 * The card of a practitioner page in `locale` (one of its market's), or null when there is no
 * page to share: unknown, removed, or withheld while a removal request is checked.
 */
export async function practitionerCard(
	key: OgKey,
	locale: Locale,
): Promise<PractitionerCard | null> {
	const page = await getPractitionerPage(key);
	if (!page || page.payload.withheld) return null;
	const { payload } = page;
	const labels = await getTaxonomyLabels(locale);
	const t = await getTranslations({ locale, namespace: "PractitionerPage" });
	const gender = genderOf(payload.civilityCode);
	const profession =
		labels.profession(professionSlugOf(payload.professionCode), gender) ?? t("unknownProfession");
	return {
		name: labels.personName(payload),
		occupation:
			labels.occupation(payload.listingSlug, gender, payload.professionCode) ?? profession,
		place: (() => {
			// A London practice is listed in its borough, without a town.
			const locality = page.commune ?? (listsPractices(payload.country) ? page.department : null);
			return locality ? shortPlaceName(placeName(locality, locale)) : null;
		})(),
		rpps: displayId(payload),
		photoKey: payload.profile?.photoKey ?? null,
	};
}

/**
 * The page's own image for its metadata in `locale`: the card's URL in that language and its
 * text alternative, or null when there is no card (the page then shows its generic image).
 */
export async function practitionerOgImageOf(
	key: OgKey,
	slug: string,
	locale: Locale,
): Promise<OwnOgImage | null> {
	const card = await practitionerCard(key, locale);
	if (!card) return null;
	const t = await getTranslations({ locale, namespace: "OgImage" });
	const values = { name: card.name, occupation: card.occupation, place: card.place ?? "" };
	return {
		url: practitionerOgImageUrl(
			localizedCardSegment(locale, marketSegmentOf(key.country, slug), slug),
		),
		alt: card.place ? t("practitioner.alt", values) : t("practitioner.altNoPlace", values),
	};
}

/** The owner's published photo as a PNG data URL (the renderer reads no WebP), or null. */
async function photoDataUrl(key: string | null): Promise<string | null> {
	if (!key || !storageConfigured()) return null;
	try {
		const object = await getStorage().get(key);
		if (!object) return null;
		const { default: sharp } = await import("sharp");
		const png = await sharp(object.body).resize(280, 280, { fit: "cover" }).png().toBuffer();
		return `data:image/png;base64,${png.toString("base64")}`;
	} catch {
		// No photo rather than no image.
		return null;
	}
}

/**
 * The PNG of a practitioner's card in `locale`, cached until the page's tags expire: the
 * practitioner's own (`practitioner:{id}`, or the coarse `practitioner:*`) and those of the
 * page's commune and listing, carried over from `getPractitionerPage`.
 */
export async function practitionerOgImage(key: OgKey, locale: Locale): Promise<Uint8Array | null> {
	"use cache";
	cacheTag(cacheTags.coarse.practitioner);
	const card = await practitionerCard(key, locale);
	if (!card) {
		// Same as the page's own miss: a page can appear with the next import.
		cacheLife("days");
		return null;
	}
	cacheLife("max");
	const page = await getPractitionerPage(key);
	if (page) cacheTag(cacheTags.practitioner(page.practitionerId));

	const [t, photo] = await Promise.all([
		getTranslations({ locale, namespace: "OgImage" }),
		photoDataUrl(card.photoKey),
	]);
	return renderCard({
		lang: LOCALE_TAGS[locale],
		runningHead: t("runningHead"),
		name: card.name,
		occupation: card.occupation,
		place: card.place,
		footer: t("footer"),
		folio: t("practitioner.folio", { rpps: card.rpps }),
		photo,
	});
}
