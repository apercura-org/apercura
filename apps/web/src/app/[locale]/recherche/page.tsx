import { parseSearchQuery, type SearchQuery } from "@apercura/core";
import { type EuropeanCountry, europeanPlaceOf } from "@apercura/core/geo";
import { buttonClass, EmptyState } from "@apercura/ui";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { HomeSearch } from "~/components/home-search";
import { CountLinks } from "~/components/listing";
import { PageFrame } from "~/components/page-frame";
import { PublicPage } from "~/components/public-page";
import { coverageAreaName, RegionalGapNotice } from "~/components/regional-gap-notice";
import { EstablishmentAction, ResultAction, ResultItem, ResultList } from "~/components/results";
import { ResultsMap } from "~/components/results-map";
import { clientEnv } from "~/env";
import { CATALOG_LANGUAGES, type MarketCountry, marketOf, marketOfSegment } from "~/i18n/locales";
import { Link, redirect } from "~/i18n/navigation";
import { type Locale, routing } from "~/i18n/routing";
import { type AreaGap, areaGapNamed, areaGapOf } from "~/lib/area-gaps";
import { forListing } from "~/lib/croatian-wording";
import { euphonic } from "~/lib/euphony";
import { genderOf, getTaxonomyLabels } from "~/lib/labels";
import { resolveSearchTerm } from "~/lib/listing-index";
import { getMapStrings } from "~/lib/map-strings";
import { marketHomes } from "~/lib/market-homes";
import { pageHrefOf } from "~/lib/page-href";
import { rowsPhoneArg } from "~/lib/phone-reach";
import { asWhere, placeHint, placeInText, placeName, placeText } from "~/lib/places";
import { cardTownLine } from "~/lib/practitioner-view";
import {
	listAreas,
	mayHaveRegionalGap,
	NAMED_AREAS,
	type RegionalGap,
	regionalGap,
} from "~/lib/regional-gap";
import { rhythm, sectionTitle, standaloneLink } from "~/lib/rhythm";
import { whoFilter } from "~/lib/search-who";
import { type NearGap, nearGapOf } from "~/server/near-gap";
import { getListingCoverage } from "~/server/queries/hubs";
import { type PostcodePoint, postcodePoint } from "~/server/queries/postcodes";
import {
	type EstablishmentResult,
	findEstablishments,
	listingAround,
	type PlaceSuggestion,
	practiceSitesNamed,
	SEARCH_PAGE_SIZE,
	type SearchResult,
	searchPractitioners,
	suggestPlaces,
} from "~/server/queries/search";
import { getSwissCoverageTexts } from "~/server/queries/swiss-coverage";
import {
	isOpenMarket,
	namedEuropeanPlace,
	placesOfQuery,
	SEARCH_CHECKED_HEADER,
	searchRedirect,
} from "~/server/search-redirect";

/**
 * Search is dynamic and never indexed. The page awaits its query at the top
 * level (no static shell) so redirects to practitioner and listing pages are
 * real HTTP redirects, decided before anything is sent.
 */
export const instant = false;

type Props = PageProps<"/[locale]/recherche">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { locale: requested } = await params;
	const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
	const t = await getTranslations({ locale, namespace: "Metadata" });
	return { title: t("searchTitle"), robots: { index: false, follow: true } };
}

const first = (value: string | string[] | undefined) =>
	(Array.isArray(value) ? value[0] : value) ?? undefined;

/** Results pages beyond this are not served: refine the search instead. */
const MAX_PAGE = 50;

/** The establishments a name names, shown above the practitioners: the closest matches. */
const ESTABLISHMENTS_SHOWN = 5;

function pageOf(value: string | undefined): number {
	const page = Number(value);
	return Number.isInteger(page) && page >= 1 ? Math.min(page, MAX_PAGE) : 1;
}

