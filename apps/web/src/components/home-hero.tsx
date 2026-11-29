import NextLink from "next/link";
import { getTranslations } from "next-intl/server";
import { marketOf } from "~/i18n/locales";
import { getPathname } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { getTaxonomyLabels } from "~/lib/labels";
import { getMarketOverview } from "~/server/queries/hubs";
import { getSwissCoverageTexts } from "~/server/queries/swiss-coverage";
import { HeroBand } from "./hero-band";
import { HomeSearch } from "./home-search";

/** How many of the market's listings the hero offers as quick links. */
const QUICK_LISTINGS = 6;

/** A quick link of the hero: a pill on the band, a 44 px target, its text white. */
const pill =
	"inline-flex min-h-11 items-center rounded-full border border-hero-pill-edge px-4 text-meta font-medium text-on-hero no-underline transition-colors hover:border-on-hero hover:bg-on-hero/12";

/**
 * The hero of a market's home: its title, a lead that counts the market's pages (the overview
 * the home already caches, `getMarketOverview`) before saying what they are, the search as the
 * hero's joined bar, then the market's most common listings as quick links to their hubs. Before
 * the first import, the lead is the market's line alone and there are no quick links.
 */
export async function HomeHero({
	locale,
	idPrefix = "home-search",
	titleAs,
}: {
	locale: Locale;
	/** Prefix of the search's ids, when the hero is shown on another page (the `/_ui` gallery). */
	idPrefix?: string;
	titleAs?: "h1" | "p";
}) {
	const t = await getTranslations({ locale, namespace: "HomePage" });
	const country = marketOf(locale);
	const [overview, labels] = await Promise.all([
		getMarketOverview(country),
		getTaxonomyLabels(locale),
	]);
	// Switzerland names the cantons whose lists it publishes, live from the directory.
	const hook = country === "CH" ? (await getSwissCoverageTexts(locale)).hook : t("hook");
	const total = overview.professions.reduce((sum, row) => sum + row.practitionerCount, 0);
	const quick = overview.listings.slice(0, QUICK_LISTINGS).flatMap((listing) => {
		const label = labels.listing(listing.listingSlug);
		if (!label) return [];
		return [
			{
				slug: listing.listingSlug,
				label,
				href: getPathname({
					href: { pathname: "/[specialite]", params: { specialite: listing.listingSlug } },
					locale,
				}),
			},
		];
	});

	return (
		<HeroBand
			title={t("title")}
			titleAs={titleAs}
			lead={
				total > 0 ? (
					<>
						<span className="font-semibold text-on-hero">{t("figure", { count: total })}</span>{" "}
						{hook}
					</>
				) : (
					hook
				)
			}
		>
			<div className="flex max-w-5xl flex-col gap-6">
				<HomeSearch locale={locale} idPrefix={idPrefix} hero />
				{quick.length > 0 ? (
					<ul aria-label={t("quickAccess")} className="flex flex-wrap gap-2">
						{quick.map((item) => (
							<li key={item.slug}>
								<NextLink href={item.href} className={pill}>
									{item.label}
								</NextLink>
							</li>
						))}
					</ul>
				) : null}
			</div>
		</HeroBand>
	);
}
