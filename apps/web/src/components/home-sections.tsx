import { countryAdapter } from "@apercura/core/country";
import {
	AT_DENTIST,
	AT_DOCTOR,
	BE_DEFAULT_PROFESSIONS,
	CH_DEFAULT_PROFESSIONS,
	CY_DEFAULT_PROFESSIONS,
	CZ_DEFAULT_PROFESSIONS,
	DE_DEFAULT_PROFESSIONS,
	DK_DEFAULT_PROFESSIONS,
	EE_DEFAULT_PROFESSIONS,
	ES_DEFAULT_PROFESSIONS,
	FI_DEFAULT_PROFESSIONS,
	GB_DEFAULT_PROFESSIONS,
	HR_DEFAULT_PROFESSIONS,
	IE_DEFAULT_PROFESSIONS,
	IS_DEFAULT_PROFESSIONS,
	IT_DEFAULT_PROFESSIONS,
	LT_DEFAULT_PROFESSIONS,
	LV_DEFAULT_PROFESSIONS,
	MT_DEFAULT_PROFESSIONS,
	NL_DEFAULT_PROFESSIONS,
	NO_DEFAULT_PROFESSIONS,
	PL_DEFAULT_PROFESSIONS,
	SE_DEFAULT_PROFESSIONS,
	SI_DEFAULT_PROFESSIONS,
	SK_DEFAULT_PROFESSIONS,
} from "@apercura/core/taxonomy";
import { Fact, FactList, ProvenanceNote } from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import { DutyLink } from "~/components/duty/duty-link";
import { PlaceColumns, SpecialtyTiles } from "~/components/home-tiles";
import { FIGURES_GRID } from "~/components/listing";
import { TextLink } from "~/components/text-link";
import { type MarketCountry, marketOf } from "~/i18n/locales";
import { getPathname } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { mixedCount } from "~/lib/croatian-wording";
import { euphonic } from "~/lib/euphony";
import { type FigureRow, homePlaces, listingRows } from "~/lib/home";
import { getTaxonomyLabels } from "~/lib/labels";
import { rhythm, sectionTitle, standaloneLink } from "~/lib/rhythm";
import { sourceDatesLine } from "~/lib/source-dates";
import { getHomeSources } from "~/server/queries/home";
import { getDirectoryIndex, getMarketOverview } from "~/server/queries/hubs";
import { getImportStatus, getRegistryFigures } from "~/server/queries/registry";
import { getSwissCoverageTexts, getSwissRegistries } from "~/server/queries/swiss-coverage";

/*
 * The sections of the home that read the directory, the same for every market: its listings
 * and places, then its sources and figures. Each leaves itself out while it has nothing to show
 * (before the first import), so no heading stands over an empty block.
 */

/** How many specialty tiles the home shows at first; the rest are one disclosure away. */
const HOME_SHORT_LIST = 8;

/** How many places the home's compact list shows at first (four columns of four). */
const HOME_PLACES_SHOWN = 16;

/**
 * The directory: the market's largest listings by kind (France's specialties, the UK's types of
 * practice, Germany's kinds of facility), then its places, each a hub (France's départements and
 * Germany's Kreise with the most pages, Austria's Bundesländer, the UK's regions and nations,
 * Czechia's districts, Spain's provinces, Italy's regions, Switzerland's cantons), then the
 * directory page that lists every place. Plain links with their counts, the busiest few shown
 * and the others behind a disclosure. The places are a block of the same section under a
 * heading of their own, so the home keeps its five sections. Left out, heading and all, while
 * the market has no listing.
 */