type Outcome =
	| { kind: "start" }
	| { kind: "rpps_missing"; rpps: string }
	| { kind: "unknown_place"; candidates: PlaceSuggestion[] }
	| { kind: "ambiguous_place"; candidates: PlaceSuggestion[] }
	/**
	 * The practitioners found, the establishments a name names (first page only), and the name
	 * of the place searched, when one was.
	 */
	| {
			kind: "results";
			results: SearchResult[];
			hasNext: boolean;
			establishments: EstablishmentResult[];
			placeName: string | null;
			/**
			 * The search the list answers when it is not the one typed: the place "Qui ?" named,
			 * listed as "Où ?" would list it (its pages' links are that search's).
			 */
			listed?: SearchQuery;
			/**
			 * The postcode "Où ?" named, whose point the list is ordered from, nearest first
			 * (#366), and the area its market's sources leave out that it lies in, if any.
			 */
			postcode?: { point: PostcodePoint; gap: NearGap | null; listingSlug: string | null };
	  }
	/**
	 * "Qui ?" names care the market does not list: said so, with the directory to browse, and
	 * never practitioners whose name merely looks like the word (`whoFilter`).
	 */
	| { kind: "unlisted" }
	/**
	 * The care asked is listed in other areas of the market, not in the place's yet (pharmacies
	 * in München, where Germany lists those of Thüringen and Brandenburg): a gap, not a typo.
	 */
	| { kind: "regional_gap"; listingSlug: string; gap: RegionalGap }
	/**
	 * Nothing found in a place, said with what the directory knows of it (#347), never widened
	 * without a word: the care asked is listed around it (`around`: the nearest places that list
	 * it, and its department's page), or the place lies in an area its market's sources leave out
	 * (`gap`: the north of Cyprus, Åland, Brussels' non-Flemish places). `place` is null for a town
	 * of such an area the market has no place for ("Kyrenia"), named as typed (`where`).
	 */
	| {
			kind: "none_here";
			place: PlaceSuggestion | null;
			where: string;
			listingSlug: string | null;
			around: ListingAround | null;
			gap: AreaGap | null;
	  }
	/** The place is in a country Apercura does not cover yet ("Berlin", "Allemagne"). */
	| { kind: "not_covered"; country: EuropeanCountry };

type ListingAround = NonNullable<Awaited<ReturnType<typeof listingAround>>>;

/**
 * Applies the search rules, redirecting (307) when the query names a page: an
 * RPPS number goes to its practitioner page, a specialty in a place to its
 * listing page, a specialty alone to its hub. Everything else is a list.
 */
