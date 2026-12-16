import { dutyMarketOf, dutyPlaceLevel } from "@apercura/core/duty";
import { getTranslations } from "next-intl/server";
import { marketOf } from "~/i18n/locales";
import { type Href, Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { euphonic } from "~/lib/euphony";
import { isDepartmentCity, placeInText } from "~/lib/places";
import { standaloneLink } from "~/lib/rhythm";
import type { PlaceRef } from "~/server/queries/types";

type DutyPlaces = {
	department?: PlaceRef | null;
	/** A commune of `department`, for its own page. */
	commune?: PlaceRef | null;
};

/**
 * Where a place's pharmacies on duty are told, and the link's words: the market's page, or a
 * department's or a commune's. Where a rota covers the place, its live page ("today and over the
 * next 7 days"); elsewhere, in a market with pharmacy pages, its guide page (who to ask at night
 * and on Sundays); in a market without them, the market's page.
 */
export async function dutyLinkOf(
	locale: Locale,
	{ department = null, commune = null }: DutyPlaces,
): Promise<{ href: Href; text: string }> {
	const country = marketOf(locale);
	const level = department ? dutyPlaceLevel(country, department.code) : null;
	// A city whose page is its department's (Paris, Berlin) links to the department's.
	const town = commune && !isDepartmentCity(country, commune.code) ? commune : null;
	// A place without a page of its own (a market without pharmacy pages) links to the market's.
	const area = department && level ? (town ?? department) : null;
	// The market's page is live where the market has a rota (Spain's, though it covers a few cities).
	const live = area ? level === "live" : dutyMarketOf(country) !== null;
	const tLive = euphonic(await getTranslations({ locale, namespace: "Duty" }), locale);
	const tGuide = euphonic(await getTranslations({ locale, namespace: "DutyInfo" }), locale);
	const tListing = euphonic(await getTranslations({ locale, namespace: "Listing" }), locale);
	const href: Href =
		area && department && town
			? {
					pathname: "/pharmacie-de-garde/[dept]/[commune]",
					params: { dept: department.slug, commune: town.slug },
				}
			: area && department
				? { pathname: "/pharmacie-de-garde/[dept]", params: { dept: department.slug } }
				: "/pharmacie-de-garde";
	const place = area ? placeInText(area, locale, tListing) : null;
	const text =
		place === null
			? live
				? tLive("link")
				: tGuide("link")
			: live
				? tLive("linkIn", place)
				: tGuide("linkIn", place);
	return { href, text };
}

/**
 * The link to the pharmacies on duty (`dutyLinkOf`). Static, so a cached page may carry it: the
 * page it opens says who is on duty at the time it is read.
 */
export async function DutyLink({
	locale,
	department,
	commune,
	className,
}: DutyPlaces & { locale: Locale; className?: string }) {
	const { href, text } = await dutyLinkOf(locale, { department, commune });
	return (
		<p className={className}>
			<Link href={href} className={`link ${standaloneLink} font-semibold`}>
				{text}
			</Link>
		</p>
	);
}
