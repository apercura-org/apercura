import { isDutyCovered } from "@apercura/core/duty";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DutyBoardPage } from "~/components/duty/duty-board";
import { permanentRedirect } from "~/i18n/navigation";
import { euphonic } from "~/lib/euphony";
import { isDepartmentSlug, placeInText, placeName } from "~/lib/places";
import { shortPlaceName } from "~/lib/seo";
import { dutyContext, dutyMarketContext, dutyMetadata } from "~/server/duty-page";
import { getDutyEntries } from "~/server/queries/duty";
import { resolvePlace } from "~/server/queries/places";

/**
 * The pharmacies on duty of a department (a Cypriot district), and its communes with a duty.
 * Rendered for each request (`dutyContext`); a department under an old slug moves (308).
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
	// A province no rota covers (Spain's are a few cities and provinces): no page.
	if (!isDutyCovered(market.country, department.code)) notFound();
	const context = await dutyContext(market);
	const data = await getDutyEntries(
		context.country,
		{ kind: "department", place: { id: department.id, code: department.code } },
		context.day,
	);
	return {
		context,
		department,
		data,
		href: { pathname: "/pharmacie-de-garde/[dept]", params: { dept } } as const,
	};
}

export async function generateMetadata(props: Props): Promise<Metadata> {
	const { context, department, data, href } = await resolve(props);
	const tListing = euphonic(
		await getTranslations({ locale: context.locale, namespace: "Listing" }),
		context.locale,
	);
	return dutyMetadata({
		context,
		href,
		place: placeInText(department, context.locale, tListing),
		shortPlace: placeInText(
			{ ...department, name: shortPlaceName(department.name) },
			context.locale,
			tListing,
		),
		data,
	});
}

export default async function DutyDepartmentPage(props: Props) {
	const { context, department, data, href } = await resolve(props);
	const { locale } = context;
	setRequestLocale(locale);
	const t = await getTranslations({ locale, namespace: "Duty" });
	const tListing = euphonic(await getTranslations({ locale, namespace: "Listing" }), locale);
	return (
		<DutyBoardPage
			locale={locale}
			country={context.country}
			market={context.market}
			href={href}
			trail={[
				{ label: t("trail"), href: "/pharmacie-de-garde" },
				{ label: placeName(department, locale), href },
			]}
			place={placeInText(department, locale, tListing)}
			data={data}
			now={context.now}
			areas="place"
			emptyLink={{ href: "/pharmacie-de-garde", label: t("elsewhere") }}
		/>
	);
}
