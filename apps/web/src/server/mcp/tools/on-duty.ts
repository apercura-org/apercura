import "server-only";

import { withoutTrunkZero } from "@apercura/core";
import {
	DUTY_BOARD_DAYS,
	type DutyGuide,
	type DutyMarket,
	dutyBoard,
	dutyMarketOf,
	dutyPlaceLevel,
	type ResolvedChannel,
} from "@apercura/core/duty";
import { instantToLocalDate } from "@apercura/core/time";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { marketTexts } from "~/components/duty/duty-guide";
import { CATALOG_LANGUAGES, type Locale, type MarketCountry } from "~/i18n/locales";
import type { Href } from "~/i18n/navigation";
import { dutyAddressLine, dutyHours } from "~/lib/duty-view";
import { euphonic } from "~/lib/euphony";
import { getTaxonomyLabels } from "~/lib/labels";
import { pageHrefOf } from "~/lib/page-href";
import { placeName, placeText } from "~/lib/places";
import { formatPhone } from "~/lib/practitioner-view";
import { absoluteUrl } from "~/lib/site-url";
import { getDutyGuideData, hubLocalChannels } from "~/server/duty-guide";
import {
	type DutyEntry,
	type DutyScope,
	dutySourcesOf,
	getDutyEntries,
} from "~/server/queries/duty";
import type { PlaceRef } from "~/server/queries/types";
import type { McpContext } from "../context";
import { LANGUAGES, MARKETS, pageLocaleFor, textLocaleFor } from "../locale";
import { candidateOf, lookupPlace, placeProblem } from "../places";
import { failure, ok, ToolFailure } from "../result";
import { dutyNotice } from "./duty-texts";

export const onDutyInput = z.object({
	market: z
		.enum(MARKETS)
		.describe("The market (ISO 3166-1 alpha-2) the place is in: CY, ES, IT, FR…"),
	place: z
		.string()
		.trim()
		.min(1)
		.max(120)
		.optional()
		.describe(
			"A town, district or postcode of that market (Nicosia, Madrid, 28013). Omit for the whole market.",
		),
	place_id: z
		.number()
		.int()
		.positive()
		.optional()
		.describe(
			"The placeId of one of the candidates a previous answer listed for an ambiguous place.",
		),
	at: z.iso
		.datetime({ offset: true })
		.optional()
		.describe("The moment to look at (ISO 8601), within the next 7 days. Default: now."),
	language: z.enum(LANGUAGES).optional().describe("Language of the answer (ISO 639-1)."),
});

export type OnDutyInput = z.infer<typeof onDutyInput>;

/** At most this many pharmacies a day, and in the directory's list, are returned. */
const PER_DAY = 10;

function phoneOf(stored: string | null | undefined) {
	return stored ? { display: formatPhone(stored), e164: withoutTrunkZero(stored) } : null;
}

/** The page of on-duty pharmacies of the place (`/pharmacie-de-garde…` in every language). */
function dutyHref(department: PlaceRef | null, place: PlaceRef | null): Href {
	if (!department) return "/pharmacie-de-garde";
	if (!place) return { pathname: "/pharmacie-de-garde/[dept]", params: { dept: department.slug } };
	return {
		pathname: "/pharmacie-de-garde/[dept]/[commune]",
		params: { dept: department.slug, commune: place.slug },
	};
}

/** The instant asked, bounded to the days a page of on-duty pharmacies shows. */
function instantOf(at: string | undefined, now: number): number {
	if (!at) return now;
	const asked = Date.parse(at);
	const last = now + DUTY_BOARD_DAYS * 86_400_000;
	if (!Number.isFinite(asked) || asked < now - 3_600_000 || asked > last) {
		throw new ToolFailure("INVALID_INPUT", "`at` must be within the next 7 days.");
	}
	return asked;
}

