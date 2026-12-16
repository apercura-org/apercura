import "server-only";

import { withoutTrunkZero } from "@apercura/core";
import {
	type DutyGuide,
	type DutyMarket,
	dutyBoard,
	dutyGuide,
	dutyInfoOf,
	dutyMarketOf,
	dutyPlaceLevel,
	type ResolvedChannel,
} from "@apercura/core/duty";
import { instantToLocalDate } from "@apercura/core/time";
import { getTranslations } from "next-intl/server";
import { hostOf, marketTexts, urlFor } from "~/components/duty/duty-guide";
import { dutyLinkOf } from "~/components/duty/duty-link";
import { type Locale, marketOf } from "~/i18n/locales";
import type { Href } from "~/i18n/navigation";
import { forListing, mixedCount } from "~/lib/croatian-wording";
import { dutyAddressLine, dutyHours, endsAfterToday } from "~/lib/duty-view";
import { euphonic } from "~/lib/euphony";
import { getTaxonomyLabels } from "~/lib/labels";
import { isDepartmentSlug, isPlaceSlug, placeInText, placeName } from "~/lib/places";
import { formatPhone } from "~/lib/practitioner-view";
import { absoluteUrl, siteOrigin } from "~/lib/site-url";
import { slotParts, slotTime } from "~/lib/slot-format";
import { TOWN_FRAME_SIZE, type TownDuty, type TownWidget, townWidgetPath } from "~/lib/town-widget";
import { cardSnippet, linkSnippet, type WidgetTheme } from "~/lib/widget";
import { dutyScopeOf } from "./duty-guide";
import { dutySourcesOf, getDutyEntries } from "./queries/duty";
import { getPlaceHub } from "./queries/hubs";
import { placeSlugs, resolvePlace } from "./queries/places";
import type { PlaceRef } from "./queries/types";

/*
 * The frame a town hall puts on its own site (`/{locale}/widget/commune/{department}/{town}`,
 * ~/lib/town-widget), and what the page `/sur-votre-site` gives it to paste. Written for each
 * request from the cached reads of the town's public pages (its hub, its pharmacies on duty), so
 * with their tags and their figures, and never more than they print.
 */

export type TownWidgetAnswer =
	| { kind: "town"; widget: TownWidget }
	| { kind: "redirect"; path: string }
	| { kind: "missing" };

type Town = { department: PlaceRef; place: PlaceRef | null; isCity: boolean };

/** The directory's page of a town, or of a department. */
const hubHref = ({ department, place }: Pick<Town, "department" | "place">): Href =>
	place
		? {
				pathname: "/annuaire/[dept]/[commune]",
				params: { dept: department.slug, commune: place.slug },
			}
		: { pathname: "/annuaire/[dept]", params: { dept: department.slug } };

/** The `Duty`, `DutyInfo`, `Directory` and `Listing` texts, as the pages read them. */
async function textsOf(locale: Locale) {
	const [directory, listing, duty, guide, widget] = await Promise.all([
		getTranslations({ locale, namespace: "Directory" }),
		getTranslations({ locale, namespace: "Listing" }),
		getTranslations({ locale, namespace: "Duty" }),
		getTranslations({ locale, namespace: "DutyInfo" }),
		getTranslations({ locale, namespace: "Widget" }),
	]);
	return {
		directory: euphonic(directory, locale),
		listing: euphonic(listing, locale),
		duty: euphonic(duty, locale),
		guide: euphonic(guide, locale),
		widget: euphonic(widget, locale),
	};
}

type Texts = Awaited<ReturnType<typeof textsOf>>;

/**
 * The frame of a directory place at `nowMs`, under the slugs and redirects of its public page. A
 * town without a practitioner has no public page: its frame says so, and leads to its
 * department's.
 */
