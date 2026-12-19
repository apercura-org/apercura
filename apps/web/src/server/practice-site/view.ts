import "server-only";
import {
	type AnnouncementParagraph,
	announcementDates,
	parseAnnouncementBody,
} from "@apercura/core/announcements";
import {
	type PracticeSiteSectionKind,
	parsePracticeSiteSections,
} from "@apercura/core/practice-site";
import { feesStated } from "@apercura/core/profile";
import { hasOpeningHours, ISO_WEEKDAYS, showsRangeKinds } from "@apercura/core/schedule";
import { getTranslations } from "next-intl/server";
import { emergencyNumbersText } from "~/lib/emergency-numbers";
import { genderOf, getTaxonomyLabels } from "~/lib/labels";
import { professionFees } from "~/lib/market";
import { ownerContentOf } from "~/lib/owner-content";
import { pageSites, professionKindSlugOf } from "~/lib/practitioner-page-facts";
import { localityOf, marketLabel, PLACES_SHOWN } from "~/lib/practitioner-view";
import { openingHoursInput } from "~/lib/schedule-structured-data";
import {
	absenceMessage,
	civilDateText,
	dayText,
	isWholeDay,
	rangeText,
	timeText,
	weekdayLabel,
} from "~/lib/schedule-text";
import { CONTENT_LANGUAGES } from "~/lib/seo";
import { absoluteUrl, siteOrigin } from "~/lib/site-url";
import {
	graph,
	practitionerNodes,
	practitionerSubjectId,
	webPageNode,
} from "~/lib/structured-data";
import type { ShownAnnouncement } from "../announcements/read";
import type { PractitionerPage } from "../queries/practitioner";
import type { PractitionerSchedule } from "../schedule/read";
import { PRACTICE_SITE_COUNTRY, PRACTICE_SITE_LOCALE } from "./config";

/** What a site's owner chose, as stored. */
export interface PracticeSiteSettings {
	theme: string;
	sections: unknown;
	welcome: string | null;
	legalName: string | null;
	legalAddress: string | null;
	legalSiret: string | null;
}

type Fact = { label: string; value: string | readonly string[] };

/** An announcement in words: its links absolute, as a site lives on another host. */
export type SiteAnnouncement = {
	title: string;
	dates: string | null;
	body: AnnouncementParagraph[];
};
export type Phone = { e164: string; display: string };

/**
 * Everything a site prints, already in words: the practitioner's page, schedule and absences read
 * at this moment, in the order its owner gave to the sections. A section with nothing to say is
 * null and left out, heading and all.
 */
export interface PracticeSiteView {
	name: string;
	occupation: string;
	town: string | null;
	photoKey: string | null;
	bookingUrl: string | null;
	phone: Phone | null;
	welcome: string | null;
	absences: { text: string; note: string | null }[];
	/** What the page announces today: the urgent ones as a banner, the others in a section. */
	announcements: {
		urgent: SiteAnnouncement[];
		others: SiteAnnouncement[];
		heading: string;
		byOwner: string;
		report: { text: string; href: string };
	} | null;
	emergency: string;
	/** Visible sections, in order, those without content left out. */
	order: PracticeSiteSectionKind[];
	content: {
		presentation: { bio: string } | null;
		practitioners: { headline: string | null; registerNumber: string };
		hours:
			| {
					place: string;
					days: { day: string; ranges: string[] }[];
					notes: string[];
					/** The days ahead by date; left out of the export, which nobody refreshes. */
					upcoming: {
						heading: string;
						days: {
							date: string;
							/** "lun. 21 déc.", and in full for a screen reader. */
							label: string;
							spoken: string;
							lines: { text: string; spoken?: string }[];
						}[];
					} | null;
			  }[]
			| null;
		fees: { facts: Fact[]; note: string | null; source: string; notice: string } | null;
		languages: string | null;
		access: {
			places: { name: string; addressLines: string[]; phone: Phone | null }[];
			facts: string[];
			notes: string | null;
		} | null;
		practical: Fact[];
	};
	legal: { name: string | null; address: string | null; siret: string | null };
	/** The structured data of the site at an address: only what its visible sections print. */
	structuredData: (url: string) => object;
}

