import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { getTranslations } from "next-intl/server";
import { LOCALE_TAGS, type Locale } from "~/i18n/locales";
import { getTaxonomyLabels } from "~/lib/labels";
import { localizedCardSegment } from "~/lib/og-files";
import { establishmentOgImageUrl, type OwnOgImage, shortPlaceName } from "~/lib/seo";
import { cacheTags } from "~/server/cache-tags";
import { type EstablishmentPage, getEstablishment } from "~/server/queries/establishment";
import { renderCard } from "./card";

/**
 * The Open Graph image of one establishment page (`/og/etablissement/{segment}.png`, ./card): its
 * name, its kind, its commune and its FINESS number, in the language of the page that shares it
 * (France's French under the page's slug, another of France's locales under its segment,
 * `fr-en.{slug}`: ~/lib/og-files). Cached as the page itself is (`getEstablishment`: the site's
 * tag, weekly), so it is rendered once per page and language until the site changes.
 */

/** The page an image names: by its slug, else by its FINESS number when it was renamed. */
async function establishmentOf(slug: string, finess: string): Promise<EstablishmentPage | null> {
	const found = await getEstablishment(slug, finess);
	if (found.kind === "found") return found.page;
	if (found.kind === "moved") {
		const moved = await getEstablishment(found.slug, finess);
		return moved.kind === "found" ? moved.page : null;
	}
	return null;
}

/** What the card prints and its text alternative say of the page, in `locale`. */
async function establishmentCard(page: EstablishmentPage, locale: Locale) {
	const labels = await getTaxonomyLabels(locale);
	// An establishment of FINESS+ by its kind ("Pharmacie", "EHPAD", #323), else the kind of place.
	const own = page.establishment
		? labels.occupation(page.establishment.listingSlug, "other", page.establishment.professionCode)
		: null;
	return {
		name: page.name,
		occupation: own ?? labels.practiceKind(page.kind) ?? "",
		place: page.commune ? shortPlaceName(page.commune.name) : null,
	};
}

/** The page's own image for its metadata in `locale`: the card's URL and its text alternative. */
export async function establishmentOgImageOf(
	page: EstablishmentPage,
	locale: Locale,
): Promise<OwnOgImage> {
	const card = await establishmentCard(page, locale);
	const t = await getTranslations({ locale, namespace: "OgImage" });
	const values = { ...card, place: card.place ?? "" };
	// A kind the taxonomy does not name: the name and the place alone.
	const alt = !card.occupation
		? [card.name, card.place].filter(Boolean).join(", ")
		: card.place
			? t("practitioner.alt", values)
			: t("practitioner.altNoPlace", values);
	return {
		url: establishmentOgImageUrl(localizedCardSegment(locale, page.slug, page.slug)),
		alt,
	};
}

/** The PNG of an establishment's card in `locale`, or null when there is no page to share. */
export async function establishmentOgImage(
	slug: string,
	finess: string,
	locale: Locale,
): Promise<Uint8Array | null> {
	"use cache";
	cacheTag(cacheTags.coarse.site);
	cacheLife("weeks");
	const page = await establishmentOf(slug, finess);
	if (!page) return null;
	cacheTag(cacheTags.site(page.siteId));
	const [card, t, tPage] = await Promise.all([
		establishmentCard(page, locale),
		getTranslations({ locale, namespace: "OgImage" }),
		getTranslations({ locale, namespace: "Establishment" }),
	]);
	return renderCard({
		lang: LOCALE_TAGS[locale],
		runningHead: t("runningHead"),
		...card,
		footer: t("footer"),
		folio: tPage("folio", { finess: page.finessEt }),
		photo: null,
	});
}
