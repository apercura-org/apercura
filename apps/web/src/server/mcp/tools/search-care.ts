import "server-only";

import { parseSearchQuery, type SearchQuery } from "@apercura/core";
import { z } from "zod";
import { type Locale, type MarketCountry, marketOf } from "~/i18n/locales";
import type { Href } from "~/i18n/navigation";
import { genderOf, getTaxonomyLabels, type TaxonomyLabels } from "~/lib/labels";
import { pageHrefOf } from "~/lib/page-href";
import { placeName } from "~/lib/places";
import { cardTownLine } from "~/lib/practitioner-view";
import { absoluteUrl } from "~/lib/site-url";
import { getLandingPage } from "~/server/queries/landing";
import { resolvePlace } from "~/server/queries/places";
import { type ResultSchedule, readResultSchedules } from "~/server/queries/schedule";
import type { EstablishmentResult, SearchResult } from "~/server/queries/search";
import { type SearchOutcome, searchOutcome } from "~/server/search-outcome";
import { searchRedirect } from "~/server/search-redirect";
import { LANGUAGES, MARKETS, pageLocaleFor } from "../locale";
import { marketAttribution } from "../pages";
import { candidateOf } from "../places";
import { ok } from "../result";

export const searchCareInput = z.object({
	query: z
		.string()
		.trim()
		.min(1)
		.max(120)
		.describe(
			"What to look for, as typed in the site's search: a kind of care (dentist, kinésithérapeute, farmacia), a practitioner's or an establishment's name, or a French RPPS number.",
		),
	place: z
		.string()
		.trim()
		.max(120)
		.optional()
		.describe("Where: a town, district, department or postcode (Lyon, 75011, Limassol)."),
	place_id: z
		.number()
		.int()
		.positive()
		.optional()
		.describe(
			"The placeId of one of the candidates a previous answer listed for an ambiguous place.",
		),
	market: z
		.enum(MARKETS)
		.optional()
		.describe(
			"The market to search (ISO 3166-1 alpha-2). Default: the market the place belongs to, else France.",
		),
	new_patients: z
		.boolean()
		.optional()
		.describe(
			"True to keep only the practitioners who say they take new patients. Few have stated it: newPatientsStated counts them, and the others may take some.",
		),
	language: z
		.enum(LANGUAGES)
		.optional()
		.describe(
			"Language of the pages and labels (ISO 639-1). A market without pages in it answers in its own.",
		),
	limit: z
		.number()
		.int()
		.min(1)
		.max(20)
		.optional()
		.describe("How many practitioners to return (1 to 20). Default: 10."),
});

export type SearchCareInput = z.infer<typeof searchCareInput>;

type RouteHref = { pathname: string; params?: Record<string, unknown> };

/** The page the website opens for a query (a listing, a practitioner's page, an on-duty page). */
async function pageOf(href: Href, locale: Locale, labels: TaxonomyLabels) {
	const url = absoluteUrl(href, locale);
	if (typeof href === "string") {
		return href === "/"
			? { kind: "market_home", url }
			: { kind: href.startsWith("/pharmacie-de-garde") ? "on_duty_pharmacies" : "page", url };
	}
	const { pathname, params = {} } = href as RouteHref;
	const country = marketOf(locale);
	if (pathname.startsWith("/pharmacie-de-garde")) {
		return {
			kind: "on_duty_pharmacies",
			url,
			hint: "Use find_on_duty_pharmacy for the pharmacies on duty and who to ask.",
		};
	}
	if (pathname === "/praticien/[slug]") {
		return { kind: "practitioner_page", url, hint: "Use get_page with this url for its facts." };
	}
	if (pathname === "/[specialite]" || pathname === "/[specialite]/[dept]/[[...rest]]") {
		const listingSlug = String(params.specialite);
		const dept = typeof params.dept === "string" ? params.dept : null;
		const rest = Array.isArray(params.rest) ? params.rest : [];
		const resolution = dept
			? await resolvePlace(country, dept, typeof rest[0] === "string" ? rest[0] : null)
			: null;
		const found = resolution?.kind === "found" ? resolution : null;
		const place = found ? (found.place ?? found.department) : null;
		if (dept && !place) return { kind: "listing", url, listing: labels.listing(listingSlug) };
		const landing = await getLandingPage({
			country,
			listingSlug,
			place,
			isCity: found?.isCity ?? false,
			page: 1,
		});
		return {
			kind: "listing",
			url,
			listing: labels.listing(listingSlug),
			place: place ? placeName(place, locale) : null,
			count: landing?.landing.practitionerCount ?? null,
		};
	}
	return { kind: "page", url };
}

/**
 * Whether the practitioner takes new patients at the place given: as its owner says, with the day
 * they said so, or (Slovenia) as the health insurer's list says. Null when nobody says.
 */
function newPatientsOf(result: SearchResult, schedule: ResultSchedule | undefined) {
	const stated = schedule?.newPatients.find((item) => item.siteId === result.siteId);
	if (stated) {
		return {
			status: stated.status,
			asFamilyDoctor: stated.asFamilyDoctor,
			statedOn: stated.statedOn,
		};
	}
	return result.acceptsNewPatients === null
		? null
		: {
				status: result.acceptsNewPatients ? "open" : "closed",
				asFamilyDoctor: null,
				statedOn: null,
			};
}

