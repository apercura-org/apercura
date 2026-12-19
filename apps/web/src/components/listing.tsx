import { pager } from "@apercura/core";
import { countryAdapter } from "@apercura/core/country";
import {
	isFrEstablishmentListingSlug,
	isHrFacilityListingSlug,
	listingHasAgreementFacts,
	listingHasBillingSectors,
} from "@apercura/core/taxonomy";
import { Fact, FactList, ProvenanceNote } from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import { type CountLink, LinkColumns, ShortList } from "~/components/link-columns";
import { NewPatientsNote } from "~/components/new-patients";
import { PageSection } from "~/components/page-frame";
import { AwayNote, ResultAction, ResultItem, ResultList } from "~/components/results";
import { marketOf } from "~/i18n/locales";
import { getPathname, type Href, Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import {
	croatianListsOfListing,
	croatianSourceDates,
	forListing,
	mixedCount,
} from "~/lib/croatian-wording";
import { euphonic } from "~/lib/euphony";
import { genderOf, getTaxonomyLabels } from "~/lib/labels";
import { sourcesCheckedAt } from "~/lib/legal/checked";
import { pageRegistryIds, showsBillingFacts } from "~/lib/market";
import { listsPractices } from "~/lib/markets";
import { isEstablishmentRow, pageHrefOf } from "~/lib/page-href";
import { cardTownLine } from "~/lib/practitioner-view";
import { rhythm } from "~/lib/rhythm";
import { datedSources, sourceDatesLine } from "~/lib/source-dates";
import { getListingCoverage } from "~/server/queries/hubs";
import type { ListedPractitioner } from "~/server/queries/landing";
import { getImportStatus } from "~/server/queries/registry";
import { getResultSchedules } from "~/server/queries/schedule";
import { getSwissRegistries } from "~/server/queries/swiss-coverage";
import type { LandingPayload } from "~/server/queries/types";

/*
 * Building blocks of the listing pages (specialty x place) and the place hubs: the narrowing by
 * place, the practitioners as a list of results, the facts, the pager and the links to places,
 * on the page frame (`page-frame.tsx`), spaced by whitespace, never ruled.
 */

/** How many places the narrowing shows before its disclosure. */
const PLACES_SHOWN = 6;

/**
 * The home's figures, and a hub's: large numbers, each with a hairline at its start. Two columns
 * on a phone, then as many 10.5rem columns as fit, sharing the row: three at 768 px, five from
 * 1024 px. A market with a few figures holds them in one row; one with many (France's ten)
 * wraps to more rows rather than squeezing each figure under its label's width (#318). The
 * number sits at the foot of its column, so a label on two lines never lifts it out of line
 * with its neighbours.
 */
export const FIGURES_GRID =
	"grid grid-cols-2 gap-x-6 gap-y-8 md:grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))] [&>div]:justify-between [&>div]:border-s [&>div]:border-rule-soft [&>div]:ps-4";

/**
 * The computed facts of a listing: agreement sectors (or, for professions
 * without sectors, contracted or not) and Carte Vitale from the Assurance
 * Maladie directory, online booking, and where the figures come from.
 */
export async function ListingFacts({
	locale,
	listingSlug,
	payload,
	updatedAt,
	figures = false,
}: {
	locale: Locale;
	listingSlug: string;
	payload: LandingPayload;
	updatedAt: string;
	/**
	 * The counts as large numbers in a row, as the home prints its figures (a specialty hub);
	 * else each count with its unit, as a listing's facts.
	 */
	figures?: boolean;
}) {
	const listingMessages = forListing(
		await getTranslations({ locale, namespace: "Listing" }),
		listingSlug,
	);
	const t = euphonic(listingMessages, locale);
	const tP = await getTranslations({ locale, namespace: "Practitioner" });
	const labels = await getTaxonomyLabels(locale);
	const bySector = listingHasBillingSectors(listingSlug);
	const sectors = ["1", "2", "3", "0"]
		.map((code) => ({ code, count: payload.billingSectors[code] ?? 0 }))
		.filter((sector) => sector.count > 0);
	const unknownSector = payload.billingSectors.unknown ?? 0;
	const tHome = await getTranslations({ locale, namespace: "HomePage" });
	const count = (value: number) =>
		figures ? (
			<span className="tabular type-headline">{tHome("registry.count", { count: value })}</span>
		) : (
			<span className="tabular">{t("count", { count: value })}</span>
		);
	const grid = figures ? FIGURES_GRID : undefined;
	// The listing's sources that their publishers date behind the import (Germany's directory of
	// hospitals, the FOPH's 2023 figures), read from its published facilities: a pharmacy listing
	// never gives the hospitals' date (#287). Queried only where the market has such a source.
	const tInstitutional = await getTranslations({ locale, namespace: "Institutional" });
	const country = marketOf(locale);
	const registries =
		country === "CH" ? await getSwissRegistries() : countryAdapter(country).registries;
	// Croatia: the date of the HZZO list the listing comes from (each list its own, kept by the
	// import), beside the day of the import.
	const sourceDates =
		country === "HR"
			? croatianSourceDates(
					tInstitutional,
					locale,
					croatianListsOfListing(listingSlug),
					(await getImportStatus("hr"))?.files ?? {},
				)
			: datedSources(registries).length > 0
				? sourceDatesLine(
						tInstitutional,
						locale,
						registries,
						pageRegistryIds((await getListingCoverage(country, listingSlug)).registries),
					)
				: null;
	const provenance = (
		<ProvenanceNote
			locale={locale}
			sourceLabel={tP("source.label")}
			source={t("facts.sources")}
			updatedLabel={tP("source.updated")}
			updatedAt={updatedAt}
			checkedLabel={tP("source.checked")}
			checkedAt={await sourcesCheckedAt(country)}
			sourceDatesLabel={tInstitutional("sourceDates.label")}
			sourceDates={sourceDates}
		/>
	);
	const missing = (fields: string) => tP("notProvidedList", { fields });
	// France's professions no Ameli code matches (osteopaths, psychologists, dietitians…): no
	// agreement or Carte Vitale facts, the register their only source.
	if (showsBillingFacts(locale) && !listingHasAgreementFacts(listingSlug)) {
		return (
			<PageSection id="facts-heading" title={t("facts.heading")}>
				<FactList missing={missing} className={grid}>
					<Fact label={t("columns.practitioner")} value={count(payload.practitionerCount)} />
					<Fact
						label={tP("fields.booking")}
						value={
							payload.onlineBookingCount > 0
								? count(payload.onlineBookingCount)
								: t("facts.bookingNotOpen")
						}
					/>
				</FactList>
				<ProvenanceNote
					locale={locale}
					sourceLabel={tP("source.label")}
					source={tP("source.name")}
					updatedLabel={tP("source.updated")}
					updatedAt={updatedAt}
					checkedLabel={tP("source.checked")}
					checkedAt={await sourcesCheckedAt(country)}
				/>
			</PageSection>
		);
	}
	// Austria: the sources publish no fees or insurance facts, and the market has no booking; nor
	// are there any for France's establishments of FINESS+ (#323), which are counted only.
	if (!showsBillingFacts(locale) || isFrEstablishmentListingSlug(listingSlug)) {
		return (
			<PageSection id="facts-heading" title={t("facts.heading")}>
				<FactList missing={missing} className={grid}>
					<Fact label={t("columns.practitioner")} value={count(payload.practitionerCount)} />
				</FactList>
				{provenance}
			</PageSection>
		);
	}
	return (
		<PageSection
			id="facts-heading"
			title={t("facts.heading")}
			intro={bySector ? t("facts.intro") : t("facts.introAgreement")}
		>
			<FactList missing={missing} className={grid}>
				{sectors.map((sector) => (
					<Fact
						key={sector.code}
						label={labels.billingSector(sector.code, bySector) ?? sector.code}
						value={count(sector.count)}
					/>
				))}
				<Fact
					label={bySector ? t("facts.sectorUnknown") : t("facts.agreementUnknown")}
					value={count(unknownSector)}
				/>
				{payload.carteVitale ? (
					<>
						<Fact label={t("facts.carteVitaleYes")} value={count(payload.carteVitale.yes)} />
						<Fact label={t("facts.carteVitaleNo")} value={count(payload.carteVitale.no)} />
					</>
				) : null}
				<Fact
					label={tP("fields.booking")}
					value={
						payload.onlineBookingCount > 0
							? count(payload.onlineBookingCount)
							: t("facts.bookingNotOpen")
					}
				/>
			</FactList>
			{provenance}
		</PageSection>
	);
}

/**
 * The practitioners of a listing as results (`results.tsx`), as search prints them: the name
 * and profession, the place, the fees where the market publishes them, and the next step from
 * that place (call it, or go through its establishment).
 */
export async function PractitionerResults({
	locale,
	listingSlug,
	labelledBy,
	start,
	rows,
}: {
	locale: Locale;
	listingSlug: string;
	/** The id of the heading that names the list. */
	labelledBy: string;
	/** The rank of the first row, on a page after the first. */
	start?: number;
	rows: ListedPractitioner[];
}) {
	const t = euphonic(await getTranslations({ locale, namespace: "Listing" }), locale);
	const tFees = euphonic(await getTranslations({ locale, namespace: "PractitionerPage" }), locale);
	const tP = await getTranslations({ locale, namespace: "Practitioner" });
	const labels = await getTaxonomyLabels(locale);
	const bySector = listingHasBillingSectors(listingSlug);
	const billing = showsBillingFacts(locale);
	const schedules = rows.length > 0 ? await getResultSchedules(rows.map((row) => row.id)) : {};
	const notProvided = tP("notProvided");
	const country = marketOf(locale);
	const carteVitale = (value: boolean | null) =>
		value === true ? tFees("fees.accepted") : value === false ? tFees("fees.notAccepted") : null;
	return (
		<ResultList labelledBy={labelledBy} start={start}>
			{rows.map((row) => {
				const sector = labels.billingSector(row.billingSector, bySector);
				const address = [row.addressLine, cardTownLine(row.postcode, row.placeName, country)]
					.filter(Boolean)
					.join(", ");
				// A French establishment of FINESS+ (#323) is its own place: its kind, no fees, and its
				// own phone as the next step.
				const establishment = isEstablishmentRow(row);
				const schedule = schedules[row.id];
				const awayUntil = schedule?.awayUntil;
				const statement = schedule?.newPatients.find((item) => item.siteId === row.siteId);
				const occupation = [
					labels.occupation(row.listingSlug, genderOf(row.civilityCode)),
					// A UK practice, Czech facility, Spanish centre or Croatian institution is its premises: no
					// kind of place.
					row.practiceKind &&
					!listsPractices(country) &&
					!isHrFacilityListingSlug(row.listingSlug) &&
					!establishment
						? labels.practiceKind(row.practiceKind)
						: null,
					// Slovenia: whether the doctor takes new patients, as the insurer's list says.
					row.acceptsNewPatients === true || row.acceptsNewPatients === false
						? tFees(row.acceptsNewPatients ? "slovenia.listingAccepts" : "slovenia.listingClosed")
						: null,
				]
					.filter(Boolean)
					.join(" · ");
				return (
					<ResultItem
						key={row.id}
						name={labels.personName(row)}
						href={pageHrefOf(row)}
						occupation={occupation}
						siteName={establishment ? null : row.siteName}
						address={address}
						notes={[
							awayUntil ? (
								<AwayNote
									key="away"
									locale={locale}
									until={awayUntil}
									closes={listsPractices(country) || isHrFacilityListingSlug(row.listingSlug)}
								/>
							) : null,
							statement ? (
								<NewPatientsNote key="new-patients" locale={locale} statement={statement} />
							) : null,
							billing &&
							!establishment &&
							listingHasAgreementFacts(row.listingSlug ?? listingSlug) ? (
								<span key="fees" className="text-ink-muted">
									{t(bySector ? "rowFacts" : "rowFactsAgreement", {
										sector: sector ?? notProvided,
										carteVitale: carteVitale(row.carteVitale) ?? notProvided,
									})}
								</span>
							) : null,
						]}
						action={
							<ResultAction
								locale={locale}
								place={{
									slug: row.slug,
									practiceKind: row.practiceKind,
									phone: row.phone,
									// The row is the establishment itself: called, never gone through.
									establishmentSlug: establishment ? null : row.establishmentSlug,
								}}
							/>
						}
					/>
				);
			})}
		</ResultList>
	);
}

/** A cell of the pager: a 44 px square, its number in tabular figures. */
const PAGE_CELL =
	"inline-flex min-h-11 min-w-11 items-center justify-center rounded-field px-2 text-meta tabular";

/**
 * The pager of a listing (`pager` in @apercura/core): previous and next either side of every
 * page of the current block of ten, then the first, the last and the round pages of the larger
 * blocks, so any page is a few clicks from any other (3 below 1,000 pages). Plain links: it
 * works without JavaScript. The current page takes Astryx's selected state, not the accent.
 */
export async function Pagination({
	locale,
	page,
	pages,
	hrefOf,
}: {
	locale: Locale;
	page: number;
	pages: number;
	hrefOf: (page: number) => Href;
}) {
	if (pages <= 1) return null;
	const t = euphonic(await getTranslations({ locale, namespace: "Listing" }), locale);
	const { previous, next, nearby, jumps } = pager(page, pages);
	const step = "link inline-flex min-h-11 items-center text-body font-semibold";
	/** "Page 12", with "Page " for screen readers only. */
	const label = (target: number) =>
		t.rich("pagination.page", {
			page: target,
			hidden: (chunks) => <span className="sr-only">{chunks}</span>,
		});
	const pageCell = (target: number) => (
		<li key={target}>
			{target === page ? (
				<span aria-current="page" className={`${PAGE_CELL} bg-paper-shade font-semibold text-ink`}>
					{label(target)}
				</span>
			) : (
				// Not prefetched: two dozen far pages would be fetched on every view.
				<Link href={hrefOf(target)} prefetch={false} className={`link ${PAGE_CELL}`}>
					{label(target)}
				</Link>
			)}
		</li>
	);
	return (
		<nav aria-label={t("pagination.label")} className={rhythm.group}>
			<p className="text-meta tabular text-ink-muted">{t("pagination.status", { page, pages })}</p>
			<div className="flex flex-wrap items-center gap-x-4 gap-y-1">
				{previous ? (
					<Link href={hrefOf(previous)} className={step} rel="prev">
						{t("pagination.previous")}
					</Link>
				) : null}
				<ol className="flex flex-wrap gap-1">{nearby.map(pageCell)}</ol>
				{next ? (
					<Link href={hrefOf(next)} className={step} rel="next">
						{t("pagination.next")}
					</Link>
				) : null}
			</div>
			{jumps.length > 0 ? (
				<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
					<span id="pagination-jumps" className="text-meta text-ink-muted">
						{t("pagination.jumps")}
					</span>
					<ol aria-labelledby="pagination-jumps" className="flex flex-wrap gap-1">
						{jumps.map(pageCell)}
					</ol>
				</div>
			) : null}
		</nav>
	);
}

type HrefCount = { key: string | number; label: string; href: Href; count: number };

/**
 * The links and their count: a listing's own words (`listingSlug`: its places, its
 * establishments), else each link's (`mixedCount`: a place's listings, its places).
 */
async function countLinks(locale: Locale, items: readonly HrefCount[], listingSlug?: string) {
	const t = euphonic(await getTranslations({ locale, namespace: "Listing" }), locale);
	return {
		links: items.map(
			(item): CountLink => ({ ...item, href: getPathname({ href: item.href, locale }) }),
		),
		count: listingSlug
			? (value: number) => forListing(t, listingSlug)("count", { count: value })
			: mixedCount(t, marketOf(locale)),
	};
}

/** Links to places or establishments with their counts, in as many columns as fit. */
export async function CountLinks({
	locale,
	items,
	listingSlug,
}: {
	locale: Locale;
	items: readonly HrefCount[];
	/** The listing the links narrow, whose words count them; none for a place's links. */
	listingSlug?: string;
}) {
	const { links, count } = await countLinks(locale, items, listingSlug);
	return <LinkColumns items={links} count={count} columns={3} />;
}

/**
 * The narrowing of a listing, before its results: its places (the communes of a department, a
 * commune's neighbours, a region's local authorities) as plain links, the busiest few shown and
 * the others behind a disclosure that works without JavaScript. A commune's neighbours keep
 * their order, nearest first (`nearest`): Koper's are Izola and Piran before Nova Gorica, however
 * many practitioners each lists (#352).
 */
export async function PlaceChoice({
	locale,
	listingSlug,
	id,
	title,
	items,
	nearest = false,
}: {
	locale: Locale;
	/** The listing whose places these are: its words count them. */
	listingSlug: string;
	/** The heading's id, which names the navigation. */
	id: string;
	title: string;
	items: readonly HrefCount[];
	/** The items are a place's neighbours, nearest first: shown in that order. */
	nearest?: boolean;
}) {
	const t = euphonic(await getTranslations({ locale, namespace: "Listing" }), locale);
	const { links, count } = await countLinks(
		locale,
		nearest
			? items
			: [...items].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, locale)),
		listingSlug,
	);
	return (
		<nav aria-labelledby={id} className={rhythm.group}>
			<h2 id={id} className="type-subtitle text-ink">
				{title}
			</h2>
			<ShortList
				items={links}
				count={count}
				more={t("allPlaces", { count: links.length })}
				shown={PLACES_SHOWN}
				columns={3}
			/>
		</nav>
	);
}
