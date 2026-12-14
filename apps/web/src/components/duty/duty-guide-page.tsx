import type { ResolvedChannel } from "@apercura/core/duty";
import { Notice } from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "~/components/json-ld";
import { type CountLink, LinkColumns } from "~/components/link-columns";
import { PractitionerResults } from "~/components/listing";
import { PageFrame, PageSection } from "~/components/page-frame";
import { PublicPage } from "~/components/public-page";
import { Trail, type TrailItem, trailEntries } from "~/components/trail";
import { getPathname, type Href, Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { euphonic } from "~/lib/euphony";
import { getTaxonomyLabels } from "~/lib/labels";
import { pageHrefOf } from "~/lib/page-href";
import type { PlaceText } from "~/lib/places";
import { rhythm, standaloneLink } from "~/lib/rhythm";
import { CONTENT_LANGUAGES } from "~/lib/seo";
import { absoluteUrl, siteOrigin } from "~/lib/site-url";
import { breadcrumbNode, dutyListNode, graph, ids, webPageNode } from "~/lib/structured-data";
import type { DutyGuideData } from "~/server/duty-guide";
import { DutyGuideSections } from "./duty-guide";

/** No place: a market's hub, which lists no pharmacies of its own. */
const NO_PLACE: PlaceText = { place: "", placeAt: "", placeOf: "" };

/**
 * A guide page of on-duty pharmacies: a market's hub without a rota, a department's or a
 * commune's page where no rota Apercura reads covers it. It says so first, then who to ask, the
 * pharmacies an authority designates, the place's pharmacies (each linked to its page, with its
 * address and a call), the rules of the night and the emergency numbers, then the places below or
 * around it. No "on duty now", no opening hours: Apercura does not know who is on duty there.
 */
export async function DutyGuidePage({
	locale,
	country,
	href,
	trail,
	title,
	lead,
	notice,
	place,
	data,
	hub = false,
	localChannels,
	areas,
	links,
}: {
	locale: Locale;
	country: string;
	href: Href;
	trail: TrailItem[];
	title: string;
	lead: string;
	/** What Apercura does not receive here, first on the page. */
	notice: string;
	/** The area in the page's sentences; null on a market's hub. */
	place: PlaceText | null;
	data: DutyGuideData;
	hub?: boolean;
	localChannels?: readonly ResolvedChannel[];
	/** The places the page links to, under their heading. */
	areas: { heading: string; intro: string; items: CountLink[] } | null;
	/** The pages around it: the place's pharmacy listing, its department's guide, the hub. */
	links: { href: Href; label: string }[];
}) {
	const t = euphonic(await getTranslations({ locale, namespace: "DutyInfo" }), locale);
	const labels = await getTaxonomyLabels(locale);
	const url = absoluteUrl(href, locale);
	const origin = siteOrigin();
	const rows = data.landing && place !== null ? data.landing.rows : [];
	const pharmacies = rows.map((row) => {
		const pageUrl = `${origin}${getPathname({ href: pageHrefOf(row), locale })}`;
		return {
			id: ids.dutyPharmacy(url, String(row.id)),
			name: labels.personName(row),
			url: pageUrl,
			phone: row.phone,
			addressLine: row.addressLine,
			addressComplement: null,
			postcode: row.postcode,
			placeName: row.placeName,
			country,
			// A guide page states no hours: Apercura does not know the rota here.
			hours: [],
		};
	});
	const count = data.count;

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
						mainEntity: pharmacies.length > 0 ? ids.list(url) : undefined,
					}),
					breadcrumbNode(url, await trailEntries(locale, trail)),
					...(pharmacies.length > 0
						? [
								dutyListNode({
									url,
									name: t("pharmaciesHeading", place ?? NO_PLACE),
									pharmacies,
								}),
							]
						: []),
				])}
			/>
			<PageFrame
				trail={<Trail locale={locale} items={trail} />}
				title={title}
				lead={lead}
				meta={
					<Notice role="none" className="mt-2 max-w-[65ch]">
						{notice}
					</Notice>
				}
			>
				<DutyGuideSections
					locale={locale}
					country={country}
					guide={data.guide}
					place={place}
					hub={hub}
					localChannels={localChannels}
					pharmacies={
						place !== null && data.listingSlug ? (
							<PageSection
								id="pharmacies-heading"
								title={t("pharmaciesHeading", place)}
								intro={count > 0 ? t("pharmaciesIntro", place) : t("pharmaciesNone", place)}
							>
								{rows.length > 0 ? (
									<PractitionerResults
										locale={locale}
										listingSlug={data.listingSlug}
										labelledBy="pharmacies-heading"
										rows={rows}
									/>
								) : null}
							</PageSection>
						) : null
					}
				/>

				{areas && areas.items.length > 0 ? (
					<PageSection id="areas-heading" title={areas.heading} intro={areas.intro}>
						<LinkColumns
							items={areas.items}
							columns={3}
							count={(value) => t("count", { count: value })}
						/>
					</PageSection>
				) : null}

				{links.length > 0 ? (
					<nav aria-label={t("linksLabel")} className={rhythm.group}>
						<ul className="flex flex-col">
							{links.map((link) => (
								<li key={link.label}>
									<Link href={link.href} className={`link ${standaloneLink}`}>
										{link.label}
									</Link>
								</li>
							))}
						</ul>
					</nav>
				) : null}
			</PageFrame>
		</PublicPage>
	);
}
