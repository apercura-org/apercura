import { type MissionSummary, SMALL_COUNT } from "@apercura/core/territories";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { cache } from "react";
import { PageFrame, PageSection } from "~/components/page-frame";
import { PageGraph } from "~/components/page-graph";
import { PublicOpeningItem } from "~/components/public-opening-item";
import { PublicPage } from "~/components/public-page";
import { PublicTools } from "~/components/public-tools";
import { TerritoryFactsView } from "~/components/territories/territory-facts";
import { TerritoryPresentation } from "~/components/territories/territory-presentation";
import { TextLink } from "~/components/text-link";
import { Trail, type TrailItem } from "~/components/trail";
import { getPathname, type Href } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { noonOf, parseIsoDate } from "~/lib/agenda-time";
import { localeOf } from "~/lib/institutional";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { rhythm, standaloneLink } from "~/lib/rhythm";
import { DESCRIPTION_MAX, fitText, pageMetadata } from "~/lib/seo";
import { TERRITORY_PAGE_PATH } from "~/lib/territory-page-path";
import { getDb } from "~/server/db";
import type { PublicOpening } from "~/server/openings/public";
import { publicModules } from "~/server/public-modules";
import { photoUrl } from "~/server/storage";
import { territoryArea } from "~/server/territories/area";
import { TERRITORY_SETTINGS, territoriesOffered } from "~/server/territories/config";
import { contentOf } from "~/server/territories/content";
import { getTerritoryFacts } from "~/server/territories/facts";
import { territoryOffers } from "~/server/territories/offers";
import { publishedTerritory } from "~/server/territories/public";

/**
 * Read for each request, like the page of the openings: an opening taken back, a replacement
 * filled or a page taken down is gone at the next visit. The area's facts are cached.
 */
export const instant = false;

type Props = PageProps<"/[locale]/remplacement/territoires/[slug]">;

const hrefOf = (slug: string): Href => ({ pathname: TERRITORY_PAGE_PATH, params: { slug } });

/** Once per request, for the metadata and the page. */
const readTerritory = cache((slug: string) => publishedTerritory(getDb(), slug));

/** The territory, or a 404: the proxy applies the same rules before the page starts streaming. */
async function territoryOf(locale: Locale, slug: string) {
	await connection();
	if (!territoriesOffered(locale)) notFound();
	return (await readTerritory(slug)) ?? notFound();
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = await localeOf(params);
	const territory = await territoryOf(locale, (await params).slug);
	const t = await getTranslations({ locale, namespace: "Territories.page" });
	return pageMetadata({
		locale,
		href: hrefOf(territory.slug),
		title: t("metaTitle", { name: territory.name }),
		description: fitText([t("metaDescription", { name: territory.name })], DESCRIPTION_MAX),
		indexable: true,
	});
}

/**
 * The page of a territory (docs/territories.md): what practices look for in an area, what the
 * directory says of it, and what the public body that pays for the page wrote. It ranks nobody:
 * the openings are in the order of the national page, the counts are the directory's.
 */
export default async function TerritoryPage({ params }: Props) {
	const locale = await localeOf(params);
	setRequestLocale(locale);
	const territory = await territoryOf(locale, (await params).slug);
	const t = await getTranslations({ locale, namespace: "Territories.page" });
	const db = getDb();
	const [offers, facts] = await Promise.all([
		territoryArea(db, territory.id).then((area) => territoryOffers(db, area, Date.now())),
		getTerritoryFacts(territory.id),
	]);
	const { name, logoKey } = territory;
	const href = hrefOf(territory.slug);
	const trail: TrailItem[] = [{ label: name, href }];
	const presented = Object.values(contentOf(territory)).some((value) => value !== null);
	return (
		<PublicPage locale={locale} href={href}>
			<PageGraph
				locale={locale}
				href={href}
				name={t("title", { name })}
				description={t("metaDescription", { name })}
				trail={trail}
			/>
			<PageFrame
				trail={<Trail locale={locale} items={trail} />}
				title={t("title", { name })}
				lead={t("lead")}
				meta={<p className="max-w-[65ch] text-body text-ink">{t("paid", { name })}</p>}
			>
				{presented ? (
					<PageSection id="territory-heading" title={t("word", { name })}>
						<TerritoryPresentation
							locale={locale}
							name={name}
							introduction={territory.introduction}
							logoUrl={logoKey === null ? null : photoUrl(logoKey)}
							website={territory.website}
							contactName={territory.contactName}
							contactEmail={territory.contactEmail}
							contactPhone={territory.contactPhone}
						/>
					</PageSection>
				) : null}
				{offers.openings ? <Openings locale={locale} openings={offers.openings} /> : null}
				{offers.missions ? <Missions locale={locale} missions={offers.missions} /> : null}
				<PageSection id="area-heading" title={t("area")} intro={t("areaIntro")}>
					<TerritoryFactsView locale={locale} facts={facts} />
				</PageSection>
				<PublicTools locale={locale} modules={publicModules()} />
			</PageFrame>
		</PublicPage>
	);
}