function practitionerOf(
	result: SearchResult,
	schedule: ResultSchedule | undefined,
	locale: Locale,
	labels: TaxonomyLabels,
) {
	const gender = genderOf(result.civilityCode);
	const country = marketOf(locale);
	return {
		name: labels.personName(result),
		profession:
			labels.occupation(result.listingSlug, gender) ??
			labels.profession(result.listingSlug ?? "", gender),
		place: result.siteName,
		address:
			[result.addressLine, cardTownLine(result.postcode, result.placeName, country)]
				.filter(Boolean)
				.join(", ") || null,
		url: absoluteUrl(pageHrefOf(result), locale),
		newPatients: newPatientsOf(result, schedule),
		onlineBooking: result.nextFreeAt !== null,
		nextFreeAt: result.nextFreeAt ? new Date(result.nextFreeAt).toISOString() : null,
	};
}

function establishmentOf(result: EstablishmentResult, locale: Locale, labels: TaxonomyLabels) {
	return {
		name: result.name,
		kind: labels.occupation(result.listingSlug) ?? labels.practiceKind(result.kind),
		address:
			[result.addressLine, cardTownLine(result.postcode, result.placeName, marketOf(locale))]
				.filter(Boolean)
				.join(", ") || null,
		url: absoluteUrl({ pathname: "/etablissement/[slug]", params: { slug: result.slug } }, locale),
	};
}

/** What the search found, or why it found nothing, as the search page would say it. */
async function outcomeOf(
	outcome: SearchOutcome,
	input: { locale: Locale; labels: TaxonomyLabels; limit: number },
) {
	const { locale, labels, limit } = input;
	const country = marketOf(locale);
	switch (outcome.kind) {
		case "results": {
			const results = outcome.results.slice(0, limit);
			const schedules = await readResultSchedules(results.map((r) => r.id));
			return {
				status: "results",
				place: outcome.placeName,
				practitioners: results.map((r) => practitionerOf(r, schedules[r.id], locale, labels)),
				onlyNewPatients: outcome.newPatients?.on ?? false,
				newPatientsStated: outcome.newPatients?.stated ?? null,
				establishments: outcome.establishments.map((r) => establishmentOf(r, locale, labels)),
				more: outcome.hasNext || outcome.results.length > limit,
			};
		}
		case "ambiguous_place":
		case "unknown_place":
			return {
				status: outcome.kind,
				message:
					outcome.kind === "ambiguous_place"
						? "Several places bear this name. Call search_care again with the place_id of the one meant."
						: "No place of this market bears this name. Check the spelling, try a postcode, or another market.",
				candidates: outcome.candidates.map((place) => candidateOf(place, country, locale)),
			};
		case "none_here":
			return {
				status: "none_here",
				message: "The directory lists none of this care in this place.",
				nearby: (outcome.around?.nearest ?? []).map((near) => ({
					place: near.name,
					count: near.practitionerCount,
					url: outcome.listingSlug
						? absoluteUrl(
								{
									pathname: "/[specialite]/[dept]/[[...rest]]",
									params: {
										specialite: outcome.listingSlug,
										dept: near.departmentSlug,
										rest: [near.slug],
									},
								},
								locale,
							)
						: null,
				})),
				areaNotCovered: outcome.gap !== null,
			};
		case "regional_gap":
			return {
				status: "not_listed_here",
				message: "This kind of care is listed in other areas of this market, not in this one yet.",
			};
		case "unlisted":
			return {
				status: "unlisted",
				message: "This market's directory does not list this kind of care.",
			};
		case "not_covered":
			return {
				status: "not_covered",
				message: `Apercura does not cover ${outcome.country.code} yet.`,
				markets: MARKETS,
			};
		case "rpps_missing":
			return { status: "not_found", message: "No public page bears this RPPS number." };
		default:
			return {
				status: "empty_query",
				message: "Say what to look for (a kind of care or a name), and where.",
			};
	}
}

/** `search_care`: the site's search, as its page answers the same query. */
export async function searchCare(input: SearchCareInput) {
	const home: MarketCountry = input.market ?? "FR";
	let locale = pageLocaleFor(home, input.language);
	let query: SearchQuery = parseSearchQuery(
		{
			quoi: input.query,
			ou: input.place ?? "",
			lieu: input.place_id ? String(input.place_id) : null,
			nouveaux: input.new_patients ? "1" : null,
		},
		home,
	);
	// The page the website would open for this query: a listing, a practitioner's page, an
	// on-duty page, or another market's search when the place is there ("Bergen", "Limassol").
	const target = await searchRedirect(query, 1, locale, input.market ?? null);
	let page: Awaited<ReturnType<typeof pageOf>> | null = null;
	if (target) {
		const href = target.href as Href;
		locale = target.locale;
		if (typeof href === "object" && (href as RouteHref).pathname === "/recherche") {
			const moved = (href as { query?: Record<string, string> }).query ?? {};
			query = parseSearchQuery(
				{ quoi: moved.quoi ?? "", ou: moved.ou ?? "", nouveaux: moved.nouveaux },
				marketOf(locale),
			);
		} else {
			page = await pageOf(href, locale, await getTaxonomyLabels(locale));
		}
	}
	const market = marketOf(locale);
	const labels = await getTaxonomyLabels(locale);
	const found =
		page && page.kind !== "listing"
			? null
			: await outcomeOf(await searchOutcome(query, 1, locale), {
					locale,
					labels,
					limit: input.limit ?? 10,
				});
	return ok({
		market,
		page,
		...(found ?? {}),
		searchUrl: absoluteUrl(
			{
				pathname: "/recherche",
				query: {
					quoi: query.who,
					...(query.where ? { ou: query.where } : {}),
					...(query.newPatients ? { nouveaux: "1" } : {}),
				},
			},
			locale,
		),
		attribution: await marketAttribution(market, locale),
	});
}
