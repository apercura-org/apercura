import "server-only";

import {
	allChannels,
	type DutyAreaScope,
	type DutyGuide,
	dutyGuide,
	dutyInfoOf,
	dutyPharmacyListingOf,
	isDutyCovered,
	type ResolvedChannel,
} from "@apercura/core/duty";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { channelName, marketTexts } from "~/components/duty/duty-guide";
import type { Href } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { euphonic } from "~/lib/euphony";
import type { PlaceText } from "~/lib/places";
import { DESCRIPTION_MAX, fitText, pageMetadata, pickTitle } from "~/lib/seo";
import { getLandingPage, type LandingPage, type NearbyPlace } from "./queries/landing";
import type { PlaceRef } from "./queries/types";

/*
 * The guide pages of on-duty pharmacies: a market's hub without a rota, and a place no rota
 * covers. They say that Apercura does not receive the area's rota, then who to ask
 * (`DUTY_INFO`), and list the place's pharmacies from the directory (its pharmacy listing,
 * `getLandingPage`). Nothing in them depends on the time of the request: they are cached as the
 * listings are, with the listing's tags, and never call `connection()`.
 */

/** The area of the registry a page's place is in: its department's code and its region's. */
export function dutyScopeOf(department: PlaceRef): DutyAreaScope {
	return department.kind === "region"
		? { departmentCode: null, regionCode: department.code }
		: { departmentCode: department.code, regionCode: department.regionCode ?? null };
}

export type DutyGuideData = {
	guide: DutyGuide;
	/** The market's pharmacy listing, null in a market without pharmacy pages. */
	listingSlug: string | null;
	/** The listing's page of the place (its pharmacies, its towns), null without any. */
	landing: LandingPage | null;
	/** How many pharmacies the place has in the directory. */
	count: number;
};

/**
 * The registry's facts for the place (`department`, and its commune `place`), or for the market's
 * hub (both null), with the place's page of the market's pharmacy listing.
 */
export async function getDutyGuideData(input: {
	country: string;
	department: PlaceRef | null;
	place: PlaceRef | null;
	isCity: boolean;
}): Promise<DutyGuideData> {
	const { country, department, place, isCity } = input;
	const info = dutyInfoOf(country);
	if (!info) throw new Error(`No duty registry for ${country}`);
	const guide = dutyGuide(info, department ? dutyScopeOf(department) : null);
	const listingSlug = dutyPharmacyListingOf(country);
	const landing = listingSlug
		? await getLandingPage({
				country,
				listingSlug,
				place: place ?? department,
				isCity,
				page: 1,
			})
		: null;
	return { guide, listingSlug, landing, count: landing?.landing.practitionerCount ?? 0 };
}

/**
 * The channels of a market's areas, for its hub, where a market has no place pages to print them
 * on (Austria's, Belgium's…): each once.
 */
export function hubLocalChannels(country: string): ResolvedChannel[] {
	const info = dutyInfoOf(country);
	if (!info) return [];
	const market = new Set(info.channels.map((channel) => channel.id));
	const seen = new Set<string>();
	return allChannels(info)
		.filter((channel) => !market.has(channel.id))
		.filter((channel) => (seen.has(channel.id) ? false : seen.add(channel.id)))
		.map((channel) => ({ ...channel, unconfirmed: false }));
}

/**
 * The places a guide page links to (a hub's departments or regions, a department's towns, a
 * commune's neighbours), without those a rota covers: their pages are the live ones, linked from
 * the rota's own lists.
 */
export function guideAreas(country: string, nearby: readonly NearbyPlace[]): NearbyPlace[] {
	return nearby.filter(
		(area) =>
			area.practitionerCount > 0 &&
			!isDutyCovered(
				country,
				area.kind === "department" || area.kind === "region" ? area.code : area.departmentCode,
			),
	);
}

/**
 * The metadata of a guide page: indexed when the place has at least one pharmacy page (a
 * market's hub always), its description the number of pharmacies and the main official channel.
 */
export async function dutyGuideMetadata(input: {
	locale: Locale;
	country: string;
	href: Href;
	/** The page's title candidates, longest first (`pickTitle`). */
	titles: readonly string[];
	/** The area in the description's sentence. */
	place: PlaceText;
	data: DutyGuideData;
	indexable: boolean;
}): Promise<Metadata> {
	const { locale, country, data } = input;
	const t = euphonic(await getTranslations({ locale, namespace: "DutyInfo" }), locale);
	const tm = await marketTexts(locale);
	// The main channel: the first that answers by phone, else the first.
	const main = data.guide.channels.find((channel) => channel.number) ?? data.guide.channels[0];
	const channel = main
		? channelName(tm, country, main, (label, number) => t("withNumber", { label, number }))
		: t("emergencyHeading");
	const description =
		data.count > 0
			? t("metaDescription", { count: data.count, ...input.place, channel })
			: t("metaDescriptionNone", { ...input.place, channel });
	return pageMetadata({
		locale,
		href: input.href,
		title: pickTitle(input.titles),
		description: fitText([description], DESCRIPTION_MAX),
		indexable: input.indexable,
	});
}
