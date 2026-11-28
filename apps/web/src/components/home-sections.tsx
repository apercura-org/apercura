import { countryAdapter } from "@apercura/core/country";
import {
	AT_DENTIST,
	AT_DOCTOR,
	CH_DEFAULT_PROFESSIONS,
	CY_DEFAULT_PROFESSIONS,
	CZ_DEFAULT_PROFESSIONS,
	DE_DEFAULT_PROFESSIONS,
	EE_DEFAULT_PROFESSIONS,
	ES_DEFAULT_PROFESSIONS,
	FI_DEFAULT_PROFESSIONS,
	GB_DENTAL_PRACTICE,
	GB_GP_PRACTICE,
	GB_PHARMACY,
	IE_DEFAULT_PROFESSIONS,
	IT_DEFAULT_PROFESSIONS,
	LT_DEFAULT_PROFESSIONS,
	LV_DEFAULT_PROFESSIONS,
	MT_DEFAULT_PROFESSIONS,
	NO_DEFAULT_PROFESSIONS,
	PL_DEFAULT_PROFESSIONS,
	SE_DEFAULT_PROFESSIONS,
	SI_DEFAULT_PROFESSIONS,
} from "@apercura/core/taxonomy";
import {
	ChevronDownIcon,
	Link,
	MetadataList,
	MetadataListItem,
	ProvenanceNote,
} from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import { type MarketCountry, marketOf } from "~/i18n/locales";
import { getPathname } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { type FigureRow, listingRows } from "~/lib/home";
import { getTaxonomyLabels } from "~/lib/labels";
import { rhythm, sectionTitle, standaloneLink } from "~/lib/rhythm";
import { getHomeSources } from "~/server/queries/home";
import { getMarketOverview } from "~/server/queries/hubs";
import { getImportStatus, getRegistryFigures } from "~/server/queries/registry";
import { getSwissCoverageTexts } from "~/server/queries/swiss-coverage";

/*
 * The sections of the home that read the directory, the same for every market: its listings,
 * then its sources and figures. Each leaves itself out while it has nothing to show
 * (before the first import), so no heading stands over an empty block.
 */

/** How many listings the home shows at first; the rest are one disclosure away. */
const HOME_SHORT_LIST = 8;

/**
 * The directory: the market's largest listings by kind (France's specialties, the UK's types of
 * practice, Germany's kinds of facility) as plain links, the first few shown and the others
 * behind a disclosure, then the directory page that lists every place. Left out, heading and
 * all, while the market has no listing.
 */
export async function HomeDirectory({ locale }: { locale: Locale }) {
	const t = await getTranslations({ locale, namespace: "HomePage" });
	const tDirectory = await getTranslations({ locale, namespace: "Directory" });
	const labels = await getTaxonomyLabels(locale);
	const overview = await getMarketOverview(marketOf(locale));
	const listings = overview.listings.map((listing) => ({
		key: listing.listingSlug,
		label: labels.listing(listing.listingSlug) ?? listing.listingSlug,
		href: getPathname({
			href: { pathname: "/[specialite]", params: { specialite: listing.listingSlug } },
			locale,
		}),
	}));
	if (listings.length === 0) return null;
	const more = listings.slice(HOME_SHORT_LIST);
	return (
		<section aria-labelledby="listings-heading" className={rhythm.section}>
			<h2 id="listings-heading" className={sectionTitle}>
				{t("market.listingsHeading")}
			</h2>
			<div className={rhythm.group}>
				<LinkColumns items={listings.slice(0, HOME_SHORT_LIST)} />
				{more.length > 0 ? (
					<details className="group">
						<summary
							className={`${standaloneLink} focus-ring cursor-pointer list-none gap-2 rounded-field text-ink [&::-webkit-details-marker]:hidden`}
						>
							<ChevronDownIcon className="size-5 group-open:rotate-180" />
							{t("market.moreListings")}
						</summary>
						<LinkColumns items={more} />
					</details>
				) : null}
				<p>
					<Link href={getPathname({ href: "/annuaire", locale })} className={standaloneLink}>
						{tDirectory("title")}
					</Link>
				</p>
			</div>
		</section>
	);
}

/** Plain links in as many columns as fit. */
function LinkColumns({
	items,
}: {
	items: readonly { key: string; label: string; href: string }[];
}) {
	return (
		<ul className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-4">
			{items.map((item) => (
				<li key={item.key}>
					<Link href={item.href} className={standaloneLink}>
						{item.label}
					</Link>
				</li>
			))}
		</ul>
	);
}

/** The profession codes a market counts, a row per listing (Austria: doctors and dentists). */
const COUNTED: Readonly<Record<Exclude<MarketCountry, "FR" | "AT">, readonly string[]>> = {
	GB: [GB_GP_PRACTICE, GB_DENTAL_PRACTICE, GB_PHARMACY],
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
};

type Figures = {
	rows: { key: string; label: string; count: number }[];
	sources: string;
	/** Date (YYYY-MM-DD) of the last import, else of the latest page change. */
	updatedAt: string | null;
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
		const figures = await getRegistryFigures();
		if (!figures) return null;
		return {
			rows: [
				...figures.professions.map((profession) => ({
					key: profession.key,
					label: t(`registry.${profession.key}`),
					count: profession.count,
				})),
				{ key: "withAddress", label: t("registry.withAddress"), count: figures.withAddress },
			],
			sources: t("registry.sourceName"),
			updatedAt: figures.importedAt,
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
	return { rows, sources: sources ?? "", updatedAt: status?.importedAt ?? overview.updatedAt };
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
			<MetadataList orientation="horizontal">
				{figures.rows.map((row) => (
					<MetadataListItem key={row.key} label={row.label}>
						<span className="tabular text-lead font-semibold">
							{t("registry.count", { count: row.count })}
						</span>
					</MetadataListItem>
				))}
			</MetadataList>
			{figures.updatedAt && figures.sources ? (
				<ProvenanceNote
					locale={locale}
					sourceLabel={t("registry.sourceLabel")}
					source={figures.sources}
					updatedLabel={t("registry.updatedLabel")}
					updatedAt={figures.updatedAt}
				/>
			) : null}
		</section>
	);
}