async function run(
	query: SearchQuery,
	page: number,
	locale: Locale,
	chosen: MarketCountry | null,
): Promise<Outcome> {
	// The request's own render only: with `partialPrefetching`, Next.js renders each page a second
	// time beside it (the runtime prefetch of client navigations), which ran every lookup below
	// twice per search (#288). That render stops here.
	await connection();
	const country = marketOf(locale);
	// The proxy has already looked this query up and found no page for it: never twice (#255).
	// A client-side navigation the proxy did not see is looked up here.
	const checked = (await headers()).get(SEARCH_CHECKED_HEADER) === "1";
	const target = checked ? null : await searchRedirect(query, page, locale, chosen);
	if (target) redirect(target);
	if (query.rpps && country === "FR") return { kind: "rpps_missing", rpps: query.rpps };
	const term = query.who ? resolveSearchTerm(query.who, country) : null;
	const filter = whoFilter(query.who, term);
	// A postcode is a point, not a name (#366): the places of care nearest it, nearest first,
	// never the places that share it (Slovenia's 1000) nor the whole city around it.
	if (query.postcode && !query.near) {
		const point = await postcodePoint(country, query.postcode);
		if (point) return nearPostcode(point, term, filter, page, country);
	}
	const wantsPlace = Boolean((query.where || query.postcode) && !query.near);
	// A place of a country not covered yet: a country at once, a city once no market knows it.
	const named = wantsPlace ? namedEuropeanPlace(query) : null;
	const outside = named && !isOpenMarket(named.country.code) ? named : null;
	if (outside?.kind === "country") return { kind: "not_covered", country: outside.country };
	// A city of this market typed in another language ("Rome" on /it) is found by its own name.
	const places = wantsPlace ? (await placesOfQuery(country, query)).places : [];
	// A postcode several places share, without a point yet: the first of them (the largest), never
	// "which place?" (#366).
	const place = places.length === 1 || query.postcode ? (places[0] ?? null) : null;

	if (wantsPlace && places.length > 1 && !query.postcode) {
		return { kind: "ambiguous_place", candidates: places };
	}
	if (wantsPlace && places.length === 0) {
		if (outside) return { kind: "not_covered", country: outside.country };
		// The start of a postcode no place answers ("20"): the places of care nearest its codes,
		// when they lie together (Hamburg's 20…).
		const start = query.postcode ? null : await postcodePoint(country, query.where);
		if (start) return nearPostcode(start, term, filter, page, country);
		// A town of an area the market's sources leave out, which it has no place for ("Kyrenia").
		const gap = query.postcode ? null : areaGapNamed(query.where, country);
		if (gap) {
			return {
				kind: "none_here",
				place: null,
				where: query.where,
				listingSlug: term?.kind === "listing" ? term.slug : null,
				around: null,
				gap,
			};
		}
		return {
			kind: "unknown_place",
			candidates: await suggestPlaces(query.where || query.postcode || "", 5, country),
		};
	}
	if (!query.who && !place && !query.near) return { kind: "start" };
	// Care the market does not list: nobody, rather than names that look like the word.
	if (filter === null) return { kind: "unlisted" };

	// A name also finds the establishments it names ("Hôpital Lariboisière"), above the
	// practitioners, on the first page; near the visitor, the list is by distance only.
	const byName = "name" in filter && page === 1 && !query.near ? filter.name : null;
	// A place of care without a page of its own, named as an establishment ("Zdravstveni dom
	// Tolmin", "ZD Ljubljana"): the practitioners who work there, rather than names (#288).
	const siteIds =
		"name" in filter
			? await practiceSitesNamed({
					query: filter.name,
					country,
					...(place ? { placeId: place.id } : {}),
				})
			: [];
	const [found, establishments] = await Promise.all([
		searchPractitioners({
			country,
			...(siteIds.length > 0 ? { siteIds } : filter),
			...(place ? { placeId: place.id, placeKind: place.kind } : {}),
			...(query.near ? { near: query.near } : {}),
			page,
		}),
		byName
			? findEstablishments({
					query: byName,
					country,
					...(place ? { placeId: place.id } : {}),
					limit: ESTABLISHMENTS_SHOWN,
				})
			: [],
	]);
	// "Qui ?" alone named a place of a country not covered yet, and nobody bears that name.
	if (
		found.results.length === 0 &&
		establishments.length === 0 &&
		page === 1 &&
		query.who &&
		!place &&
		!query.near
	) {
		const typed = europeanPlaceOf(query.who);
		if (typed && !isOpenMarket(typed.country.code)) {
			return { kind: "not_covered", country: typed.country };
		}
		// "Qui ?" alone named one place of this market and nobody bears that name ("Scuol"): its
		// places of care, as "Où ?" would have listed them (#288).
		const named = (await placesOfQuery(country, { who: "", where: query.who })).places;
		const town = named.length === 1 ? named[0] : undefined;
		if (town) {
			const inTown = await searchPractitioners({
				country,
				placeId: town.id,
				placeKind: town.kind,
				page,
			});
			if (inTown.results.length > 0) {
				return {
					kind: "results",
					...inTown,
					establishments: [],
					placeName: town.name,
					listed: { who: "", where: query.who },
				};
			}
		}
	}
	// A kind of care the market lists only in some areas, searched outside them (no
	// establishment named either). Never in a market of one national source (Finland).
	if (
		found.results.length === 0 &&
		establishments.length === 0 &&
		page === 1 &&
		place &&
		term?.kind === "listing" &&
		mayHaveRegionalGap(country)
	) {
		const coverage = await getListingCoverage(country, term.slug);
		const gap = regionalGap(
			coverage.departments,
			place.departmentCode,
			listAreas(country, coverage.registries),
		);
		if (gap) return { kind: "regional_gap", listingSlug: term.slug, gap };
	}
	// Nothing in the place: the nearest places that list the care asked, or the area its market
	// does not cover, rather than an empty list or a silent widening to the department (#347).
	if (
		found.results.length === 0 &&
		establishments.length === 0 &&
		page === 1 &&
		place &&
		!query.near
	) {
		const listingSlug = term?.kind === "listing" ? term.slug : null;
		const gap = areaGapOf(country, place, listingSlug);
		const around = listingSlug ? await listingAround(listingSlug, place, country) : null;
		if (gap || around) {
			return { kind: "none_here", place, where: place.name, listingSlug, around, gap };
		}
	}
	// A French establishment of FINESS+ (#323) named above is not repeated among the results.
	const shown = new Set(establishments.map((establishment) => establishment.slug));
	const results = found.results.filter((result) => !shown.has(result.slug));
	return {
		kind: "results",
		...found,
		results,
		establishments,
		placeName: place?.name ?? null,
	};
}

/**
 * The places of care nearest a postcode's point, nearest first, with what "Qui ?" asks (#366):
 * a kind, a name or the places of care it names, or anyone. On the first page, the area its
 * market's sources leave out that the postcode lies in, if any (`nearGapOf`): the list then says
 * so before the nearest it has.
 */
