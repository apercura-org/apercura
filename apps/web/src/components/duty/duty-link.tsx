import { dutyMarketOf, isDutyCovered } from "@apercura/core/duty";
import { getTranslations } from "next-intl/server";
import { marketOf } from "~/i18n/locales";
import { type Href, Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { euphonic } from "~/lib/euphony";
import { placeInText } from "~/lib/places";
import { standaloneLink } from "~/lib/rhythm";
import type { PlaceRef } from "~/server/queries/types";

/**
 * The link to the pharmacies on duty, in a market with a rota only (nothing elsewhere): the
 * market's page, a department's or a commune's, in a department the rotas cover. Static, so a
 * cached page may carry it: the page it opens says who is on duty at the time it is read.
 */
export async function DutyLink({
	locale,
	department = null,
	commune = null,
	className,
}: {
	locale: Locale;
	department?: PlaceRef | null;
	/** A commune of `department`, for its own page. */
	commune?: PlaceRef | null;
	className?: string;
}) {
	const country = marketOf(locale);
	if (!dutyMarketOf(country)) return null;
	// A department no rota of the market covers (a Spanish province without one): no link to an
	// empty page.
	if (department && !isDutyCovered(country, department.code)) return null;
	const t = euphonic(await getTranslations({ locale, namespace: "Duty" }), locale);
	const tListing = euphonic(await getTranslations({ locale, namespace: "Listing" }), locale);
	const area = department ? (commune ?? department) : null;
	const href: Href =
		department && commune
			? {
					pathname: "/pharmacie-de-garde/[dept]/[commune]",
					params: { dept: department.slug, commune: commune.slug },
				}
			: department
				? { pathname: "/pharmacie-de-garde/[dept]", params: { dept: department.slug } }
				: "/pharmacie-de-garde";
	return (
		<p className={className}>
			<Link href={href} className={`link ${standaloneLink} font-semibold`}>
				{area ? t("linkIn", { place: placeInText(area, locale, tListing) }) : t("link")}
			</Link>
		</p>
	);
}