export async function HomeDirectory({ locale }: { locale: Locale }) {
	const t = await getTranslations({ locale, namespace: "HomePage" });
	const tDirectory = euphonic(await getTranslations({ locale, namespace: "Directory" }), locale);
	const tListing = euphonic(await getTranslations({ locale, namespace: "Listing" }), locale);
	const labels = await getTaxonomyLabels(locale);
	const country = marketOf(locale);
	const [overview, index] = await Promise.all([
		getMarketOverview(country),
		getDirectoryIndex(country),
	]);
	const listings = overview.listings.map((listing) => ({
		key: listing.listingSlug,
		label: labels.listing(listing.listingSlug) ?? listing.listingSlug,
		href: getPathname({
			href: { pathname: "/[specialite]", params: { specialite: listing.listingSlug } },
			locale,
		}),
		count: listing.practitionerCount,
	}));
	if (listings.length === 0) return null;
	// The busiest first, as the listings: the short list shows them.
	const places = homePlaces(country, index.regions, locale)
		.map((place) => ({
			key: place.key,
			label: place.label,
			href: getPathname({
				href: { pathname: "/annuaire/[dept]", params: { dept: place.slug } },
				locale,
			}),
			count: place.count,
		}))
		.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
	// A listing's tile counts in its own words, a place's (Croatia: doctors and institutions) in pages.
	const count = mixedCount(tListing, country);
	const more = t("market.moreListings");
	return (
		<section aria-labelledby="listings-heading" className="flex flex-col gap-10 md:gap-12">
			<div className={rhythm.section}>
				<h2 id="listings-heading" className={sectionTitle}>
					{t("market.listingsHeading")}
				</h2>
				<SpecialtyTiles items={listings} count={count} more={more} shown={HOME_SHORT_LIST} />
			</div>
			<div className={rhythm.section}>
				{places.length > 0 ? (
					<>
						<h3 id="places-heading" className="type-subtitle text-ink">
							{t("market.placesHeading")}
						</h3>
						<PlaceColumns items={places} count={count} more={more} shown={HOME_PLACES_SHOWN} />
					</>
				) : null}
				<p>
					<TextLink href={getPathname({ href: "/annuaire", locale })} className={standaloneLink}>
						{tDirectory("title")}
					</TextLink>
				</p>
				{/* Every market: its pharmacies on duty, or who to ask at night and on Sundays. */}
				<DutyLink locale={locale} />
			</div>
		</section>
	);
}

/** The profession codes a market counts, a row per listing (Austria: doctors and dentists). */
const COUNTED: Readonly<Record<Exclude<MarketCountry, "FR" | "AT">, readonly string[]>> = {
	GB: GB_DEFAULT_PROFESSIONS,
	CZ: CZ_DEFAULT_PROFESSIONS,
	ES: ES_DEFAULT_PROFESSIONS,
	IT: IT_DEFAULT_PROFESSIONS,
	DE: DE_DEFAULT_PROFESSIONS,
	CH: CH_DEFAULT_PROFESSIONS,
	EE: EE_DEFAULT_PROFESSIONS,
	PL: PL_DEFAULT_PROFESSIONS,
	NO: NO_DEFAULT_PROFESSIONS,
	IE: IE_DEFAULT_PROFESSIONS,
	FI: FI_DEFAULT_PROFESSIONS,
	LT: LT_DEFAULT_PROFESSIONS,
	SI: SI_DEFAULT_PROFESSIONS,
	CY: CY_DEFAULT_PROFESSIONS,
	LV: LV_DEFAULT_PROFESSIONS,
	SE: SE_DEFAULT_PROFESSIONS,
	MT: MT_DEFAULT_PROFESSIONS,
	HR: HR_DEFAULT_PROFESSIONS,
	NL: NL_DEFAULT_PROFESSIONS,
	BE: BE_DEFAULT_PROFESSIONS,
	DK: DK_DEFAULT_PROFESSIONS,
	SK: SK_DEFAULT_PROFESSIONS,
	IS: IS_DEFAULT_PROFESSIONS,
};

type Figures = {
	rows: { key: string; label: string; count: number }[];
	sources: string;
	/** Date (YYYY-MM-DD) of the last import, else of the latest page change. */
	updatedAt: string | null;
	/** How old the sources' own content is, where their publishers date it (`sourceDatesLine`). */
	sourceDates: string | null;
};

/**
 * A market's figures, live from the directory: pages by kind and the sources they come from.
 * France counts its register's professions and those with a public address (`getRegistryFigures`);
 * every other market its pages by listing. Null while nothing is counted.
 */
