import "server-only";

import { type DutyMarket, dutyMarketOf, hasDutyAhead } from "@apercura/core/duty";
import { instantToLocalDate } from "@apercura/core/time";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import { marketOf } from "~/i18n/locales";
import type { Href } from "~/i18n/navigation";
import { type Locale, routing } from "~/i18n/routing";
import { euphonic } from "~/lib/euphony";
import type { PlaceText } from "~/lib/places";
import { DESCRIPTION_MAX, fitText, pageMetadata, pickTitle } from "~/lib/seo";
import { dutyRequestNow } from "./duty-clock";
import type { DutyEntries } from "./queries/duty";

/*
 * What the three live pages of on-duty pharmacies (a market's, a department's, a commune's)
 * share: the market and the request's instant, and their metadata. The guide pages (no rota
 * there) are `./duty-guide`'s.
 */

export type DutyContext = {
	locale: Locale;
	country: string;
	market: DutyMarket;
	/** The instant of the request (UTC ms). */
	now: number;
	/** Its local day in the market's time zone (`YYYY-MM-DD`): the cache key of the slots read. */
	day: string;
};

/** The market of the page's locale, and its rota: null for a market without one (a guide hub). */
export function dutyMarketContext(requested: string): DutyMarketContext {
	const locale: Locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
	const country = marketOf(locale);
	return { locale, country, market: dutyMarketOf(country) };
}

export type DutyMarketContext = Omit<DutyContext, "now" | "day" | "market"> & {
	market: DutyMarket | null;
};

/** The context of a live page: its market has a rota (`dutyPlaceLevel` said so). */
export function liveMarket(base: DutyMarketContext): Omit<DutyContext, "now" | "day"> {
	if (!base.market) notFound();
	return { ...base, market: base.market };
}

/**
 * The request's instant, once the page has decided its status (404, 308) from the URL: from
 * here the page is rendered for each request (`connection`), so what is on duty is the time of
 * the request, never of a build. Called after every `notFound()` and redirect, as a response
 * whose rendering reached a request-time API has started streaming and would answer 200.
 */
export async function dutyContext(base: Omit<DutyContext, "now" | "day">): Promise<DutyContext> {
	await connection();
	const now = await dutyRequestNow();
	return { ...base, now, day: instantToLocalDate(now, base.market.timeZone).toString() };
}

/**
 * The page's metadata: indexed only while it has a pharmacy on duty now or on a day it shows,
 * `noindex` otherwise (it then only says when to look again); a market's hub always.
 */
export async function dutyMetadata(input: {
	context: DutyContext;
	href: Href;
	/** The area in the page's sentences. */
	place: PlaceText;
	/** A shorter name of the area, for a title over the length a result shows. */
	shortPlace?: PlaceText;
	data: DutyEntries;
	/** A market's hub: indexed whatever its rota says (it also says who to ask, `DUTY_INFO`). */
	hub?: boolean;
}): Promise<Metadata> {
	const { locale, market, now } = input.context;
	const t = euphonic(await getTranslations({ locale, namespace: "Duty" }), locale);
	const short = input.shortPlace ?? input.place;
	return pageMetadata({
		locale,
		href: input.href,
		title: pickTitle([
			t("metaTitle", input.place),
			t("metaTitle", short),
			t("metaTitleShort", short),
		]),
		description: fitText([t("metaDescription", input.place)], DESCRIPTION_MAX),
		indexable: input.hub === true || hasDutyAhead(input.data.entries, now, market.timeZone),
	});
}
