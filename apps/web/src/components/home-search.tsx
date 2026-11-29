import { BookletSearch, buttonClass } from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import { MARKET_COUNTRIES, marketOf, marketSegment } from "~/i18n/locales";
import { getPathname } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { getTaxonomyLabels } from "~/lib/labels";
import { nearMeSlotId, searchFormId } from "~/lib/search-form-id";
import { getMarketOverview } from "~/server/queries/hubs";
import { ClientIsland, SEARCH_FORM_MESSAGES } from "./client-island";
import { DeferredSearchForm } from "./deferred-search-form";
import { NearMeButton } from "./near-me-button";

/** How many of the market's listings an empty "Qui ?" suggests. */
const POPULAR_LISTINGS = 6;

/**
 * The search of the home page and of the results page: the `<search>` landmark, the form and
 * "near me". The form is printed as the plain GET form and becomes `SearchForm` (suggestions)
 * on first interaction, see `DeferredSearchForm`; "near me" hydrates with the page and drives
 * either. An empty "Qui ?" suggests the market's most common listings, read from the overview
 * the home already caches (`getMarketOverview`) and printed into the page: no request of its own.
 */
export async function HomeSearch({
	locale,
	idPrefix,
	defaultWho,
	defaultWhere,
	compact = false,
}: {
	locale: Locale;
	idPrefix: string;
	/** The query printed back into the fields (the results page). */
	defaultWho?: string;
	defaultWhere?: string;
	/** The tighter search bar over the results. */
	compact?: boolean;
}) {
	const t = await getTranslations({ locale, namespace: "Search" });
	const tForm = await getTranslations({ locale, namespace: "SearchForm" });
	const formId = searchFormId(idPrefix);
	const [overview, labels] = await Promise.all([
		getMarketOverview(marketOf(locale)),
		getTaxonomyLabels(locale),
	]);
	const popular = overview.listings.slice(0, POPULAR_LISTINGS).flatMap((listing) => {
		const label = labels.listing(listing.listingSlug);
		return label ? [{ slug: listing.listingSlug, label }] : [];
	});

	return (
		<search aria-label={t("label")} className={`flex flex-col ${compact ? "gap-2" : "gap-3"}`}>
			<ClientIsland locale={locale} namespaces={SEARCH_FORM_MESSAGES}>
				<DeferredSearchForm idPrefix={idPrefix} popular={popular} compact={compact}>
					<BookletSearch
						landmark={false}
						compact={compact}
						formId={formId}
						idPrefix={idPrefix}
						action={getPathname({ href: "/recherche", locale })}
						label={t("label")}
						submitLabel={t("submit")}
						fields={[
							{ name: "quoi", label: t("who"), hint: t("whoHint"), defaultValue: defaultWho },
							{
								name: "ou",
								label: t("where"),
								hint: t("whereHint"),
								autoComplete: "address-level2",
								defaultValue: defaultWhere,
							},
						]}
						select={{
							name: "pays",
							label: t("market"),
							defaultValue: marketSegment(marketOf(locale)),
							afterSlotId: nearMeSlotId(idPrefix),
							options: MARKET_COUNTRIES.map((country) => ({
								value: marketSegment(country),
								label: t(`markets.${country}`),
							})),
						}}
					/>
				</DeferredSearchForm>
			</ClientIsland>
			<NearMeButton
				formId={formId}
				slotId={nearMeSlotId(idPrefix)}
				className={`${buttonClass("quiet")} text-meta`}
				compact={compact}
				labels={{
					nearMe: tForm("nearMe"),
					locating: tForm("locating"),
					geoDenied: tForm("geoDenied"),
					geoUnavailable: tForm("geoUnavailable"),
				}}
			/>
		</search>
	);
}
