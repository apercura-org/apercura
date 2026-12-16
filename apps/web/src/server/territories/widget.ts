import "server-only";
import { SMALL_COUNT } from "@apercura/core/territories";
import { getFormatter, getTranslations } from "next-intl/server";
import { LOCALE_TAGS, type Locale } from "~/i18n/locales";
import { resolveLocale } from "~/lib/locale";
import { locumLabels } from "~/lib/locum-labels";
import { openingText } from "~/lib/opening-text";
import { absoluteUrl, siteOrigin } from "~/lib/site-url";
import { TERRITORY_PAGE_PATH } from "~/lib/territory-page-path";
import {
	TERRITORY_FRAME_SIZE,
	type TerritoryWidget,
	territoryWidgetHtml,
	territoryWidgetPath,
} from "~/lib/territory-widget";
import {
	cardSnippet,
	linkSnippet,
	type WidgetTheme,
	widgetMissingHtml,
	widgetResponse,
	widgetThemeOf,
} from "~/lib/widget";
import { getDb, hasDatabaseUrl } from "~/server/db";
import { territoryArea } from "./area";
import { territoriesOffered } from "./config";
import { territoryOffers } from "./offers";
import { type PublishedTerritory, publishedTerritory } from "./public";

/** The openings a frame lists, the latest published first; the page has them all. */
const FRAME_OPENINGS = 20;

/** What the frame says, from the reads of the public page and never more than it prints. */
async function readWidget(
	locale: Locale,
	territory: PublishedTerritory,
	nowMs: number,
): Promise<TerritoryWidget> {
	const t = await getTranslations({ locale, namespace: "Territories.page" });
	const tWidget = await getTranslations({ locale, namespace: "Widget" });
	const tLink = await getTranslations({ locale, namespace: "Astryx.link" });
	const text = openingText(
		await getTranslations({ locale, namespace: "Openings.common" }),
		await getFormatter({ locale }),
		await locumLabels(locale),
	);
	const db = getDb();
	const { openings, missions } = await territoryOffers(
		db,
		await territoryArea(db, territory.id),
		nowMs,
	);
	return {
		title: t("title", { name: territory.name }),
		openings: openings && {
			heading: t("openings"),
			items: openings.slice(0, FRAME_OPENINGS).map((opening) => ({
				title: text.title(opening),
				details: [
					[
						text.available(opening.available),
						opening.daysPerWeek === null ? null : text.days(opening.daysPerWeek),
						text.cost(opening),
					]
						.filter((detail) => detail !== null)
						.join(" · "),
				],
			})),
			note:
				openings.length === 0
					? t("noOpening")
					: openings.length > FRAME_OPENINGS
						? t("moreOpenings", { count: openings.length - FRAME_OPENINGS })
						: null,
		},
		missions: missions && {
			heading: t("missions"),
			text:
				missions.count === "few"
					? t("fewMissions", { limit: SMALL_COUNT })
					: t("missionCount", { count: missions.count }),
		},
		page: {
			url: absoluteUrl({ pathname: TERRITORY_PAGE_PATH, params: { slug: territory.slug } }, locale),
			label: tWidget("seePage"),
			newTab: tLink("newTab"),
		},
		signature: t("paid", { name: territory.name }),
	};
}

/**
 * The answer of a territory's frame (`/fr/widget/territoire/{slug}?theme=light`): the same 404 for
 * a territory that is unknown, not published yet or suspended, and for a deployment or a market
 * without territories.
 */
export async function answerTerritoryWidget(
	request: Request,
	params: { locale: string; slug: string },
): Promise<Response> {
	const locale = resolveLocale(params.locale);
	const page = {
		lang: LOCALE_TAGS[locale],
		theme: widgetThemeOf(new URL(request.url).searchParams.get("theme")),
	};
	const territory =
		territoriesOffered(locale) && hasDatabaseUrl()
			? await publishedTerritory(getDb(), params.slug)
			: null;
	if (territory) {
		const widget = await readWidget(locale, territory, Date.now());
		return widgetResponse(territoryWidgetHtml(widget, { ...page, title: widget.title }), 200);
	}
	const t = await getTranslations({ locale, namespace: "Widget" });
	const text = t("missing");
	return widgetResponse(widgetMissingHtml(text, { ...page, title: text }), 404);
}

/** What the territory pastes on its site: a link, and its frame in each theme. */
export interface TerritoryEmbed {
	lang: string;
	link: string;
	frames: Record<WidgetTheme, string>;
}

export async function territoryEmbed(
	locale: Locale,
	{ name, slug }: { name: string; slug: string },
): Promise<TerritoryEmbed> {
	const t = await getTranslations({ locale, namespace: "Territories.page" });
	const title = t("title", { name });
	const frame = {
		url: siteOrigin() + territoryWidgetPath(locale, slug),
		title,
		size: TERRITORY_FRAME_SIZE,
	};
	return {
		lang: LOCALE_TAGS[locale],
		link: linkSnippet({
			url: absoluteUrl({ pathname: TERRITORY_PAGE_PATH, params: { slug } }, locale),
			label: title,
		}),
		frames: {
			light: cardSnippet({ ...frame, theme: "light" }),
			dark: cardSnippet({ ...frame, theme: "dark" }),
			auto: cardSnippet({ ...frame, theme: "auto" }),
		},
	};
}
