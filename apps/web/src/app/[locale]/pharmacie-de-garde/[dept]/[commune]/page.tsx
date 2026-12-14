import { dutyPlaceLevel } from "@apercura/core/duty";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DutyBoardPage } from "~/components/duty/duty-board";
import { marketTexts } from "~/components/duty/duty-guide";
import { DutyGuidePage } from "~/components/duty/duty-guide-page";
import { getPathname, type Href, permanentRedirect } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { euphonic } from "~/lib/euphony";
import { isDepartmentSlug, isPlaceSlug, placeInText, placeName } from "~/lib/places";
import { shortPlaceName } from "~/lib/seo";
import { dutyGuideMetadata, getDutyGuideData, guideAreas } from "~/server/duty-guide";
import { dutyContext, dutyMarketContext, dutyMetadata, liveMarket } from "~/server/duty-page";
import { getDutyEntries } from "~/server/queries/duty";
import { resolvePlace } from "~/server/queries/places";
import type { PlaceRef } from "~/server/queries/types";

/**
 * The pharmacies on duty of a commune a rota covers (a Cypriot municipality or community).
 * Rendered for each request (`dutyContext`); a renamed or merged commune moves (308) as its
 * directory page does. A commune no rota names in the days shown is not indexed and links to its
 * department's page: a rota names a few pharmacies a day for a whole district. Elsewhere, in a
 * market with pharmacy pages, the commune's guide (`DutyGuidePage`: who to ask, its pharmacies),
 * cached as the listings, indexed when it has a pharmacy page.
 */
export const instant = false;

/** "-" is not a department slug: it answers 404 without touching the database (see [dept]). */
export async function generateStaticParams() {
	return [{ dept: "-", commune: "-" }];
}

type Props = PageProps<"/[locale]/pharmacie-de-garde/[dept]/[commune]">;

async function resolve({ params }: Props) {
	const { locale: requested, dept, commune } = await params;
	const market = dutyMarketContext(requested);
	if (!isDepartmentSlug(dept, market.country) || !isPlaceSlug(commune)) notFound();
	const resolution = await resolvePlace(market.country, dept, commune);
	if (resolution.kind === "not_found") notFound();
	if (resolution.kind === "moved") {
		const target: Href = resolution.placeSlug
			? {
					pathname: "/pharmacie-de-garde/[dept]/[commune]",
					params: { dept: resolution.departmentSlug, commune: resolution.placeSlug },
				}
			: { pathname: "/pharmacie-de-garde/[dept]", params: { dept: resolution.departmentSlug } };
		permanentRedirect({ href: target, locale: market.locale });
	}
	const place = resolution.place;
	if (!place) notFound();
	const department = resolution.department;
	const level = dutyPlaceLevel(market.country, department.code);
	if (!level) notFound();
	const pageHref = {
		pathname: "/pharmacie-de-garde/[dept]/[commune]",
		params: { dept, commune },
	} as const;
	if (level === "guide") {
		const guide = await getDutyGuideData({
			country: market.country,
			department,
			place,
			isCity: resolution.isCity,
		});
		return { kind: "guide" as const, market, department, place, guide, href: pageHref };
	}
	const context = await dutyContext(liveMarket(market));
	const data = await getDutyEntries(
		context.country,
		{ kind: "commune", place: { id: place.id } },
		context.day,
	);
	return { kind: "live" as const, context, department, place, data, href: pageHref };
}

/** A place's three names: in a sentence, as a name, and shortened for a title. */
async function placeTexts(locale: Locale, place: PlaceRef) {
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
		const { market, place, guide, href } = resolved;
		const { locale, country } = market;
		const t = euphonic(await getTranslations({ locale, namespace: "DutyInfo" }), locale);
		const names = await placeTexts(locale, place);
		return dutyGuideMetadata({
			locale,
			country,
			href,
			titles: [
				t("metaTitle", { place: names.text }),
				t("metaTitle", { place: names.name }),
				t("metaTitle", { place: names.short }),
				t("metaTitleShort", { place: names.short }),
			],
			place: names.text,
			data: guide,
			indexable: guide.count > 0,
		});
	}
	const { context, place, data, href } = resolved;
	const names = await placeTexts(context.locale, place);
	return dutyMetadata({ context, href, place: names.text, shortPlace: names.short, data });
}

export default async function DutyCommunePage(props: Props) {
	const resolved = await resolve(props);
	if (resolved.kind === "guide") return <DutyCommuneGuide {...resolved} />;
	const { context, department, place, data, href } = resolved;
	const { locale } = context;
	setRequestLocale(locale);
	const t = euphonic(await getTranslations({ locale, namespace: "Duty" }), locale);
	const tListing = euphonic(await getTranslations({ locale, namespace: "Listing" }), locale);
	const departmentHref = {
		pathname: "/pharmacie-de-garde/[dept]",
		params: { dept: department.slug },
	} as const;
	return (
		<DutyBoardPage
			locale={locale}
			country={context.country}
			market={context.market}
			href={href}
			trail={[
				{ label: t("trail"), href: "/pharmacie-de-garde" },
				{ label: placeName(department, locale), href: departmentHref },
				{ label: placeName(place, locale), href },
			]}
			place={placeInText(place, locale, tListing)}
			data={data}
			now={context.now}
			areas={null}
			emptyLink={{
				href: departmentHref,
				label: t("areaLink", { place: placeInText(department, locale, tListing) }),
			}}
		/>
	);
}

/** The guide page of a commune no rota covers. */
async function DutyCommuneGuide({
	market,
	department,
	place,
	guide,
	href,
}: Extract<Awaited<ReturnType<typeof resolve>>, { kind: "guide" }>) {
	const { locale, country } = market;
	setRequestLocale(locale);
	const t = euphonic(await getTranslations({ locale, namespace: "DutyInfo" }), locale);
	const tm = await marketTexts(locale);
	const names = await placeTexts(locale, place);
	const departmentNames = await placeTexts(locale, department);
	const departmentHref = {
		pathname: "/pharmacie-de-garde/[dept]",
		params: { dept: department.slug },
	} as const;
	const areas = guideAreas(country, guide.landing?.nearby ?? []).map((area) => ({
		key: area.id,
		label: placeName(area, locale),
		href: getPathname({
			href: {
				pathname: "/pharmacie-de-garde/[dept]/[commune]",
				params: { dept: area.departmentSlug, commune: area.slug },
			},
			locale,
		}),
		count: area.practitionerCount,
	}));
	const links: { href: Href; label: string }[] = [
		...(guide.listingSlug && guide.count > 0
			? [
					{
						href: {
							pathname: "/[specialite]/[dept]/[[...rest]]",
							params: {
								specialite: guide.listingSlug,
								dept: department.slug,
								rest: [place.slug],
							},
						} as Href,
						label: t("listingLink", { place: names.text }),
					},
				]
			: []),
		{ href: departmentHref, label: t("title", { place: departmentNames.text }) },
		{ href: "/pharmacie-de-garde", label: tm(`${country}.hubTitle`) },
	];
	return (
		<DutyGuidePage
			locale={locale}
			country={country}
			href={href}
			trail={[
				{ label: t("trail"), href: "/pharmacie-de-garde" },
				{ label: departmentNames.name, href: departmentHref },
				{ label: names.name, href },
			]}
			title={t("title", { place: names.text })}
			lead={t("lead", { place: names.text })}
			notice={t("noRota", { place: names.text })}
			place={names.text}
			data={guide}
			areas={{ heading: t("nearbyHeading"), intro: t("nearbyIntro"), items: areas }}
			links={links}
		/>
	);
}
