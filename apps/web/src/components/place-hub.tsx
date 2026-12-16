import { isDutyListing } from "@apercura/core/duty";
import { getTranslations } from "next-intl/server";
import { DutyLink } from "~/components/duty/duty-link";
import { JsonLd } from "~/components/json-ld";
import { CountLinks } from "~/components/listing";
import { PageFrame, PageSection } from "~/components/page-frame";
import { PublicPage } from "~/components/public-page";
import { Trail, type TrailItem, trailEntries } from "~/components/trail";
import { marketOf } from "~/i18n/locales";
import { getPathname, type Href } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { euphonic } from "~/lib/euphony";
import { getTaxonomyLabels } from "~/lib/labels";
import { placeInText, placeLabel } from "~/lib/places";
import { standaloneLink } from "~/lib/rhythm";
import { CONTENT_LANGUAGES } from "~/lib/seo";
import { absoluteUrl, siteOrigin } from "~/lib/site-url";
import { breadcrumbNode, graph, ids, itemListNode, webPageNode } from "~/lib/structured-data";
import type { PlaceHub as PlaceHubData } from "~/server/queries/hubs";
import type { PlaceRef } from "~/server/queries/types";

/**
 * A place hub: the specialties listed in a department, commune or city, its
 * communes (or arrondissements) and its establishments.
 */
export async function PlaceHub({
	locale,
	href,
	trail,
	department,
	place,
	hub,
}: {
	locale: Locale;
	href: Href;
	trail: TrailItem[];
	department: PlaceRef;
	place: PlaceRef;
	hub: PlaceHubData;
}) {
	const t = euphonic(await getTranslations({ locale, namespace: "Directory" }), locale);
	const tListing = euphonic(await getTranslations({ locale, namespace: "Listing" }), locale);
	const tTown = await getTranslations({ locale, namespace: "TownEmbed" });
	const labels = await getTaxonomyLabels(locale);
	// A province says so where it shares its name with its chief town ("dans la province de Liège").
	const name = placeInText(place, locale, tListing);
	const isDepartment = place.kind === "department";
	// A UK region's hub lists its local authorities, each a hub of its own.
	const isRegion = place.kind === "region";
	const landing = (listingSlug: string): Href => ({
		pathname: "/[specialite]/[dept]/[[...rest]]",
		params: {
			specialite: listingSlug,
			dept: department.slug,
			rest: isDepartment || isRegion ? undefined : [place.slug],
		},
	});
	const title = t("placeTitle", name);
	const url = absoluteUrl(href, locale);
	const origin = siteOrigin();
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
					}),
					breadcrumbNode(url, await trailEntries(locale, trail)),
					itemListNode({
						url,
						name: t("specialtiesHeading"),
						items: hub.listings.map((listing) => ({
							name: labels.listing(listing.listingSlug) ?? listing.listingSlug,
							url: `${origin}${getPathname({ href: landing(listing.listingSlug), locale })}`,
						})),
					}),
				])}
			/>
			<PageFrame
				trail={<Trail locale={locale} items={trail} />}
				title={title}
				lead={t("placeLead", { count: hub.total, ...name })}
				meta={
					// A place with pharmacies: who is on duty there, or who to ask at night and on Sundays.
					hub.listings.some(
						(listing) =>
							listing.practitionerCount > 0 && isDutyListing(marketOf(locale), listing.listingSlug),
					) ? (
						<DutyLink
							locale={locale}
							department={isDepartment || isRegion ? place : department}
							commune={isDepartment || isRegion ? null : place}
						/>
					) : null
				}
			>
				<PageSection id="specialties-heading" title={t("specialtiesHeading")}>
					<CountLinks
						locale={locale}
						items={hub.listings.map((listing) => ({
							key: listing.listingSlug,
							label: labels.listing(listing.listingSlug) ?? listing.listingSlug,
							href: landing(listing.listingSlug),
							count: listing.practitionerCount,
						}))}
					/>
				</PageSection>
				{hub.places.length > 0 ? (
					<PageSection
						id="places-heading"
						title={
							isRegion
								? t("authoritiesHeading", name)
								: isDepartment
									? t("communesHeading", name)
									: t("arrondissementsHeading")
						}
					>
						<CountLinks
							locale={locale}
							items={hub.places.map((item) => ({
								key: item.id,
								label: placeLabel(item, marketOf(locale), locale),
								href:
									item.kind === "department"
										? { pathname: "/annuaire/[dept]", params: { dept: item.slug } }
										: {
												pathname: "/annuaire/[dept]/[commune]",
												params: { dept: department.slug, commune: item.slug },
											},
								count: item.practitionerCount,
							}))}
						/>
					</PageSection>
				) : null}
				{hub.establishments.length > 0 ? (
					<PageSection id="establishments-heading" title={t("establishmentsHeading", name)}>
						<CountLinks
							locale={locale}
							items={hub.establishments.map((item) => ({
								key: item.slug,
								label: item.name,
								href: { pathname: "/etablissement/[slug]", params: { slug: item.slug } },
								count: item.practitionerCount,
							}))}
						/>
					</PageSection>
				) : null}
				<p>
					{/* Loaded in full: the page's own policy lets it preview a frame (~/proxy). */}
					<a
						href={`${getPathname({ href: "/sur-votre-site", locale })}?lieu=${place.id}`}
						rel="nofollow"
						className={`link ${standaloneLink}`}
					>
						{tTown("link")}
					</a>
				</p>
			</PageFrame>
		</PublicPage>
	);
}
