import { CH_CANTONS } from "@apercura/core/country";
import { buttonClass, EmptyState } from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import { marketOf } from "~/i18n/locales";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { getTaxonomyLabels } from "~/lib/labels";
import { placeName } from "~/lib/places";
import { type CoverageArea, NAMED_AREAS, type RegionalGap } from "~/lib/regional-gap";

/**
 * How a page names the areas of a regional gap, in its language. A Swiss region is a canton,
 * named by its abbreviation (`VD`) as `SwissCoverage` names it; French names come with their
 * preposition there ("de Vaud", "du Jura"), set aside here. Belgium's areas are its provinces
 * (departments: it has no regions), named in the page's language (`placeName`).
 */
export async function coverageAreaName(locale: Locale): Promise<(area: CoverageArea) => string> {
	const tSwiss =
		marketOf(locale) === "CH"
			? await getTranslations({ locale, namespace: "SwissCoverage" })
			: null;
	return (area) =>
		tSwiss && CH_CANTONS[area.code]
			? tSwiss(`cantons.${area.code as "ZH"}`).replace(/^(?:de |du |des |d’|d')/, "")
			: marketOf(locale) === "BE"
				? placeName({ kind: "department", ...area }, locale)
				: area.name;
}

/**
 * The search's answer to a kind of care searched outside the areas that list it (`regionalGap`):
 * the area is said not to be covered yet, never "check the spelling", and the areas that are
 * covered are named (counted past `NAMED_AREAS`), with the kind's hub to reach them. Switzerland
 * names its cantons in the page's language.
 */
export async function RegionalGapNotice({
	locale,
	listingSlug,
	gap,
}: {
	locale: Locale;
	listingSlug: string;
	gap: RegionalGap;
}) {
	const t = await getTranslations({ locale, namespace: "SearchPage" });
	const labels = await getTaxonomyLabels(locale);
	const name = await coverageAreaName(locale);
	const listing = labels.listing(listingSlug) ?? listingSlug;
	const areas = new Intl.ListFormat(locale, { style: "long", type: "conjunction" }).format(
		gap.covered.map(name),
	);
	return (
		<EmptyState
			title={t("regionalGapTitle", { area: name(gap.area) })}
			description={
				gap.covered.length > NAMED_AREAS
					? t("regionalGapBodyMany", { listing, count: gap.covered.length })
					: t("regionalGapBody", { listing, areas })
			}
			action={
				<Link
					href={{ pathname: "/[specialite]", params: { specialite: listingSlug } }}
					className={buttonClass("ink")}
				>
					{t("regionalGapHub", { listing })}
				</Link>
			}
		/>
	);
}