export async function practiceSiteView(
	site: PracticeSiteSettings,
	page: PractitionerPage,
	schedule: PractitionerSchedule | null,
	announcements: readonly ShownAnnouncement[] = [],
): Promise<PracticeSiteView> {
	const locale = PRACTICE_SITE_LOCALE;
	const [labels, tProfile, tPage, tSchedule, tAnnouncements] = await Promise.all([
		getTaxonomyLabels(locale),
		getTranslations({ locale, namespace: "Profile" }),
		getTranslations({ locale, namespace: "PractitionerPage" }),
		getTranslations({ locale, namespace: "Schedule" }),
		getTranslations({ locale, namespace: "Announcements.public" }),
	]);
	const { payload } = page;
	const content = ownerContentOf(payload, (key) => key);
	const name = labels.personName(payload);
	const gender = genderOf(payload.civilityCode);
	const occupation =
		labels.occupation(payload.listingSlug, gender, payload.professionCode) ??
		labels.profession(professionKindSlugOf(payload.professionCode), gender) ??
		tPage("unknownProfession");
	const places = pageSites(payload, { showPhone: content.showPhone, name }).slice(0, PLACES_SHOWN);
	const placeName = (place: (typeof places)[number]) =>
		place.name ?? labels.practiceKind(place.practiceKind) ?? name;
	const profileUrl = absoluteUrl(
		{ pathname: "/praticien/[slug]", params: { slug: page.slug } },
		locale,
	);
	const bookingUrl = page.booking.open ? `${profileUrl}?rdv=1` : null;

	const siteAnnouncement = (announcement: ShownAnnouncement): SiteAnnouncement => {
		const dates = announcementDates(announcement);
		const end = civilDateText(announcement.endsOn, locale);
		return {
			title: announcement.title,
			dates:
				dates === "until"
					? tAnnouncements("until", { end })
					: dates !== "period"
						? null
						: announcement.startsOn === announcement.endsOn
							? tAnnouncements("day", { day: end })
							: tAnnouncements("period", {
									start: civilDateText(
										announcement.startsOn,
										locale,
										announcement.startsOn.slice(0, 4) !== announcement.endsOn.slice(0, 4),
									),
									end,
								}),
			// A path of Apercura's, on the site's own host, would lead nowhere.
			body: parseAnnouncementBody(announcement.body).map((paragraph) =>
				paragraph.map((line) =>
					line.map((piece) =>
						piece.type === "link" && piece.href.startsWith("/")
							? { ...piece, href: `${siteOrigin()}${piece.href}` }
							: piece,
					),
				),
			),
		};
	};

	const hours = places.flatMap((place) => {
		const stated = schedule?.hours.find((entry) => entry.siteId === place.site.id);
		if (!stated) return [];
		const labelled = showsRangeKinds([
			...Object.values(stated.week).flat(),
			...stated.days.flatMap((day) => day.ranges),
		]);
		const rangeLines = (ranges: (typeof stated.days)[number]["ranges"]) =>
			ranges.map((range) => ({
				text: `${rangeText(range, locale)}${
					labelled ? ` · ${tSchedule(`kind.${range.kind ?? "appointment"}`)}` : ""
				}`,
				spoken: `${tSchedule("rangeSpoken", {
					start: timeText(range.start, locale),
					end: timeText(range.end, locale),
				})}${labelled ? `, ${tSchedule(`kind.${range.kind ?? "appointment"}`)}` : ""}`,
			}));
		const statusOf = (day: (typeof stated.days)[number]) =>
			day.status === "absent"
				? tSchedule("day.absent")
				: day.status === "holiday"
					? tSchedule("day.holiday")
					: day.status === "closed"
						? tSchedule("closed")
						: day.status === "exception"
							? tSchedule(day.ranges.length === 0 ? "day.exceptionClosed" : "day.exceptionOpen")
							: day.holiday
								? tSchedule("day.holidayOpen")
								: null;
		return {
			upcoming: hasOpeningHours(stated.week)
				? {
						heading: tSchedule("nextDays"),
						days: stated.days.map((day) => {
							const status = statusOf(day);
							return {
								date: day.date,
								label: dayText(day.date, locale, "short"),
								spoken: dayText(day.date, locale, "long"),
								lines: [
									...(status ? [{ text: status }] : []),
									...rangeLines(day.ranges),
									...(day.status === "exception" && day.note ? [{ text: day.note }] : []),
									...(day.locum
										? [
												{
													text: tSchedule("day.locumName", { name: day.locum.name }),
												},
											]
										: []),
								],
							};
						}),
					}
				: null,
			place: placeName(place),
			days: hasOpeningHours(stated.week)
				? ISO_WEEKDAYS.map((weekday) => {
						const ranges = stated.week[weekday] ?? [];
						return {
							day: weekdayLabel(weekday, locale),
							ranges:
								ranges.length === 0
									? [tSchedule("closed")]
									: isWholeDay(ranges)
										? [tSchedule("allDay")]
										: ranges.map((range) => rangeText(range, locale)),
						};
					})
				: [],
			notes: [stated.byAppointmentOnly ? tSchedule("byAppointment") : null, stated.note].filter(
				(note) => note !== null,
			),
		};
	});

	const { billing } = content;
	const sectors = professionFees(locale, payload.professionCode);
	const euros = (value: number) =>
		new Intl.NumberFormat(locale, {
			style: "currency",
			currency: "EUR",
			minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
		}).format(value);
	const fees = feesStated(content.fees) ? content.fees : null;
	const sector = labels.billingSector(billing.sector, sectors);
	const feeFacts: Fact[] = [
		...(sector
			? [{ label: tPage(sectors ? "fees.sector" : "fees.agreement"), value: sector }]
			: []),
		...(sectors && billing.sector
			? [
					{
						label: tPage("fees.optam"),
						value: labels.optam(billing.optam) ?? tPage("fees.optamNo"),
					},
				]
			: []),
		...(fees?.items ?? []).map((item) => ({
			label: item.label,
			value: item.maxAmount
				? tProfile("fees.range", { min: euros(item.amount), max: euros(item.maxAmount) })
				: euros(item.amount),
		})),
	];

	const { accessibility } = content;
	const practical: Fact[] = [];
	if (content.paymentMethods.length > 0) {
		practical.push({
			label: tProfile("fields.paymentMethods"),
			value: content.paymentMethods
				.map((method) => tProfile(`paymentMethods.${method}` as never))
				.join(", "),
		});
	}
	if (billing.carteVitale !== null) {
		practical.push({
			label: tPage("fees.carteVitale"),
			value: tPage(billing.carteVitale ? "fees.accepted" : "fees.notAccepted"),
		});
	}

	const sections: PracticeSiteView["content"] = {
		presentation: content.bio ? { bio: content.bio } : null,
		practitioners: { headline: content.headline, registerNumber: payload.nationalId },
		hours: hours.length > 0 ? hours : null,
		fees:
			feeFacts.length > 0
				? {
						facts: feeFacts,
						note: fees?.note ?? null,
						source:
							billing.source === "ameli" ? tPage("fees.fromAmeli") : tProfile("fees.fromOwner"),
						notice: `${tPage(sectors ? "fees.regulatoryNotice" : "fees.regulatoryNoticeAgreement")} ${tPage("fees.ameliLink")}.`,
					}
				: null,
		languages:
			content.languages.length > 0
				? content.languages.map((code) => tProfile(`languages.${code}` as never)).join(", ")
				: null,
		access:
			places.length > 0
				? {
						places: places.map((place) => ({
							name: placeName(place),
							addressLines: place.addressLines,
							phone: place.phone,
						})),
						facts: [
							accessibility?.stepFree ? tProfile("accessibility.stepFree") : null,
							accessibility?.lift ? tProfile("accessibility.lift") : null,
							accessibility?.parking ? tProfile("accessibility.parking") : null,
						].filter((fact) => fact !== null),
						notes: accessibility?.notes ?? null,
					}
				: null,
		practical,
	};
	const order = parsePracticeSiteSections(site.sections)
		.filter(({ kind, visible }) => {
			const value = sections[kind];
			return visible && value !== null && !(Array.isArray(value) && value.length === 0);
		})
		.map(({ kind }) => kind);
	const shows = (kind: PracticeSiteSectionKind) => order.includes(kind);

	return {
		name,
		occupation,
		town: localityOf(places[0]?.site.placeName ?? null, payload.country),
		photoKey: payload.profile?.photoKey ?? null,
		bookingUrl,
		phone: places.find((place) => place.phone !== null)?.phone ?? null,
		welcome: site.welcome,
		absences: (schedule?.absences ?? []).map((absence) => {
			const onePlace = absence.siteId !== null && places.length > 1;
			const { key, values } = absenceMessage(absence, locale, onePlace);
			const place = places.find((item) => item.site.id === absence.siteId);
			return {
				text: tSchedule(key, values) + (onePlace && place ? ` (${placeName(place)})` : ""),
				note: absence.note,
			};
		}),
		announcements:
			announcements.length > 0
				? {
						urgent: announcements.filter((item) => item.kind === "urgent").map(siteAnnouncement),
						others: announcements.filter((item) => item.kind !== "urgent").map(siteAnnouncement),
						heading: tAnnouncements("heading"),
						byOwner: tAnnouncements("byOwner"),
						report: {
							text: tAnnouncements("report"),
							href: absoluteUrl(
								{ pathname: "/praticien/[slug]/signaler", params: { slug: page.slug } },
								locale,
							),
						},
					}
				: null,
		emergency: tSchedule("emergency", {
			numbers: emergencyNumbersText(PRACTICE_SITE_COUNTRY, locale),
		}),
		order,
		content: sections,
		legal: { name: site.legalName, address: site.legalAddress, siret: site.legalSiret },
		structuredData: (url) =>
			graph([
				webPageNode({
					url,
					origin: siteOrigin(),
					name,
					language: CONTENT_LANGUAGES[locale],
					mainEntity: practitionerSubjectId(url, payload.professionCode),
				}),
				...practitionerNodes({
					url,
					professionCode: payload.professionCode,
					rpps: payload.nationalId,
					idScheme: payload.idScheme,
					country: payload.country,
					name,
					givenName: payload.firstName,
					familyName: payload.lastName,
					honorificPrefix: labels.title(payload.titleCode),
					occupation,
					listingSlug: payload.listingSlug,
					languages: shows("languages") ? content.languages : [],
					photoUrl: null,
					website: null,
					places: shows("access")
						? places.map((place) => ({
								siteId: place.site.id,
								practiceKind: place.practiceKind,
								name: placeName(place),
								addressLine: marketLabel(place.site.addressLine, payload.country),
								addressComplement: marketLabel(place.site.addressComplement, payload.country),
								postcode: place.site.postcode,
								placeName: localityOf(place.site.placeName, payload.country),
								country: payload.country,
								coordinates: place.coordinates,
								phone: place.phone?.e164 ?? null,
								establishmentUrl: null,
								openingHours:
									schedule && shows("hours") && !place.establishment
										? openingHoursInput(schedule, place.site.id)
										: undefined,
							}))
						: [],
					bookingUrl,
				}),
			]),
	};
}