async function nearPostcode(
	point: PostcodePoint,
	term: ReturnType<typeof resolveSearchTerm>,
	filter: ReturnType<typeof whoFilter>,
	page: number,
	country: MarketCountry,
): Promise<Outcome> {
	if (filter === null) return { kind: "unlisted" };
	const siteIds = "name" in filter ? await practiceSitesNamed({ query: filter.name, country }) : [];
	const [found, gap] = await Promise.all([
		searchPractitioners({
			country,
			...(siteIds.length > 0 ? { siteIds } : filter),
			near: { lat: point.lat, lon: point.lon },
			page,
		}),
		page === 1
			? nearGapOf(country, point.place, term?.kind === "listing" ? term.slug : null)
			: null,
	]);
	return {
		kind: "results",
		...found,
		establishments: [],
		placeName: null,
		postcode: { point, gap, listingSlug: term?.kind === "listing" ? term.slug : null },
	};
}

/**
 * A postcode as the page names it: its code and its place ("20144 Hamburg", "SW1A 1AA London",
 * "69003 Lyon 3e Arrondissement"), or its town where that names it (`byTown`: "10000 Zagreb").
 */
function postcodeLabel(point: PostcodePoint, locale: Locale): string {
	return [point.code, point.place && !point.byTown ? placeName(point.place, locale) : point.town]
		.filter(Boolean)
		.join(" ");
}

/**
 * The area a postcode lies in that its market's sources leave out (`nearGapOf`), said before the
 * places of care nearest it: an area its market does not cover, or covers in part (its own
 * text, `AreaGap.<id>`), or a kind of care (or, in Slovakia, any) listed only in some regions,
 * which are named, with the kind's hub where it has one.
 */
async function NearGapNotice({
	locale,
	postcode,
	gap,
}: {
	locale: Locale;
	postcode: NonNullable<Extract<Outcome, { kind: "results" }>["postcode"]>;
	gap: NearGap;
}) {
	const t = euphonic(await getTranslations({ locale, namespace: "SearchPage" }), locale);
	if (gap.kind === "area") {
		const tGap = await getTranslations({ locale, namespace: "AreaGap" });
		const text = <p className="max-w-[65ch] text-body text-ink">{tGap(gap.gap.id)}</p>;
		if (!gap.gap.whole) return text;
		return (
			<section aria-labelledby="near-gap-heading" className={rhythm.group}>
				<h2 id="near-gap-heading" className={sectionTitle}>
					{t("regionalGapTitle", { area: postcodeLabel(postcode.point, locale) })}
				</h2>
				{text}
			</section>
		);
	}
	const labels = await getTaxonomyLabels(locale);
	const name = await coverageAreaName(locale);
	const { listingSlug } = postcode;
	const listing = listingSlug ? (labels.listing(listingSlug) ?? listingSlug) : null;
	const areas = new Intl.ListFormat(locale, { style: "long", type: "conjunction" }).format(
		gap.gap.covered.map(name),
	);
	return (
		<section aria-labelledby="near-gap-heading" className={rhythm.group}>
			<h2 id="near-gap-heading" className={sectionTitle}>
				{t("regionalGapTitle", { area: name(gap.gap.area) })}
			</h2>
			<p className="max-w-[65ch] text-body text-ink">
				{listing && gap.gap.covered.length > NAMED_AREAS
					? t("regionalGapBodyMany", { listing, count: gap.gap.covered.length })
					: listing
						? t("nearGapBodyListing", { listing, areas })
						: t("nearGapBody", { areas })}
			</p>
			{listingSlug ? (
				<p>
					<Link
						href={{ pathname: "/[specialite]", params: { specialite: listingSlug } }}
						className={`link ${standaloneLink} text-body font-semibold`}
					>
						{t("regionalGapHub", { listing: listing ?? listingSlug })}
					</Link>
				</p>
			) : null}
		</section>
	);
}

/** "Où ?" as typed, with its department hint. */
function typedWhere(query: SearchQuery): string {
	return [query.where || query.postcode, query.departmentHint ? `(${query.departmentHint})` : null]
		.filter(Boolean)
		.join(" ");
}