/** One pharmacy on duty, as a page of on-duty pharmacies lists it. */
function pharmacyOf(entry: DutyEntry, market: DutyMarket, locale: Locale) {
	const hours = dutyHours(entry, market.timeZone);
	return {
		name: entry.name,
		address: dutyAddressLine(entry, placeName(entry.place, locale)),
		town: placeName(entry.place, locale),
		phone: phoneOf(entry.phone),
		day: hours.day,
		opens: hours.opens,
		closes: hours.closes,
		overnight: hours.overnight,
		startsAt: new Date(entry.startsAt).toISOString(),
		endsAt: new Date(entry.endsAt).toISOString(),
		pageUrl: entry.page
			? absoluteUrl({ pathname: "/praticien/[slug]", params: { slug: entry.page.slug } }, locale)
			: null,
	};
}

/** The rota of a market, department or commune at an instant: now, next, and day by day. */
async function liveRota(input: {
	country: MarketCountry;
	market: DutyMarket;
	scope: DutyScope;
	at: number;
	locale: Locale;
	textLocale: Locale;
}) {
	const { country, market, scope, at, locale, textLocale } = input;
	const day = instantToLocalDate(at, market.timeZone).toString();
	const data = await getDutyEntries(country, scope, day);
	const board = dutyBoard(data.entries, at, market.timeZone);
	const t = await getTranslations({ locale: textLocale, namespace: "Duty" });
	const sources = dutySourcesOf(country, data.entries);
	const of = (entry: DutyEntry) => pharmacyOf(entry, market, locale);
	return {
		at: new Date(at).toISOString(),
		timeZone: market.timeZone,
		onDutyNow: board.now.map(of),
		nextOnDuty: board.next.map(of),
		days: board.days.map((entry) => ({
			day: entry.date,
			pharmacies: entry.slots.slice(0, PER_DAY).map(of),
			more: Math.max(0, entry.slots.length - PER_DAY),
		})),
		rotaFetchedAt: data.fetchedAt,
		hoursNotes: sources
			.map((source) => `hoursNote.${source.id}`)
			.filter((key) => t.has(key as never))
			.map((key) => t(key as never)),
		sources: sources.map((source) => ({
			name: source.attribution ?? `${source.name}: ${source.publisher}`,
			url: source.url,
		})),
	};
}

/** The registry's channels, notes and numbers, as a guide page prints them. */
async function guideFacts(
	country: MarketCountry,
	guide: DutyGuide,
	localChannels: readonly ResolvedChannel[],
	textLocale: Locale,
) {
	const t = euphonic(
		await getTranslations({ locale: textLocale, namespace: "DutyInfo" }),
		textLocale,
	);
	const tm = await marketTexts(textLocale);
	const channelOf = (channel: ResolvedChannel) => {
		const base = `${country}.channels.${channel.key}`;
		const text = (part: "detail" | "price" | "coverage") =>
			tm.has(`${base}.${part}`) ? tm(`${base}.${part}`, { name: channel.name ?? "" }) : null;
		return {
			name: tm(`${base}.label`, { name: channel.name ?? "" }),
			kind: channel.kind,
			number: channel.number ?? null,
			url: channel.urlByLanguage?.[CATALOG_LANGUAGES[textLocale]] ?? channel.url ?? null,
			detail: text("detail"),
			price: text("price"),
			coverage: channel.unconfirmed ? text("coverage") : null,
			sources: channel.sources.map(({ publisher, url, checked }) => ({ publisher, url, checked })),
		};
	};
	return {
		officialChannels: guide.channels.map(channelOf),
		localChannels: localChannels.map(channelOf),
		designatedPharmacies: guide.designated.map((pharmacy) => ({
			name: pharmacy.name,
			town: pharmacy.town,
			address: pharmacy.address ?? null,
			phone: phoneOf(pharmacy.phone),
			hours:
				pharmacy.hours && tm.has(`${country}.designated.${pharmacy.hours}`)
					? tm(`${country}.designated.${pharmacy.hours}`)
					: null,
		})),
		rules: guide.notes
			.filter((note) => tm.has(`${country}.notes.${note.key}`))
			.map((note) => tm(`${country}.notes.${note.key}`)),
		emergencyNumbers: guide.emergency.map((entry) => ({
			number: entry.number,
			label: t(`emergency.${entry.label}`),
			detail:
				entry.detail && tm.has(`${country}.emergency.${entry.detail}`)
					? tm(`${country}.emergency.${entry.detail}`)
					: null,
		})),
	};
}

