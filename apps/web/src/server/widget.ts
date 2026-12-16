import "server-only";

import { practitionerRoute } from "@apercura/core";
import { hasOpeningHours } from "@apercura/core/schedule";
import { instantToLocalDate, isoWeekday } from "@apercura/core/time";
import { getTranslations } from "next-intl/server";
import { type Locale, MARKET_LOCALES, type MarketCountry, marketLanguages } from "~/i18n/locales";
import { genderOf, getTaxonomyLabels } from "~/lib/labels";
import { listsPractices } from "~/lib/markets";
import { identityOf, parsePractitionerKey } from "~/lib/practitioner-key";
import { isInstitutionPage, pageSites, professionKindSlugOf } from "~/lib/practitioner-page-facts";
import { isWholeDay, pageAbsence, rangeText, weekdayLabel } from "~/lib/schedule-text";
import { absoluteUrl, siteOrigin } from "~/lib/site-url";
import { slotParts, slotTime } from "~/lib/slot-format";
import {
	buttonSnippet,
	cardSnippet,
	type WidgetCard,
	type WidgetTheme,
	widgetPath,
} from "~/lib/widget";
import { getPractitionerPage, type PractitionerPage } from "~/server/queries/practitioner";
import { getPractitionerSchedule } from "~/server/queries/schedule";
import { type PlaceHours, statesHours } from "~/server/schedule/read";
import { scheduleTimeZone } from "~/server/schedule/time-zone";

/*
 * The card a practitioner embeds on their own site (`/{locale}/widget/praticien/{slug}`,
 * ~/lib/widget), and what the share kit gives them to paste. Written for each request from the
 * cached reads of the public page, so with that page's tags: what its owner hides or removes
 * leaves both at once.
 */

export type Widget =
	| { kind: "card"; title: string; card: WidgetCard }
	| { kind: "redirect"; path: string }
	| { kind: "missing" };

/** Only a page its owner claimed and published: the others never asked to be shown elsewhere. */
async function embeddablePage(locale: Locale, slug: string): Promise<PractitionerPage | null> {
	const key = parsePractitionerKey(locale, slug);
	const page = key ? await getPractitionerPage(identityOf(key)) : null;
	if (!page || page.payload.withheld) return null;
	return page.payload.claimStatus === "claimed" && page.payload.profile !== null ? page : null;
}

/** The public page's address; with its booking panel open while patients can book. */
function pageLink(page: PractitionerPage, locale: Locale): string {
	const url = absoluteUrl({ pathname: "/praticien/[slug]", params: { slug: page.slug } }, locale);
	return page.booking.open ? `${url}?rdv=1` : url;
}

async function titleOf(page: PractitionerPage, locale: Locale): Promise<string> {
	const labels = await getTaxonomyLabels(locale);
	const t = await getTranslations({ locale, namespace: "Widget" });
	return t("title", { name: labels.personName(page.payload) });
}