export default async function SearchPage({ params, searchParams }: Props) {
	const { locale: requested } = await params;
	const locale: Locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
	setRequestLocale(locale);
	const raw = await searchParams;
	const chosen = marketOfSegment(first(raw.pays));
	// "Où ?" is a postcode only in the format of the market searched.
	const query = parseSearchQuery(
		{ quoi: first(raw.quoi), ou: first(raw.ou), lieu: first(raw.lieu), pres: first(raw.pres) },
		chosen ?? marketOf(locale),
	);
	const page = pageOf(first(raw.page));
	const outcome = await run(query, page, locale, chosen);

	const t = euphonic(await getTranslations({ locale, namespace: "SearchPage" }), locale);

	return (
		<PublicPage locale={locale} href="/recherche">
			<PageFrame title={t("title")} lead={querySummary(t, query)}>
				{/*
				 * The search again, as typed: its button is the page's one accent. A compact bar that
				 * stays over the results where the window has room (`sticky-search`), loaded on first
				 * use as on the home. It sits close to the title above it and the results under it:
				 * one block with them, not a section of its own.
				 */}
				<div className="-mt-8 flex flex-col gap-6 lg:-mt-12 md:gap-8">
					<div className="sticky-search -mx-5 bg-paper px-5 py-2 sm:-mx-8 sm:px-8">
						<div className="max-w-[60rem]">
							<HomeSearch
								locale={locale}
								idPrefix="search"
								defaultWho={query.who}
								defaultWhere={typedWhere(query)}
								defaultPlaceId={query.placeId}
								compact
							/>
						</div>
					</div>
					<OutcomeView locale={locale} outcome={outcome} query={query} page={page} />
				</div>
			</PageFrame>
		</PublicPage>
	);
}

/** What was searched, in one sentence: the page's lead. */
function querySummary(
	t: Awaited<ReturnType<typeof getTranslations<"SearchPage">>>,
	query: SearchQuery,
): string | null {
	const who = query.who;
	const where = typedWhere(query);
	if (query.near) return who ? t("queryNear", { who }) : t("queryOnlyNear");
	if (who && where) return t("queryWhere", { who, where });
	if (who) return t("query", { who });
	if (where) return t("queryOnlyWhere", { where });
	return null;
}

/**
 * The same search in one of the places offered: its name in "Où ?" (with its department's code
 * in France, as its suggestions write it: "Saint-Denis (93)") and the place itself (`lieu`, its
 * id), which names it alone among the places of that name in every market, two of one
 * department included (#288).
 */
function placeHref(query: SearchQuery, candidate: PlaceSuggestion, country: MarketCountry) {
	const where =
		country === "FR" && candidate.departmentCode
			? `${candidate.name} (${candidate.departmentCode})`
			: candidate.name;
	return {
		pathname: "/recherche" as const,
		query: {
			...(query.who ? { quoi: query.who } : {}),
			ou: where,
			lieu: String(candidate.id),
		},
	};
}

async function PlaceList({
	query,
	candidates,
	locale,
}: {
	query: SearchQuery;
	candidates: PlaceSuggestion[];
	locale: Locale;
}) {
	const t = euphonic(await getTranslations({ locale, namespace: "SearchPage" }), locale);
	return (
		<ul className="flex flex-col">
			{candidates.map((candidate) => (
				<li key={candidate.id}>
					<Link
						href={placeHref(query, candidate, marketOf(locale))}
						className="link inline-flex min-h-11 flex-wrap items-baseline gap-x-2 py-2 text-body"
					>
						<span className="font-semibold">{candidate.alias ?? placeName(candidate, locale)}</span>
						<span className="text-meta text-ink-muted">
							{candidate.kind === "department"
								? t("departmentPlace")
								: candidate.kind === "region"
									? t("regionPlace")
									: [
											candidate.alias ? placeName(candidate, locale) : null,
											placeHint(candidate, marketOf(locale), locale),
										]
											.filter(Boolean)
											.join(" · ")}
						</span>
					</Link>
				</li>
			))}
		</ul>
	);
}