export async function readTownWidget(
	locale: Locale,
	departmentSlug: string,
	placeSlug: string | null,
	nowMs: number,
): Promise<TownWidgetAnswer> {
	const country = marketOf(locale);
	if (
		!isDepartmentSlug(departmentSlug, country) ||
		(placeSlug !== null && !isPlaceSlug(placeSlug))
	) {
		return { kind: "missing" };
	}
	const town = await resolvePlace(country, departmentSlug, placeSlug);
	if (town.kind === "not_found") return { kind: "missing" };
	if (town.kind === "moved") {
		return {
			kind: "redirect",
			path: townWidgetPath(locale, town.departmentSlug, town.placeSlug),
		};
	}

	const texts = await textsOf(locale);
	const labels = await getTaxonomyLabels(locale);
	const tSource = await getTranslations({ locale, namespace: "Practitioner.source" });
	const tSite = await getTranslations({ locale, namespace: "Site.footerNav" });
	const tLink = await getTranslations({ locale, namespace: "Astryx.link" });
	const name = placeInText(town.place ?? town.department, locale, texts.listing);
	const hub = await getPlaceHub(country, town.place ?? town.department, town.isCity);
	const listings = hub.listings.filter((listing) => listing.practitionerCount > 0);
	const count = mixedCount(texts.listing, country);
	// The public pages credit each listing's own register (France's establishments are FINESS's).
	const registers = new Set(
		listings.map(({ listingSlug }) => forListing(texts.listing, listingSlug)("facts.sources")),
	);
	const info = dutyInfoOf(country);
	// A market without pharmacy pages has no page of a place: what its own page says.
	const level = dutyPlaceLevel(country, town.department.code);
	const guide = info && dutyGuide(info, level ? dutyScopeOf(town.department) : null);

	return {
		kind: "town",
		widget: {
			title: texts.directory("placeTitle", name),
			lead:
				hub.total > 0
					? texts.directory("placeLead", { count: hub.total, ...name })
					: texts.widget("town.none", name),
			emergency: guide && (await emergencyOf(locale, country, guide, texts)),
			duty: guide && (await dutyOf(locale, country, town, guide, texts, nowMs)),
			listings: {
				heading: texts.directory("specialtiesHeading"),
				items: listings.map(({ listingSlug, practitionerCount }) => ({
					label: labels.listing(listingSlug) ?? listingSlug,
					count: count(practitionerCount, listingSlug),
					url: absoluteUrl(
						{
							pathname: "/[specialite]/[dept]/[[...rest]]",
							params: {
								specialite: listingSlug,
								dept: town.department.slug,
								rest: town.place ? [town.place.slug] : undefined,
							},
						},
						locale,
					),
				})),
			},
			others: (others) => texts.widget("town.others", { count: others }),
			page:
				hub.total > 0
					? { url: absoluteUrl(hubHref(town), locale), label: texts.widget("seePage") }
					: await pageAbove(locale, country, town, texts),
			source: {
				label: tSource("label"),
				names: registers.size > 0 ? [...registers] : [texts.listing("facts.sources")],
				data: { url: absoluteUrl("/donnees", locale), label: tSite("data") },
			},
			newTab: tLink("newTab"),
		},
	};
}

/** The nearest page above a place without one: its department's, else the market's directory. */
async function pageAbove(locale: Locale, country: string, town: Town, texts: Texts) {
	const { department } = town;
	const listed = town.place && (await getPlaceHub(country, department, false)).total > 0;
	return listed
		? {
				url: absoluteUrl(hubHref({ department, place: null }), locale),
				label: texts.directory("placeTitle", placeInText(department, locale, texts.listing)),
			}
		: { url: absoluteUrl("/annuaire", locale), label: texts.directory("title") };
}

async function emergencyOf(
	locale: Locale,
	country: string,
	guide: DutyGuide,
	texts: Texts,
): Promise<TownWidget["emergency"]> {
	const tm = await marketTexts(locale);
	return {
		heading: texts.guide("emergencyHeading"),
		numbers: guide.emergency.map(({ number, dial, label, detail }) => ({
			number,
			dial: dial ?? null,
			label: texts.guide(`emergency.${label}`),
			detail:
				detail && tm.has(`${country}.emergency.${detail}`)
					? tm(`${country}.emergency.${detail}`)
					: null,
		})),
	};
}

/**
 * The pharmacies on duty as the place's own page gives them: the rota where one covers it, else
 * that Apercura does not receive it, and the official services to ask.
 */
async function dutyOf(
	locale: Locale,
	country: string,
	town: Town,
	guide: DutyGuide,
	texts: Texts,
	nowMs: number,
): Promise<TownDuty> {
	const { department, place } = town;
	const level = dutyPlaceLevel(country, department.code);
	const target = await dutyLinkOf(locale, { department, commune: place });
	const link = { url: absoluteUrl(target.href, locale), label: target.text };
	const name = placeInText(place ?? department, locale, texts.listing);
	const market = dutyMarketOf(country);
	if (level === "live" && market) {
		return {
			heading: texts.duty("title", name),
			link,
			...(await rotaOf(locale, country, market, town, texts.duty, nowMs)),
		};
	}
	const tm = await marketTexts(locale);
	const channelText = (channel: ResolvedChannel, part: "detail" | "coverage" | "price") => {
		const key = `${country}.channels.${channel.key}.${part}`;
		return tm.has(key) ? tm(key, { name: channel.name ?? "" }) : null;
	};
	return {
		kind: "guide",
		heading: texts.guide("title", name),
		link,
		notice: level ? texts.guide("noRota", name) : texts.guide("hubNotice"),
		channels: guide.channels.map((channel) => {
			const price = channelText(channel, "price");
			const url = urlFor(channel, locale);
			const sms = channel.kind === "sms";
			return {
				label: tm(`${country}.channels.${channel.key}.label`, { name: channel.name ?? "" }),
				details: [
					channelText(channel, "detail"),
					price && `${texts.guide("price")} ${price}`,
					channel.unconfirmed ? channelText(channel, "coverage") : null,
				].filter((line) => line !== null),
				links: [
					...(channel.dial && channel.number
						? [
								{
									url: `${sms ? "sms" : "tel"}:${channel.dial}`,
									label: texts.guide(sms ? "text" : "call", { number: channel.number }),
								},
							]
						: []),
					...(url ? [{ url, label: texts.guide("open", { site: hostOf(url) }) }] : []),
				],
			};
		}),
	};
}