/** The card of a page at `nowMs`: what the page itself prints, and the one place it opens with. */
export async function readWidget(locale: Locale, slug: string, nowMs: number): Promise<Widget> {
	const page = await embeddablePage(locale, slug);
	const decision = practitionerRoute(
		slug,
		page && {
			slug: page.slug,
			indexable: page.indexable,
			activities: page.payload.activities.map((activity) => ({
				practiceKind: activity.practiceKind,
				hasSite: activity.site !== null,
			})),
		},
	);
	if (!page || decision.kind === "not_found") return { kind: "missing" };
	if (decision.kind === "redirect") {
		return { kind: "redirect", path: widgetPath(locale, decision.to) };
	}

	const { payload, booking } = page;
	const labels = await getTaxonomyLabels(locale);
	const t = await getTranslations({ locale, namespace: "Widget" });
	const tPage = await getTranslations({ locale, namespace: "PractitionerPage" });
	const tPractitioner = await getTranslations({ locale, namespace: "Practitioner" });
	const tSchedule = await getTranslations({ locale, namespace: "Schedule" });
	const tShare = await getTranslations({ locale, namespace: "Share" });
	const tLink = await getTranslations({ locale, namespace: "Astryx.link" });

	const gender = genderOf(payload.civilityCode);
	const name = labels.personName(payload);
	// No phone on the card: whether the owner shows one does not matter here.
	const sites = pageSites(payload, { showPhone: false, name });
	const [place] = sites;
	const schedule = await getPractitionerSchedule(payload);
	const running = (schedule?.absences ?? []).filter((absence) => absence.phase === "running");
	const away = running.some(({ siteId }) => siteId === null || siteId === place?.site.id);

	const facts: WidgetCard["facts"] = [];
	// The week's hours mean nothing on a day of absence.
	const hours =
		place && !away && statesHours(place.practiceKind)
			? schedule?.hours.find((item) => item.siteId === place.site.id)
			: undefined;
	if (hours) {
		const region = (page.commune ?? page.department)?.departmentCode ?? null;
		const today = instantToLocalDate(nowMs, scheduleTimeZone(payload.country, region));
		facts.push({
			label: tPractitioner("fields.hours"),
			values: hoursOn(isoWeekday(today), hours, locale, {
				closed: tSchedule("closed"),
				allDay: tSchedule("allDay"),
				byAppointment: tSchedule("byAppointment"),
			}),
		});
	}
	const next =
		booking.open && booking.nextFreeAt && booking.timeZone
			? slotParts(Date.parse(booking.nextFreeAt), booking.timeZone, locale)
			: null;
	// A time just gone by is not said to be free: the next one follows within minutes.
	if (next && booking.nextFreeAt && Date.parse(booking.nextFreeAt) > nowMs) {
		facts.push({
			label: tPage("action.nextSlot"),
			values: [`${next.dateNoYear}, ${slotTime(next)}`],
		});
	}

	return {
		kind: "card",
		title: await titleOf(page, locale),
		card: {
			name,
			profession:
				labels.occupation(payload.listingSlug, gender, payload.professionCode) ??
				labels.profession(professionKindSlugOf(payload.professionCode), gender) ??
				tPage("unknownProfession"),
			address: place?.addressLines.join(", ") || null,
			absences: running.map((absence) => {
				const {
					key,
					values,
					place: at,
				} = pageAbsence(absence, {
					places: sites.map((site) => ({
						siteId: site.site.id,
						name: site.name ?? labels.practiceKind(site.practiceKind) ?? tPage("unnamedPlace"),
					})),
					closes: listsPractices(payload.country) || isInstitutionPage(payload),
					locale,
				});
				return at ? `${tSchedule(key, values)} (${at})` : tSchedule(key, values);
			}),
			facts,
			note: booking.open && !next ? tPage("action.bookNoSlot") : null,
			link: {
				url: pageLink(page, locale),
				label: booking.open ? tPage("action.bookLabel") : t("seePage"),
				newTab: tLink("newTab"),
			},
			signature: `${tShare("badge.lead")} ${tShare("badge.brand")}`,
		},
	};
}

/**
 * The hours of one weekday, named: a card a shared cache kept past midnight still says the truth.
 */
function hoursOn(
	weekday: ReturnType<typeof isoWeekday>,
	hours: PlaceHours,
	locale: Locale,
	words: { closed: string; allDay: string; byAppointment: string },
): string[] {
	const lines: string[] = [];
	if (hasOpeningHours(hours.week)) {
		const ranges = hours.week[weekday] ?? [];
		const text =
			ranges.length === 0
				? words.closed
				: isWholeDay(ranges)
					? words.allDay
					: ranges.map((range) => rangeText(range, locale)).join(", ");
		lines.push(`${weekdayLabel(weekday, locale)} · ${text}`);
	}
	if (hours.byAppointmentOnly) lines.push(words.byAppointment);
	return lines;
}

/** What the share kit offers to paste, in the language of the page patients read. */
export type SiteEmbed = {
	locale: Locale;
	/** The snippets themselves, built here: the browser needs none of ~/lib/widget. */
	button: string;
	cards: Record<WidgetTheme, string>;
};

/**
 * The button and the card of an owner's published page, or null while there is nothing to show.
 * In the owner's language when it is one of their market's (Switzerland, Belgium), else in the
 * market's own: the visitors of their site read it, not they.
 */
export async function readSiteEmbed(
	practitioner: { country: string; slug: string },
	interfaceLocale: Locale,
): Promise<SiteEmbed | null> {
	const country = practitioner.country as MarketCountry;
	const locale = marketLanguages(country).includes(interfaceLocale)
		? interfaceLocale
		: MARKET_LOCALES[country];
	const page = await embeddablePage(locale, practitioner.slug);
	if (!page) return null;
	const t = await getTranslations({ locale, namespace: "Share" });
	const tPage = await getTranslations({ locale, namespace: "PractitionerPage" });
	const card = {
		url: `${siteOrigin()}${widgetPath(locale, page.slug)}`,
		title: await titleOf(page, locale),
	};
	return {
		locale,
		button: buttonSnippet({
			url: pageLink(page, locale),
			label: page.booking.open ? tPage("action.bookLabel") : t("site.pageLabel"),
		}),
		cards: {
			light: cardSnippet({ ...card, theme: "light" }),
			dark: cardSnippet({ ...card, theme: "dark" }),
			auto: cardSnippet({ ...card, theme: "auto" }),
		},
	};
}