async function OutcomeView({
	locale,
	outcome,
	query,
	page,
}: {
	locale: Locale;
	outcome: Outcome;
	query: SearchQuery;
	page: number;
}) {
	const t = euphonic(await getTranslations({ locale, namespace: "SearchPage" }), locale);
	const browse = (
		<Link href="/annuaire" className={buttonClass("ink")}>
			{t("browseDirectory")}
		</Link>
	);

	switch (outcome.kind) {
		case "start":
			return <EmptyState title={t("startTitle")} description={t("startBody")} action={browse} />;
		case "rpps_missing":
			return (
				<EmptyState
					title={t("rppsTitle", { rpps: outcome.rpps })}
					description={t("rppsBody")}
					action={
						<Link href="/pro" className={buttonClass("ink")}>
							{t("rppsPro")}
						</Link>
					}
				/>
			);
		case "ambiguous_place":
			return (
				<section aria-labelledby="places-heading" className="flex flex-col gap-4">
					<h2 id="places-heading" className={sectionTitle}>
						{t("ambiguousTitle", { where: query.where })}
					</h2>
					<p className="text-body text-ink">{t("ambiguousBody")}</p>
					<PlaceList query={query} candidates={outcome.candidates} locale={locale} />
				</section>
			);
		case "unknown_place":
			return (
				<div className="flex flex-col gap-6">
					<EmptyState
						title={t("unknownPlaceTitle", { where: typedWhere(query) })}
						description={
							outcome.candidates.length > 0 ? t("unknownPlaceSuggest") : t("unknownPlaceBody")
						}
						action={outcome.candidates.length > 0 ? undefined : browse}
					/>
					{outcome.candidates.length > 0 ? (
						<PlaceList query={query} candidates={outcome.candidates} locale={locale} />
					) : null}
				</div>
			);
		case "results":
			if (outcome.results.length === 0 && outcome.establishments.length === 0) {
				return (
					<EmptyState
						title={page > 1 ? t("noMoreTitle") : t("emptyTitle")}
						description={t("emptyBody")}
						action={browse}
					/>
				);
			}
			if (outcome.postcode?.gap) {
				// Near a postcode in an area the sources leave out: said first, then the nearest.
				return (
					<div className={rhythm.sections}>
						<NearGapNotice locale={locale} postcode={outcome.postcode} gap={outcome.postcode.gap} />
						<Results locale={locale} outcome={outcome} query={query} page={page} />
					</div>
				);
			}
			if (outcome.establishments.length === 0) {
				return (
					<Results locale={locale} outcome={outcome} query={outcome.listed ?? query} page={page} />
				);
			}
			return (
				<div className={rhythm.sections}>
					<Establishments locale={locale} establishments={outcome.establishments} />
					{outcome.results.length > 0 ? (
						<Results
							locale={locale}
							outcome={outcome}
							query={outcome.listed ?? query}
							page={page}
						/>
					) : (
						<p className="text-body text-ink-muted">{t("emptyTitle")}</p>
					)}
				</div>
			);
		case "not_covered":
			return <NotCovered locale={locale} country={outcome.country} />;
		case "none_here":
			return <NoneHere locale={locale} outcome={outcome} action={browse} />;
		case "regional_gap":
			return (
				<RegionalGapNotice locale={locale} listingSlug={outcome.listingSlug} gap={outcome.gap} />
			);
		case "unlisted":
			return (
				<EmptyState
					title={t("unlistedTitle", { who: query.who })}
					description={
						// Switzerland says which kinds and cantons it lists, live from the directory.
						marketOf(locale) === "CH"
							? (await getSwissCoverageTexts(locale)).unlisted
							: t("unlistedBody")
					}
					action={browse}
				/>
			);
	}
}

/**
 * A place in a country Apercura does not cover yet: said so, by the country's name, then the open
 * countries, each a link to its home in the visitor's language where it offers it.
 */
async function NotCovered({ locale, country }: { locale: Locale; country: EuropeanCountry }) {
	const t = euphonic(await getTranslations({ locale, namespace: "SearchPage" }), locale);
	const tSearch = await getTranslations({ locale, namespace: "Search" });
	return (
		<div className="flex flex-col gap-4">
			<EmptyState
				title={t("notCoveredTitle", { country: country.covered[CATALOG_LANGUAGES[locale]] })}
				description={t("notCoveredBody")}
			/>
			<ul className="flex flex-col items-center">
				{marketHomes(locale).map((market) => (
					<li key={market.country}>
						<a
							href={market.href}
							hrefLang={market.locale}
							className={`link ${standaloneLink} text-body font-semibold`}
						>
							{tSearch(`markets.${market.country}`)}
						</a>
					</li>
				))}
			</ul>
		</div>
	);
}

/**
 * Nothing found in a place, and why (#347). An area its market does not cover at all (the north
 * of Cyprus, Åland) is said not to be covered; an area some of whose places of care are on no
 * list (Brussels, the German-speaking Community's homes) says which; a kind listed only around
 * the place ("zdravnik" in Bovec) is said to be none there, with the nearest places that list it
 * and its department's page, rather than that page without a word.
 */