/** The openings everyone may read, by kind, the latest published first in each. */
async function Openings({
	locale,
	openings,
}: {
	locale: Locale;
	openings: readonly PublicOpening[];
}) {
	const t = await getTranslations({ locale, namespace: "Territories.page" });
	const tKinds = await getTranslations({ locale, namespace: "OpeningsPage.kinds" });
	const kinds = [...new Set(openings.map(({ kind }) => kind))];
	return (
		<PageSection
			id="openings-heading"
			title={t("openings")}
			intro={openings.length > 0 ? t("openingsOrder") : undefined}
		>
			{openings.length === 0 ? (
				<p className="text-body text-ink">{t("noOpening")}</p>
			) : (
				<div className={rhythm.blocks}>
					{kinds.map((kind) => (
						<div key={kind} className={rhythm.section}>
							<h3 className="type-subtitle text-ink">{tKinds(kind)}</h3>
							<ul className="flex flex-col gap-6">
								{openings
									.filter((opening) => opening.kind === kind)
									.map((opening) => (
										<PublicOpeningItem key={opening.id} locale={locale} opening={opening} />
									))}
							</ul>
						</div>
					))}
				</div>
			)}
		</PageSection>
	);
}

/**
 * The open replacements, as a number and days: whose they are and where is for practitioners of
 * the profession, once signed in (docs/locum.md).
 */
async function Missions({ locale, missions }: { locale: Locale; missions: MissionSummary }) {
	const t = await getTranslations({ locale, namespace: "Territories.page" });
	const format = await getFormatter({ locale });
	const day = (iso: string) => {
		const date = parseIsoDate(iso);
		return date ? format.dateTime(noonOf(date), { timeZone: "UTC", dateStyle: "long" }) : iso;
	};
	const { count, dates } = missions;
	const shown = dates.slice(0, TERRITORY_SETTINGS.missionDates);
	return (
		<PageSection id="missions-heading" title={t("missions")} intro={t("missionsIntro")}>
			<p className="text-body text-ink">
				{count === "few" ? t("fewMissions", { limit: SMALL_COUNT }) : t("missionCount", { count })}
			</p>
			{shown.length > 0 ? (
				<ul className="grid gap-x-8 gap-y-2 text-body text-ink sm:grid-cols-2">
					{shown.map(({ startsOn, endsOn, missions: same }) => (
						<li key={`${startsOn} ${endsOn}`}>
							{startsOn === endsOn
								? t("missionDay", { day: day(startsOn), count: same })
								: t("missionDays", { from: day(startsOn), to: day(endsOn), count: same })}
						</li>
					))}
				</ul>
			) : null}
			{dates.length > shown.length ? (
				<p className="text-meta text-ink-muted">{t("firstDates", { count: shown.length })}</p>
			) : null}
			<p>
				<TextLink
					href={getPathname({ href: PRO_ROUTES.locum, locale })}
					rel="nofollow"
					className={`${standaloneLink} text-body`}
				>
					{t("seeMissions")}
				</TextLink>
			</p>
		</PageSection>
	);
}
