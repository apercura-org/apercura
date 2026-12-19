import { landingRoute } from "@apercura/core";
import { isDutyListing } from "@apercura/core/duty";
import type { Metadata } from "next";
import NextLink from "next/link";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DutyLink } from "~/components/duty/duty-link";
import { RelatedGuides } from "~/components/guides";
import { HeroBand } from "~/components/hero-band";
import { HomeSearch } from "~/components/home-search";
import { CareKindIcon, PlaceTiles, pillClass } from "~/components/home-tiles";
import { JsonLd } from "~/components/json-ld";
import { ListingFacts } from "~/components/listing";
import { PageSection } from "~/components/page-frame";
import { PublicPage } from "~/components/public-page";
import { Trail, type TrailItem, trailEntries } from "~/components/trail";
import { marketOf } from "~/i18n/locales";
import { getPathname, type Href } from "~/i18n/navigation";
import { type Locale, routing } from "~/i18n/routing";
import { forListing } from "~/lib/croatian-wording";
import { guidesForListing } from "~/lib/guides/catalog";
import { getTaxonomyLabels, inSentence } from "~/lib/labels";
import {
	gpCoverageNoteOf,
	isMarketListingSlug,
	listingCoverageOf,
	listingFees,
	protectedTitleNoticeOf,
} from "~/lib/market";
import { phoneArg, phoneReach } from "~/lib/phone-reach";
import { placeLabel } from "~/lib/places";
import { rhythm, sectionTitle } from "~/lib/rhythm";
import { CONTENT_LANGUAGES, DESCRIPTION_MAX, fitText, pageMetadata, pickTitle } from "~/lib/seo";
import { absoluteUrl, siteOrigin } from "~/lib/site-url";
import { breadcrumbNode, graph, ids, itemListNode, webPageNode } from "~/lib/structured-data";
import { databaseAvailable } from "~/server/db";
import { getMarketOverview, getPhoneCoverage } from "~/server/queries/hubs";
import { getLandingPage, sampleListingSlugs } from "~/server/queries/landing";
import { getSwissCoverageTexts } from "~/server/queries/swiss-coverage";

export const ensureStatic = "navigation";
/**
 * The response status (404, 308) is decided from the URL before anything
 * renders, so the page blocks on its params by design instead of streaming a
 * shell: a late notFound() inside Suspense would answer 200.
 */
export const instant = false;

export async function generateStaticParams() {
	const slugs = (await databaseAvailable()) ? await sampleListingSlugs(5) : [];
	// "exemple" is not a listing slug: it answers 404 without touching the database.
	return (slugs.length > 0 ? slugs : ["exemple"]).map((specialite) => ({ specialite }));
}

type Props = PageProps<"/[locale]/[specialite]">;

/** Specialty hub (`/cardiologue`): France-wide facts and the departments where it is listed. */
async function resolve(params: Props["params"]) {
	const { locale: requested, specialite } = await params;
	const locale: Locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
	// Reserved first segments (praticien, annuaire, pro…) are never listings.
	if (!isMarketListingSlug(locale, specialite)) notFound();
	const country = marketOf(locale);
	const data = await getLandingPage({
		country,
		listingSlug: specialite,
		place: null,
		isCity: false,
		page: 1,
	});
	const decision = landingRoute(data?.landing ?? null);
	if (decision.kind !== "page" || !data) notFound();
	return {
		locale,
		country,
		listingSlug: specialite,
		data,
		indexable: decision.indexable,
		href: { pathname: "/[specialite]", params: { specialite } } as const,
	};
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { locale, country, listingSlug, data, indexable, href } = await resolve(params);
	const t = forListing(await getTranslations({ locale, namespace: "Listing" }), listingSlug);
	const labels = await getTaxonomyLabels(locale);
	const listing = labels.listing(listingSlug) ?? listingSlug;
	const count = data.landing.practitionerCount;
	const phones = (await getPhoneCoverage(country)).listings[listingSlug];
	const values = {
		listing,
		count,
		occupation: inSentence(listing, locale),
		fees: listingFees(locale, listingSlug),
		// The description promises phone numbers only when most of the listing's pages have one.
		phone: phoneArg(phones !== undefined && phoneReach(phones) === "most"),
	};
	return pageMetadata({
		locale,
		href,
		title: pickTitle([t("hubMetaTitle", values), t("hubMetaTitleShort", values)]),
		description: fitText([t("hubMetaDescription", values)], DESCRIPTION_MAX),
		indexable,
	});
}