async function NoneHere({
	locale,
	outcome,
	action,
}: {
	locale: Locale;
	outcome: Extract<Outcome, { kind: "none_here" }>;
	action: ReactNode;
}) {
	const t = euphonic(await getTranslations({ locale, namespace: "SearchPage" }), locale);
	const tGap = await getTranslations({ locale, namespace: "AreaGap" });
	const listingMessages = forListing(
		await getTranslations({ locale, namespace: "Listing" }),
		outcome.listingSlug,
	);
	const tListing = euphonic(listingMessages, locale);
	const labels = await getTaxonomyLabels(locale);
	const { gap, around, listingSlug } = outcome;
	const where = outcome.place ? placeName(outcome.place, locale) : outcome.where;
	const listing = listingSlug ? (labels.listing(listingSlug) ?? listingSlug) : null;
	const title = gap?.whole
		? t("regionalGapTitle", { area: where })
		: listing
			? t("noneHereTitle", { listing, ...asWhere(placeText(where, locale, outcome.place)) })
			: t("emptyTitle");
	const department = around
		? {
				kind: "department" as const,
				code: around.department.code,
				name: around.department.name,
				departmentCode: around.department.code,
			}
		: null;
	return (
		<div className="flex flex-col gap-6">
			<EmptyState
				title={title}
				description={gap ? tGap(gap.id) : undefined}
				action={around ? undefined : action}
			/>
			{around && listingSlug && listing && department ? (
				<section aria-labelledby="around-heading" className={rhythm.group}>
					<h2 id="around-heading" className={sectionTitle}>
						{t("noneHereAround", { area: placeName(department, locale) })}
					</h2>
					{around.nearest.length > 0 ? (
						<CountLinks
							locale={locale}
							listingSlug={listingSlug}
							items={around.nearest.map((item) => ({
								key: item.id,
								label: item.name,
								href: {
									pathname: "/[specialite]/[dept]/[[...rest]]",
									params: {
										specialite: listingSlug,
										dept: item.departmentSlug,
										rest: [item.slug],
									},
								},
								count: item.practitionerCount,
							}))}
						/>
					) : null}
					<p>
						<Link
							href={{
								pathname: "/[specialite]/[dept]/[[...rest]]",
								params: {
									specialite: listingSlug,
									dept: around.department.slug,
									rest: undefined,
								},
							}}
							className={buttonClass("ink")}
						>
							{tListing("title", { listing, ...placeInText(department, locale, tListing) })}
						</Link>
					</p>
				</section>
			) : null}
		</div>
	);
}

/**
 * The establishments a name names ("Hôpital Lariboisière"), drawn as the results are: the name
 * as the link to the establishment's page, its kind beside it, its address, and its number.
 */
async function Establishments({
	locale,
	establishments,
}: {
	locale: Locale;
	establishments: EstablishmentResult[];
}) {
	const t = euphonic(await getTranslations({ locale, namespace: "SearchPage" }), locale);
	const labels = await getTaxonomyLabels(locale);
	return (
		<section aria-labelledby="establishments-heading" className={rhythm.section}>
			<div className={rhythm.group}>
				<h2 id="establishments-heading" className={sectionTitle}>
					{t("establishmentsHeading")}
				</h2>
				<p className="max-w-[65ch] text-meta text-ink-muted">{t("establishmentsLead")}</p>
			</div>
			<ResultList labelledBy="establishments-heading">
				{establishments.map((establishment) => (
					<ResultItem
						key={establishment.slug}
						name={establishment.name}
						href={{ pathname: "/etablissement/[slug]", params: { slug: establishment.slug } }}
						profession={
							// A French establishment of FINESS+ by its kind ("Pharmacie", #323).
							labels.occupation(establishment.listingSlug) ??
							labels.practiceKind(establishment.kind)
						}
						address={[
							establishment.addressLine,
							cardTownLine(establishment.postcode, establishment.placeName, marketOf(locale)),
						]
							.filter(Boolean)
							.join(", ")}
						action={<EstablishmentAction locale={locale} phone={establishment.phone} />}
					/>
				))}
			</ResultList>
		</section>
	);
}