/** The rota of a covered place at the time of the request: on duty now, or the next duty. */
async function rotaOf(
	locale: Locale,
	country: string,
	{ timeZone, emergencyNumbers }: DutyMarket,
	{ department, place }: Town,
	t: Texts["duty"],
	nowMs: number,
) {
	const { entries, fetchedAt } = await getDutyEntries(
		country,
		place ? { kind: "commune", place } : { kind: "department", place: department },
		instantToLocalDate(nowMs, timeZone).toString(),
	);
	const board = dutyBoard(entries, nowMs, timeZone);
	const clock = slotParts(nowMs, timeZone, locale);
	const [first] = board.next;
	const next = first ? slotParts(first.startsAt, timeZone, locale) : null;
	const sources = dutySourcesOf(country, entries);
	const read = fetchedAt ? slotParts(Date.parse(fetchedAt), timeZone, locale) : null;
	return {
		kind: "live" as const,
		notice: t("notice", {
			numbers: new Intl.ListFormat(locale, { type: "disjunction" }).format(emergencyNumbers),
		}),
		now: `${t("nowHeading")} · ${t("nowIntro", { time: slotTime(clock), date: clock.dateNoYear })}`,
		pharmacies: board.now.map((entry) => {
			const time = dutyHours(entry, timeZone).closes;
			return {
				name: entry.name,
				url: entry.page
					? absoluteUrl(
							{ pathname: "/praticien/[slug]", params: { slug: entry.page.slug } },
							locale,
						)
					: null,
				when: t(endsAfterToday(entry, timeZone, board.today) ? "untilNextDay" : "until", { time }),
				address: dutyAddressLine(entry, placeName(entry.place, locale)) || null,
				phone: entry.phone
					? {
							url: `tel:${withoutTrunkZero(entry.phone)}`,
							label: t("call", { phone: formatPhone(entry.phone) }),
						}
					: null,
				noPhone: t("noPhone"),
			};
		}),
		none: [
			t("noneNowTitle"),
			next ? t("noneNowNext", { date: next.dateNoYear, time: slotTime(next) }) : t("noneNowLater"),
			// A rota names a few pharmacies for a whole area: the nearest may be in another town.
			t("emptyBody"),
		],
		notes: sources.flatMap((source) => {
			const key = `hoursNote.${source.id}` as "hoursNote.cy-diimereyonta";
			return t.has(key) ? [t(key)] : [];
		}),
		sourceLabel: t("sourceLabel"),
		sources: sources.map((source) => ({
			url: source.url,
			label: source.attribution ?? `${source.name}: ${source.publisher}`,
		})),
		updated: read && { label: t("updatedLabel"), text: `${read.date}, ${slotTime(read)}` },
	};
}

/** What `/sur-votre-site` gives a town to paste, in one language. */
export type TownEmbed = {
	/** The place's name, as its public page titles it. */
	title: string;
	/** Built here: the browser needs none of ~/lib/widget. */
	frames: Record<WidgetTheme, string>;
	/** For a site that accepts no frame. */
	link: string;
};

/** The snippets of the directory place `placeId` of the locale's market; null when it has none. */
export async function readTownEmbed(locale: Locale, placeId: number): Promise<TownEmbed | null> {
	const country = marketOf(locale);
	const slugs = await placeSlugs(country, placeId);
	let town = slugs && (await resolvePlace(country, slugs.department, slugs.place));
	// A city that is its own department (Paris, Berlin).
	if (town?.kind === "moved") {
		town = await resolvePlace(country, town.departmentSlug, town.placeSlug);
	}
	if (town?.kind !== "found") return null;
	const { directory, listing } = await textsOf(locale);
	const { department, place, isCity } = town;
	const title = directory("placeTitle", placeInText(place ?? department, locale, listing));
	const hub = await getPlaceHub(country, place ?? department, isCity);
	const url = `${siteOrigin()}${townWidgetPath(locale, department.slug, place?.slug ?? null)}`;
	const frame = (theme: WidgetTheme) => cardSnippet({ url, title, theme, size: TOWN_FRAME_SIZE });
	return {
		title,
		frames: { light: frame("light"), dark: frame("dark"), auto: frame("auto") },
		// A town without a practitioner has no public page: the link opens the frame itself.
		link: linkSnippet({
			url: hub.total > 0 ? absoluteUrl(hubHref(town), locale) : url,
			label: title,
		}),
	};
}