/** `find_on_duty_pharmacy`: the rota where Apercura reads one, else who to ask. */
export async function findOnDutyPharmacy(ctx: McpContext, input: OnDutyInput) {
	const country = input.market;
	const language = input.language;
	const locale = pageLocaleFor(country, language);
	const textLocale = textLocaleFor(country, language);
	const at = instantOf(input.at, ctx.dutyNow());

	let department: PlaceRef | null = null;
	let place: PlaceRef | null = null;
	let isCity = false;
	if (input.place) {
		const lookup = await lookupPlace(country, input.place, input.place_id);
		if (lookup.kind !== "found") {
			return failure("NOT_FOUND", placeProblem(lookup), {
				candidates: lookup.candidates.map((candidate) => candidateOf(candidate, country, locale)),
			});
		}
		department = lookup.department;
		place = lookup.place;
		isCity = lookup.isCity;
	}

	const market = dutyMarketOf(country);
	const level = department ? dutyPlaceLevel(country, department.code) : market ? "live" : "guide";
	const area = place ?? department;
	const areaName = area ? placeName(area, textLocale) : null;
	const base = {
		market: country,
		place: area ? { name: placeName(area, locale), kind: area.kind } : null,
		url: absoluteUrl(level ? dutyHref(department, place) : "/pharmacie-de-garde", locale),
		notice: await dutyNotice(country, textLocale),
	};

	if (level === "live" && market) {
		const scope: DutyScope = place
			? { kind: "commune", place: { id: place.id } }
			: department
				? { kind: "department", place: { id: department.id, code: department.code } }
				: { kind: "market" };
		const rota = await liveRota({ country, market, scope, at, locale, textLocale });
		// A market-wide answer of a market whose rotas cover only some areas: who to ask elsewhere.
		const elsewhere =
			!department && market.departments
				? await guideFacts(
						country,
						(await getDutyGuideData({ country, department: null, place: null, isCity: false }))
							.guide,
						[],
						textLocale,
					)
				: null;
		return ok({
			...base,
			kind: "rota",
			coverage: market.departments
				? "The rota covers only some areas of this market; elsewhere, ask the official channels."
				: null,
			rota,
			...(elsewhere ? { officialChannels: elsewhere.officialChannels } : {}),
			...(elsewhere ? { emergencyNumbers: elsewhere.emergencyNumbers } : {}),
		});
	}

	// No rota here: who to ask, and the place's pharmacies in the directory. Never a pharmacy
	// said to be on duty.
	const data = await getDutyGuideData({ country, department, place, isCity });
	const tInfo = euphonic(
		await getTranslations({ locale: textLocale, namespace: "DutyInfo" }),
		textLocale,
	);
	const facts = await guideFacts(
		country,
		data.guide,
		department ? [] : hubLocalChannels(country),
		textLocale,
	);
	const labels = await getTaxonomyLabels(locale);
	const rows = data.landing?.rows ?? [];
	return ok({
		...base,
		kind: "official_channels",
		noRota: areaName ? tInfo("noRota", { ...placeText(areaName, textLocale) }) : tInfo("hubNotice"),
		...facts,
		directoryPharmacies:
			data.listingSlug && department
				? {
						count: data.count,
						listingUrl:
							data.count > 0
								? absoluteUrl(
										{
											pathname: "/[specialite]/[dept]/[[...rest]]",
											params: {
												specialite: data.listingSlug,
												dept: department.slug,
												rest: place ? [place.slug] : undefined,
											},
										},
										locale,
									)
								: null,
						pharmacies: rows.slice(0, PER_DAY).map((row) => ({
							name: labels.personName(row),
							address: [row.addressLine, [row.postcode, row.placeName].filter(Boolean).join(" ")]
								.filter(Boolean)
								.join(", "),
							url: absoluteUrl(pageHrefOf(row), locale),
						})),
					}
				: null,
	});
}