async function Results({
	locale,
	outcome,
	query,
	page,
}: {
	locale: Locale;
	outcome: Extract<Outcome, { kind: "results" }>;
	query: SearchQuery;
	page: number;
}) {
	const t = euphonic(await getTranslations({ locale, namespace: "SearchPage" }), locale);
	const labels = await getTaxonomyLabels(locale);
	const mapStrings = await getMapStrings(locale);
	const kilometres = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
	const from = (page - 1) * SEARCH_PAGE_SIZE + 1;
	const to = from + outcome.results.length - 1;
	const where = typedWhere(query);
	const pageQuery = (target: number) => ({
		...(query.who ? { quoi: query.who } : {}),
		...(where ? { ou: where } : {}),
		...(where && query.placeId ? { lieu: String(query.placeId) } : {}),
		...(query.near ? { pres: `${query.near.lat},${query.near.lon}` } : {}),
		...(target > 1 ? { page: String(target) } : {}),
	});
	const pins = outcome.results.flatMap((result) =>
		result.lat !== null && result.lon !== null
			? [{ lat: result.lat, lon: result.lon, label: labels.personName(result) }]
			: [],
	);
	const step = `link ${standaloneLink} text-body font-semibold`;
	// The count is exact on the last page; before it, at least what the pages so far hold.
	const count = outcome.hasNext ? page * SEARCH_PAGE_SIZE : to;
	const place = outcome.placeName ?? where;
	// A postcode by its code and its town ("20144 Hamburg"), the town in the page's language.
	const postcode = outcome.postcode ? postcodeLabel(outcome.postcode.point, locale) : null;
	const countLine = query.near
		? t(outcome.hasNext ? "countMoreNear" : "countNear", { count })
		: postcode
			? t(outcome.hasNext ? "countMoreNearPostcode" : "countNearPostcode", {
					count,
					...asWhere(placeText(postcode, locale)),
				})
			: place
				? t(outcome.hasNext ? "countMoreWhere" : "countWhere", {
						count,
						...asWhere(placeText(place, locale)),
					})
				: t(outcome.hasNext ? "countMore" : "count", { count });

	return (
		<section aria-labelledby="results-heading" className={rhythm.section}>
			<div className={rhythm.group}>
				<div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
					{/* The count names the section and its list; "Results" only without one. */}
					<h2 id="results-heading" className={`${sectionTitle} tabular`}>
						{countLine || t("resultsHeading")}
					</h2>
					{page > 1 || outcome.hasNext ? (
						<p className="tabular text-meta text-ink-muted">{t("range", { from, to })}</p>
					) : null}
				</div>
				<p className="max-w-[65ch] text-meta text-ink-muted">
					{query.near
						? t("orderNear")
						: postcode
							? t("orderNearPostcode", { where: postcode })
							: t("orderName")}{" "}
					{/* "Call" only when most of the places listed give a number. */}
					{outcome.results.some((result) => result.nextFreeAt)
						? t("bookingOpenSome", { phone: rowsPhoneArg(outcome.results) })
						: t("bookingNotOpen", { phone: rowsPhoneArg(outcome.results) })}
				</p>
			</div>
			<ResultsMap
				pins={pins}
				styleUrl={clientEnv.NEXT_PUBLIC_MAP_STYLE_URL}
				labels={{
					show: t("map.show"),
					hide: t("map.hide"),
					region: t("map.region"),
					fallback: t("map.fallback"),
				}}
				mapStrings={mapStrings}
			/>
			<ResultList labelledBy="results-heading" start={from > 1 ? from : undefined}>
				{outcome.results.map((result) => {
					const gender = genderOf(result.civilityCode);
					const occupation =
						labels.occupation(result.listingSlug, gender) ??
						labels.profession(result.listingSlug ?? "", gender);
					const address = [
						result.addressLine,
						cardTownLine(result.postcode, result.placeName, marketOf(locale)),
					]
						.filter(Boolean)
						.join(", ");
					return (
						<ResultItem
							key={result.id}
							name={labels.personName(result)}
							href={pageHrefOf(result)}
							profession={occupation}
							siteName={result.siteName}
							address={address}
							notes={[
								where && !query.near && !postcode && !result.inPlace
									? t("outsidePlace", asWhere(placeText(where, locale)))
									: null,
								result.distance !== null ? (
									<span key="distance" className="tabular">
										{t("distance", { km: kilometres.format(result.distance / 1000) })}
									</span>
								) : null,
							]}
							action={<ResultAction locale={locale} place={result} />}
						/>
					);
				})}
			</ResultList>
			{page > 1 || outcome.hasNext ? (
				<nav
					aria-label={t("pagination")}
					className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1"
				>
					{page > 1 ? (
						<Link
							href={{ pathname: "/recherche", query: pageQuery(page - 1) }}
							className={step}
							rel="prev"
						>
							{t("previous")}
						</Link>
					) : (
						<span />
					)}
					{outcome.hasNext && page < MAX_PAGE ? (
						<Link
							href={{ pathname: "/recherche", query: pageQuery(page + 1) }}
							className={step}
							rel="next"
						>
							{t("next")}
						</Link>
					) : null}
				</nav>
			) : null}
		</section>
	);
}
