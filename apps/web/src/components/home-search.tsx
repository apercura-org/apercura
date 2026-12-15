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
	defaultPlaceId,
	onlyNewPatients = false,
	compact = false,
	hero = false,
	fixedWho,
}: {
	locale: Locale;
	idPrefix: string;
	/** The query printed back into the fields (the results page). */
	defaultWho?: string;
	defaultWhere?: string;
	/**
	 * The place chosen among the places of that name (`lieu`), sent again with "Où ?": a search
	 * run again from the results keeps it while "Où ?" still names it (#288).
	 */
	defaultPlaceId?: number;
	/** The results keep only those who take new patients (`nouveaux`): a search run again too. */
	onlyNewPatients?: boolean;
	/** The tighter search bar over the results. */
	compact?: boolean;
	/** The joined, raised bar on the hero band (the homes, the specialty hubs). */
	hero?: boolean;
	/**
	 * A specialty hub's search: the specialty's label, sent as `quoi` without a field of its
	 * own, so `searchRedirect` lands on its listing for the place typed. Only "Où ?" is asked,
	 * with no country choice; "near me" sits under the bar.
	 */
	fixedWho?: string;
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

	const who = {
		name: "quoi",
		label: t("who"),
		hint: t("whoHint"),
		defaultValue: defaultWho,
		icon: "search",
	} as const;
	const where = {
		name: "ou",
		label: t("where"),
		hint: t("whereHint"),
		autoComplete: "address-level2",
		defaultValue: defaultWhere,
		icon: "place",
	} as const;
	const nearMe = (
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
	);

	return (
		<search aria-label={t("label")} className={`flex flex-col ${compact ? "gap-2" : "gap-3"}`}>
			<ClientIsland locale={locale} namespaces={SEARCH_FORM_MESSAGES}>
				<DeferredSearchForm
					idPrefix={idPrefix}
					popular={popular}
					compact={compact}
					hero={hero}
					fixedWho={fixedWho}
					defaultPlaceId={defaultPlaceId}
					onlyNewPatients={onlyNewPatients}
				>
					<BookletSearch
						landmark={false}
						compact={compact}
						hero={hero}
						formId={formId}
						idPrefix={idPrefix}
						action={getPathname({ href: "/recherche", locale })}
						label={t("label")}
						submitLabel={t("submit")}
						fields={fixedWho === undefined ? [who, where] : [where]}
						fixed={[
							...(fixedWho === undefined ? [] : [{ name: "quoi", value: fixedWho }]),
							...(defaultPlaceId ? [{ name: "lieu", value: String(defaultPlaceId) }] : []),
							...(onlyNewPatients ? [{ name: "nouveaux", value: "1" }] : []),
						]}
						select={
							fixedWho === undefined
								? {
										name: "pays",
										label: t("market"),
										defaultValue: marketSegment(marketOf(locale)),
										afterSlotId: nearMeSlotId(idPrefix),
										options: MARKET_COUNTRIES.map((country) => ({
											value: marketSegment(country),
											label: t(`markets.${country}`),
										})),
									}
								: undefined
						}
					/>
				</DeferredSearchForm>
			</ClientIsland>
			{fixedWho !== undefined && hero ? (
				// No country choice to sit beside: under the bar, in the band's white type.
				<div className="-ms-3 [--color-text-primary:var(--color-on-dark)]">{nearMe}</div>
			) : (
				nearMe
			)}
		</search>
	);
}
