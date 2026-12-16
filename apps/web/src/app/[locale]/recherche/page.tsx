import { parseSearchQuery, type SearchQuery } from "@apercura/core";
import type { EuropeanCountry } from "@apercura/core/geo";
import { isHrFacilityListingSlug } from "@apercura/core/taxonomy";
import { buttonClass, EmptyState } from "@apercura/ui";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { HomeSearch } from "~/components/home-search";
import { CountLinks } from "~/components/listing";
import { NewPatientAlertLink } from "~/components/new-patient-alert-link";
import { NewPatientAlertSearchLink } from "~/components/new-patient-alert-search-link";
import {
	NewPatientsFilterLine,
	NewPatientsNote,
	newPatientsSearch,
} from "~/components/new-patients";
import { PageFrame } from "~/components/page-frame";
import { PublicPage } from "~/components/public-page";
import { coverageAreaName, RegionalGapNotice } from "~/components/regional-gap-notice";
import {
	AwayNote,
	EstablishmentAction,
	ResultAction,
	ResultItem,
	ResultList,
} from "~/components/results";
import { ResultsMap } from "~/components/results-map";
import { clientEnv } from "~/env";
import { CATALOG_LANGUAGES, type MarketCountry, marketOf, marketOfSegment } from "~/i18n/locales";
import { Link, redirect } from "~/i18n/navigation";
import { type Locale, routing } from "~/i18n/routing";
import { forListing } from "~/lib/croatian-wording";
import { euphonic } from "~/lib/euphony";
import { genderOf, getTaxonomyLabels } from "~/lib/labels";
import { getMapStrings } from "~/lib/map-strings";
import { marketHomes } from "~/lib/market-homes";
import { listsPractices } from "~/lib/markets";
import { pageHrefOf } from "~/lib/page-href";
import { rowsPhoneArg } from "~/lib/phone-reach";
import { asWhere, placeHint, placeInText, placeName, placeText } from "~/lib/places";
import { cardTownLine } from "~/lib/practitioner-view";
import { NAMED_AREAS } from "~/lib/regional-gap";
import { rhythm, sectionTitle, standaloneLink } from "~/lib/rhythm";
import type { NearGap } from "~/server/near-gap";
import type { PostcodePoint } from "~/server/queries/postcodes";
import { readResultSchedules } from "~/server/queries/schedule";
import {
	type EstablishmentResult,
	type PlaceSuggestion,
	SEARCH_PAGE_SIZE,
} from "~/server/queries/search";
import { getSwissCoverageTexts } from "~/server/queries/swiss-coverage";
import { type SearchOutcome, searchOutcome } from "~/server/search-outcome";
import { SEARCH_CHECKED_HEADER, searchRedirect } from "~/server/search-redirect";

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

function pageOf(value: string | undefined): number {
	const page = Number(value);
	return Number.isInteger(page) && page >= 1 ? Math.min(page, MAX_PAGE) : 1;
}

type Outcome = SearchOutcome;

/**
 * Applies the search rules, redirecting (307) when the query names a page: an
 * RPPS number goes to its practitioner page, a specialty in a place to its
 * listing page, a specialty alone to its hub. Everything else is a list
 * (`searchOutcome`, shared with the MCP server's `search_care`).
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
	// The proxy has already looked this query up and found no page for it: never twice (#255).
	// A client-side navigation the proxy did not see is looked up here.
	const checked = (await headers()).get(SEARCH_CHECKED_HEADER) === "1";
	const target = checked ? null : await searchRedirect(query, page, locale, chosen);
	if (target) redirect(target);
	return searchOutcome(query, page, locale);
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
		{
			quoi: first(raw.quoi),
			ou: first(raw.ou),
			lieu: first(raw.lieu),
			pres: first(raw.pres),
			nouveaux: first(raw.nouveaux),
		},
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
								onlyNewPatients={query.newPatients}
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

/** The parameters of a search, without its page nor its filter on new patients. */
function searchParamsOf(query: SearchQuery): Record<string, string> {
	const where = typedWhere(query);
	return {
		...(query.who ? { quoi: query.who } : {}),
		...(where ? { ou: where } : {}),
		...(where && query.placeId ? { lieu: String(query.placeId) } : {}),
		...(query.near ? { pres: `${query.near.lat},${query.near.lon}` } : {}),
	};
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
	const search = {
		...(query.who ? { quoi: query.who } : {}),
		ou: where,
		lieu: String(candidate.id),
	};
	return query.newPatients
		? newPatientsSearch(search)
		: { pathname: "/recherche" as const, query: search };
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
			if (outcome.results.length === 0 && outcome.newPatients?.on && page === 1) {
				// Nobody who says so is not nobody: how many said anything, then everyone.
				return (
					<div className="flex flex-col gap-6">
						<NewPatientsFilterLine
							locale={locale}
							filter={outcome.newPatients}
							query={searchParamsOf(query)}
						/>
						<EmptyState
							title={t("newPatients.emptyTitle")}
							description={t("newPatients.emptyBody")}
							action={<NewPatientAlertSearchLink locale={locale} query={query} />}
						/>
					</div>
				);
			}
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
			<NewPatientAlertLink locale={locale} listingSlug={listingSlug} place={outcome.place} />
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
	const tPage = await getTranslations({ locale, namespace: "PractitionerPage" });
	const schedules = await readResultSchedules(outcome.results.map((result) => result.id));
	const { newPatients } = outcome;
	const kilometres = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
	const from = (page - 1) * SEARCH_PAGE_SIZE + 1;
	const to = from + outcome.results.length - 1;
	const where = typedWhere(query);
	const pageQuery = (target: number) => ({
		...searchParamsOf(query),
		...(newPatients?.on ? { nouveaux: "1" } : {}),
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
				{/* Nothing to choose while nobody has stated it, nor with one result: its line says it. */}
				{newPatients &&
				(newPatients.on ||
					(newPatients.stated !== 0 && (page > 1 || outcome.results.length > 1))) ? (
					<NewPatientsFilterLine
						locale={locale}
						filter={newPatients}
						query={searchParamsOf(query)}
					/>
				) : null}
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
					const schedule = schedules[result.id];
					const awayUntil = schedule?.awayUntil;
					const statement = schedule?.newPatients.find((item) => item.siteId === result.siteId);
					return (
						<ResultItem
							key={result.id}
							name={labels.personName(result)}
							href={pageHrefOf(result)}
							profession={occupation}
							siteName={result.siteName}
							address={address}
							notes={[
								awayUntil ? (
									<AwayNote
										key="away"
										locale={locale}
										until={awayUntil}
										closes={
											listsPractices(marketOf(locale)) ||
											isHrFacilityListingSlug(result.listingSlug)
										}
									/>
								) : null,
								statement ? (
									<NewPatientsNote key="new-patients" locale={locale} statement={statement} />
								) : result.acceptsNewPatients !== null ? (
									// Slovenia: as the insurer's list says.
									tPage(
										result.acceptsNewPatients
											? "slovenia.listingAccepts"
											: "slovenia.listingClosed",
									)
								) : null,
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
