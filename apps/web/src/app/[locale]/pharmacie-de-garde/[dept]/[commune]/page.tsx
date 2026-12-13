import { isDutyCovered } from "@apercura/core/duty";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DutyBoardPage } from "~/components/duty/duty-board";
import { type Href, permanentRedirect } from "~/i18n/navigation";
import { euphonic } from "~/lib/euphony";
import { isDepartmentSlug, isPlaceSlug, placeInText, placeName } from "~/lib/places";
import { shortPlaceName } from "~/lib/seo";
import { dutyContext, dutyMarketContext, dutyMetadata } from "~/server/duty-page";
import { getDutyEntries } from "~/server/queries/duty";
import { resolvePlace } from "~/server/queries/places";

/**
 * The pharmacies on duty of a commune (a Cypriot municipality or community). Rendered for each
 * request (`dutyContext`); a renamed or merged commune moves (308) as its directory page does.
 * A commune no rota names in the days shown is not indexed and links to its department's page:
 * a rota names a few pharmacies a day for a whole district.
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
	// A province no rota covers (Spain's are a few cities and provinces): no page.
	if (!isDutyCovered(market.country, resolution.department.code)) notFound();
	const context = await dutyContext(market);
	const data = await getDutyEntries(
		context.country,
		{ kind: "commune", place: { id: place.id } },
		context.day,
	);
	return {
		context,
		department: resolution.department,
		place,
		data,
		href: {
			pathname: "/pharmacie-de-garde/[dept]/[commune]",
			params: { dept, commune },
		} as const,
	};
}

export async function generateMetadata(props: Props): Promise<Metadata> {
	const { context, place, data, href } = await resolve(props);
	const tListing = euphonic(
		await getTranslations({ locale: context.locale, namespace: "Listing" }),
		context.locale,
	);
	return dutyMetadata({
		context,
		href,
		place: placeInText(place, context.locale, tListing),
		shortPlace: placeInText(
			{ ...place, name: shortPlaceName(place.name) },
			context.locale,
			tListing,
		),
		data,
	});
}

export default async function DutyCommunePage(props: Props) {
	const { context, department, place, data, href } = await resolve(props);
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
