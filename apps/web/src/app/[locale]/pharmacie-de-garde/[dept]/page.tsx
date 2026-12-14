import { dutyPlaceLevel } from "@apercura/core/duty";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DutyBoardPage } from "~/components/duty/duty-board";
import { marketTexts } from "~/components/duty/duty-guide";
import { DutyGuidePage } from "~/components/duty/duty-guide-page";
import { getPathname, type Href, permanentRedirect } from "~/i18n/navigation";
import { euphonic } from "~/lib/euphony";
import { isDepartmentSlug, placeInText, placeName } from "~/lib/places";
import { shortPlaceName } from "~/lib/seo";
import { dutyGuideMetadata, getDutyGuideData, guideAreas } from "~/server/duty-guide";
import { dutyContext, dutyMarketContext, dutyMetadata, liveMarket } from "~/server/duty-page";
import { getDutyEntries } from "~/server/queries/duty";
import { resolvePlace } from "~/server/queries/places";
import type { PlaceRef } from "~/server/queries/types";

/**
 * The pharmacies on duty of a department a rota covers (a Cypriot district), and its communes
 * with a duty, rendered for each request (`dutyContext`); elsewhere, in a market with pharmacy
 * pages, the department's guide (`DutyGuidePage`: who to ask, its pharmacies and towns), cached as
 * the listings. A department under an old slug moves (308); a market without pharmacy pages has
 * no department page (404).
 */
export const instant = false;

/**
 * A district's slug only when the build has a database; "-" is not a department slug and
 * answers 404 without touching it. Any other district is prerendered on its first request,
 * when its status (404, 308) is decided before the response starts.
 */
export async function generateStaticParams() {
	return [{ dept: "-" }];
}

type Props = PageProps<"/[locale]/pharmacie-de-garde/[dept]">;

async function resolve({ params }: Props) {
	const { locale: requested, dept } = await params;
	const market = dutyMarketContext(requested);
	if (!isDepartmentSlug(dept, market.country)) notFound();
	const resolution = await resolvePlace(market.country, dept, null);
	if (resolution.kind === "not_found") notFound();
	if (resolution.kind === "moved") {
		permanentRedirect({
			href: { pathname: "/pharmacie-de-garde/[dept]", params: { dept: resolution.departmentSlug } },
			locale: market.locale,
		});
	}
	const department = resolution.department;
	const level = dutyPlaceLevel(market.country, department.code);
	if (!level) notFound();
	const pageHref = { pathname: "/pharmacie-de-garde/[dept]", params: { dept } } as const;
	if (level === "guide") {
		const guide = await getDutyGuideData({
			country: market.country,
			department,
			place: null,
			isCity: false,
		});
		return { kind: "guide" as const, market, department, guide, href: pageHref };
	}
	const context = await dutyContext(liveMarket(market));
	const data = await getDutyEntries(
		context.country,
		{ kind: "department", place: { id: department.id, code: department.code } },
		context.day,
	);
	return { kind: "live" as const, context, department, data, href: pageHref };
}

/** The department's three names: in a sentence, as a name, and shortened for a title. */
async function placeTexts(locale: Parameters<typeof placeName>[1], place: PlaceRef) {
	const tListing = euphonic(await getTranslations({ locale, namespace: "Listing" }), locale);
	return {
		text: placeInText(place, locale, tListing),
		name: placeName(place, locale),
		short: placeInText({ ...place, name: shortPlaceName(place.name) }, locale, tListing),
	};
}

export async function generateMetadata(props: Props): Promise<Metadata> {
	const resolved = await resolve(props);
	if (resolved.kind === "guide") {
		const { market, department, guide, href } = resolved;
		const { locale, country } = market;
		const t = euphonic(await getTranslations({ locale, namespace: "DutyInfo" }), locale);
		const names = await placeTexts(locale, department);
		return dutyGuideMetadata({
			locale,
			country,
			href,
			titles: [
				t("metaTitle", { place: names.text }),
				t("metaTitle", { place: names.short }),
				t("metaTitleShort", { place: names.short }),
			],
			place: names.text,
			data: guide,
			indexable: guide.count > 0,
		});
	}
	const { context, department, data, href } = resolved;
	const names = await placeTexts(context.locale, department);
	return dutyMetadata({ context, href, place: names.text, shortPlace: names.short, data });
}

export default async function DutyDepartmentPage(props: Props) {
	const resolved = await resolve(props);
	if (resolved.kind === "guide") return <DutyDepartmentGuide {...resolved} />;
	const { context, department, data, href } = resolved;
	const { locale } = context;
	setRequestLocale(locale);
	const t = await getTranslations({ locale, namespace: "Duty" });
	const names = await placeTexts(locale, department);
	return (
		<DutyBoardPage
			locale={locale}
			country={context.country}
			market={context.market}
			href={href}
			trail={[
				{ label: t("trail"), href: "/pharmacie-de-garde" },
				{ label: names.name, href },
			]}
			place={names.text}
			data={data}
			now={context.now}
			areas="place"
			emptyLink={{ href: "/pharmacie-de-garde", label: t("elsewhere") }}
		/>
	);
}

/** The guide page of a department (or a region) no rota covers. */
async function DutyDepartmentGuide({
	market,
	department,
	guide,
	href,
}: Extract<Awaited<ReturnType<typeof resolve>>, { kind: "guide" }>) {
	const { locale, country } = market;
	setRequestLocale(locale);
	const t = euphonic(await getTranslations({ locale, namespace: "DutyInfo" }), locale);
	const tm = await marketTexts(locale);
	const names = await placeTexts(locale, department);
	const areas = guideAreas(country, guide.landing?.nearby ?? []).map((area) => {
		const target: Href =
			area.kind === "department" || area.kind === "region"
				? { pathname: "/pharmacie-de-garde/[dept]", params: { dept: area.slug } }
				: {
						pathname: "/pharmacie-de-garde/[dept]/[commune]",
						params: { dept: area.departmentSlug, commune: area.slug },
					};
		return {
			key: area.id,
			label: placeName(area, locale),
			href: getPathname({ href: target, locale }),
			count: area.practitionerCount,
		};
	});
	const region = department.kind === "region";
	const links: { href: Href; label: string }[] = [
		...(guide.listingSlug && guide.count > 0
			? [
					{
						href: {
							pathname: "/[specialite]/[dept]/[[...rest]]",
							params: { specialite: guide.listingSlug, dept: department.slug },
						} as Href,
						label: t("listingLink", { place: names.text }),
					},
				]
			: []),
		{ href: "/pharmacie-de-garde", label: tm(`${country}.hubTitle`) },
	];
	return (
		<DutyGuidePage
			locale={locale}
			country={country}
			href={href}
			trail={[
				{ label: t("trail"), href: "/pharmacie-de-garde" },
				{ label: names.name, href },
			]}
			title={t("title", { place: names.text })}
			lead={t("lead", { place: names.text })}
			notice={t("noRota", { place: names.text })}
			place={names.text}
			data={guide}
			areas={{
				heading: region ? t("areasHeading") : t("townsHeading"),
				intro: region ? t("areasIntro") : t("townsIntro"),
				items: areas,
			}}
			links={links}
		/>
	);
}