async function getFigures(locale: Locale): Promise<Figures | null> {
	const t = await getTranslations({ locale, namespace: "HomePage" });
	const country = marketOf(locale);
	if (country === "FR") {
		const [figures, overview] = await Promise.all([
			getRegistryFigures(),
			getMarketOverview(country),
		]);
		if (!figures) return null;
		// The total is the hero's count of pages, read from the same cached overview so the two
		// never differ, whichever cache an edit expired first; the pages with an address are a
		// share of it, and their label says so (#290).
		const total = overview.available
			? overview.professions.reduce((sum, row) => sum + row.practitionerCount, 0)
			: figures.total;
		return {
			rows: [
				...figures.professions.map((profession) => ({
					key: profession.key,
					label: t(`registry.${profession.key}`),
					count: profession.count,
				})),
				{ key: "total", label: t("registry.total"), count: total },
				{ key: "withAddress", label: t("registry.withAddress"), count: figures.withAddress },
			],
			sources: t("registry.sourceName"),
			updatedAt: figures.importedAt,
			sourceDates: null,
		};
	}
	const labels = await getTaxonomyLabels(locale);
	const [overview, status, sources] = await Promise.all([
		getMarketOverview(country),
		getImportStatus(country.toLowerCase() as Lowercase<typeof country>),
		getHomeSources(country),
	]);
	const adapter = countryAdapter(country);
	const kinds: FigureRow[] =
		country === "AT"
			? [
					{ key: AT_DOCTOR, label: t("registry.doctors"), codes: [AT_DOCTOR] },
					{ key: AT_DENTIST, label: t("registry.dentists"), codes: [AT_DENTIST] },
				]
			: listingRows(
					COUNTED[country],
					(code) => adapter.taxonomy.listingSlugFor(code, null),
					(slug) => labels.listing(slug),
				);
	const rows = kinds.map((kind) => ({
		key: kind.key,
		label: kind.label,
		count: overview.professions
			.filter((row) => kind.codes.includes(row.professionCode))
			.reduce((sum, row) => sum + row.practitionerCount, 0),
	}));
	if (rows.every((row) => row.count === 0)) return null;
	const tInstitutional = await getTranslations({ locale, namespace: "Institutional" });
	return {
		rows,
		sources: sources ?? "",
		updatedAt: status?.importedAt ?? overview.updatedAt,
		sourceDates: sourceDatesLine(
			tInstitutional,
			locale,
			country === "CH" ? await getSwissRegistries() : adapter.registries,
		),
	};
}

/**
 * Sources and figures: where the pages come from and how many there are by kind, dated with
 * the last import. Switzerland first says which cantons its lists cover, live from the directory.
 */
export async function HomeSources({ locale }: { locale: Locale }) {
	const figures = await getFigures(locale);
	if (!figures) return null;
	const t = await getTranslations({ locale, namespace: "HomePage" });
	const swiss = marketOf(locale) === "CH" ? await getSwissCoverageTexts(locale) : null;
	const tInstitutional = await getTranslations({ locale, namespace: "Institutional" });
	return (
		<section aria-labelledby="registry-heading" className={rhythm.section}>
			<div className={rhythm.group}>
				<h2 id="registry-heading" className={sectionTitle}>
					{t("registry.heading")}
				</h2>
				<p className="max-w-[65ch] text-body text-ink">
					{swiss ? [...swiss.summary, t("registry.intro")].join(" ") : t("registry.intro")}
				</p>
			</div>
			{/* Every figure is counted, never empty: the missing line is never printed. */}
			<FactList missing={(labels) => labels} className={FIGURES_GRID}>
				{figures.rows.map((row) => (
					<Fact
						key={row.key}
						label={row.label}
						value={
							<span className="tabular type-headline">
								{t("registry.count", { count: row.count })}
							</span>
						}
					/>
				))}
			</FactList>
			{figures.updatedAt && figures.sources ? (
				<ProvenanceNote
					locale={locale}
					sourceLabel={t("registry.sourceLabel")}
					source={figures.sources}
					updatedLabel={t("registry.updatedLabel")}
					updatedAt={figures.updatedAt}
					sourceDatesLabel={tInstitutional("sourceDates.label")}
					sourceDates={figures.sourceDates}
				/>
			) : null}
		</section>
	);
}