export default async function SpecialtyHub({ params }: Props) {
	const { locale, country, listingSlug, data, href } = await resolve(params);
	setRequestLocale(locale);
	const t = forListing(await getTranslations({ locale, namespace: "Listing" }), listingSlug);
	const tHome = await getTranslations({ locale, namespace: "HomePage" });
	const tP = await getTranslations({ locale, namespace: "Practitioner" });
	const labels = await getTaxonomyLabels(locale);
	const listing = labels.listing(listingSlug) ?? listingSlug;
	const count = data.landing.practitionerCount;
	const title = t("hubTitle", { listing });
	// France's osteopaths, psychotherapists, chiropractors and psychologists: a protected title, not
	// a health profession of the public health code, said under the lead.
	const protectedTitle = protectedTitleNoticeOf(locale, listingSlug);
	// Germany's pharmacies, care homes and hospices (some Länder) and Sweden's health centres (one
	// region): said under the title.
	const coverage = listingCoverageOf(locale, listingSlug);
	// Latvia's GP practices: those with a published address only, said under the title.
	const gpCoverage = gpCoverageNoteOf(locale, listingSlug);
	// Switzerland's lists cover some cantons only: the ones its published facilities come from.
	const swissCoverage =
		country === "CH" ? (await getSwissCoverageTexts(locale)).listing(listingSlug) : null;
	// The market's other listings, from the overview the home already caches: quick links.
	const overview = await getMarketOverview(country);
	const others = overview.listings
		.filter((other) => other.listingSlug !== listingSlug)
		.flatMap((other) => {
			const label = labels.listing(other.listingSlug);
			return label ? [{ slug: other.listingSlug, label }] : [];
		});
	const trail: TrailItem[] = [{ label: listing, href }];
	const url = absoluteUrl(href, locale);
	const origin = siteOrigin();
	const departmentHref = (dept: string): Href => ({
		pathname: "/[specialite]/[dept]/[[...rest]]",
		params: { specialite: listingSlug, dept, rest: undefined },
	});
	// The places, the largest first, as tiles; the structured data keeps the directory's order.
	const places = [...data.nearby]
		.sort((a, b) => b.practitionerCount - a.practitionerCount || a.name.localeCompare(b.name))
		.map((department) => ({
			key: department.id,
			label: placeLabel(department, country, locale),
			href: getPathname({ href: departmentHref(department.slug), locale }),
			count: department.practitionerCount,
		}));
	const lead = swissCoverage ? (
		// The cantons Switzerland covers for this kind, after the count.
		<>
			{t("hubLead", { count, listing })} {swissCoverage}
		</>
	) : (
		t("hubLead", { count, listing })
	);

	return (
		<PublicPage locale={locale} href={href}>
			<JsonLd
				data={graph([
					webPageNode({
						url,
						origin,
						name: title,
						language: CONTENT_LANGUAGES[locale],
						type: "CollectionPage",
						hasBreadcrumb: true,
						mainEntity: ids.list(url),
						dateModified: data.landing.updatedAt,
					}),
					breadcrumbNode(url, await trailEntries(locale, trail)),
					itemListNode({
						url,
						name: t("departmentsHeading", { listing }),
						items: data.nearby.map((department) => ({
							name: placeLabel(department, country, locale),
							url: `${origin}${getPathname({ href: departmentHref(department.slug), locale })}`,
						})),
					}),
				])}
			/>
			{/* The hub's hero: a lighter band than the home's, its search scoped to this listing. */}
			<HeroBand
				compact
				before={<Trail locale={locale} items={trail} />}
				icon={<CareKindIcon slug={listingSlug} />}
				title={title}
				lead={
					<>
						<p>{lead}</p>
						{coverage || gpCoverage ? (
							<p className="mt-2 text-body">
								{coverage
									? coverage.key === "healthCentreCoverage"
										? t("healthCentreCoverage", { regions: coverage.places })
										: t(coverage.key, { states: coverage.places })
									: t("gpCoverage")}
							</p>
						) : null}
						{protectedTitle ? (
							<p data-protected-title className="mt-2 text-body">
								{tP("protectedTitle", protectedTitle)}
							</p>
						) : null}
					</>
				}
			>
				<div className="max-w-3xl">
					<HomeSearch locale={locale} idPrefix="hub-search" hero fixedWho={listing} />
				</div>
			</HeroBand>
			<div className={`${rhythm.column} flex flex-col gap-14 py-12 lg:gap-20 lg:py-16`}>
				{/* A market's pharmacies with a rota: who is on duty now, before the places. */}
				{isDutyListing(country, listingSlug) ? <DutyLink locale={locale} /> : null}
				<PageSection
					id="departments-heading"
					title={t("departmentsHeading", { listing })}
					intro={t("departmentsIntro")}
				>
					<PlaceTiles
						items={places}
						count={(value) => t("count", { count: value })}
						more={tHome("market.moreListings")}
						closing={{
							label: t("browseDirectory"),
							href: getPathname({ href: "/annuaire", locale }),
						}}
					/>
				</PageSection>

				<ListingFacts
					locale={locale}
					listingSlug={listingSlug}
					payload={data.landing.payload}
					updatedAt={data.landing.updatedAt}
					figures
				/>

				<RelatedGuides locale={locale} guides={guidesForListing(listingSlug)} tiles />

				{others.length > 0 ? (
					<section aria-labelledby="other-listings-heading" className="flex flex-col gap-4">
						<h2 id="other-listings-heading" className={sectionTitle}>
							{tHome("market.listingsHeading")}
						</h2>
						<ul className="flex flex-wrap gap-2">
							{others.map((other) => (
								<li key={other.slug}>
									<NextLink
										href={getPathname({
											href: { pathname: "/[specialite]", params: { specialite: other.slug } },
											locale,
										})}
										className={pillClass}
									>
										{other.label}
									</NextLink>
								</li>
							))}
						</ul>
					</section>
				) : null}
			</div>
		</PublicPage>
	);
}
