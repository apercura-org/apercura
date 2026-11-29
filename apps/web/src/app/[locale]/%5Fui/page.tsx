import {
	ActionButton,
	BookletSearch,
	BuildingIcon,
	FieldList,
	FieldRow,
	MapView,
	NextStep,
	PhoneIcon,
	Place,
	ProvenanceNote,
	Seal,
	SkeletonText,
} from "@apercura/ui";
import { contrastRatio, paletteDarkHex, paletteHex } from "@apercura/ui/tokens";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ClientIsland } from "~/components/client-island";
import { HomeHero } from "~/components/home-hero";
import { SpecialtyTiles } from "~/components/home-tiles";
import { Pagination } from "~/components/listing";
import { PageFrame } from "~/components/page-frame";
import { SiteHeader } from "~/components/site-header";
import { clientEnv } from "~/env";
import { getPathname } from "~/i18n/navigation";
import { routing } from "~/i18n/routing";
import { getTaxonomyLabels } from "~/lib/labels";
import { getMapStrings } from "~/lib/map-strings";
import { TRPCReactProvider } from "~/trpc/client";
import { BookletSample } from "./booklet-sample";
import { SAMPLE_PRACTITIONERS, SAMPLE_SITE, SAMPLE_UPDATED_AT } from "./fixtures";
import { GalleryPrimitives } from "./primitives";
import { ProDemo } from "./pro-demo";
import { SlotDemo } from "./slot-demo";

/** The gallery is a development tool: production builds answer 404. */
const isGalleryEnabled = process.env.NODE_ENV !== "production";

export async function generateMetadata({ params }: PageProps<"/[locale]/_ui">): Promise<Metadata> {
	const { locale: requested } = await params;
	const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
	const t = await getTranslations({ locale, namespace: "Metadata" });
	return { title: t("galleryTitle"), robots: { index: false, follow: false } };
}

/** Each role, drawn by its utility so the swatch follows the theme. */
const PALETTE = [
	["paper", "bg-paper"],
	["paperShade", "bg-paper-shade"],
	["ink", "bg-ink"],
	["inkMuted", "bg-ink-muted"],
	["inkDisabled", "bg-ink-disabled"],
	["ruleSoft", "bg-rule-soft"],
	["fieldEdge", "bg-field-edge"],
	["stamp", "bg-stamp"],
	["stampStrong", "bg-stamp-strong"],
	["stampTint", "bg-stamp-tint"],
	["error", "bg-error"],
	["errorTint", "bg-error-tint"],
] as const;

/** France's listings the tiles sample shows, one per kind of care the tiles draw, and one more. */
const SAMPLE_TILES = [
	"medecin-generaliste",
	"chirurgien-dentiste",
	"sage-femme",
	"infirmier",
	"psychiatre",
	"ophtalmologue",
	"cardiologue",
	"pediatre",
	"radiologue",
] as const;

function SectionHeading({ id, children }: { id: string; children: React.ReactNode }) {
	return (
		<h2 id={id} className="type-title text-ink">
			{children}
		</h2>
	);
}

export default async function GalleryPage({ params }: PageProps<"/[locale]/_ui">) {
	if (!isGalleryEnabled) {
		notFound();
	}
	const { locale: requested } = await params;
	const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
	setRequestLocale(locale);

	const t = await getTranslations({ locale, namespace: "Gallery" });
	const tPage = await getTranslations({ locale, namespace: "Practitioner" });
	const tSite = await getTranslations({ locale, namespace: "Site" });
	const tSearch = await getTranslations({ locale, namespace: "Search" });
	const tHome = await getTranslations({ locale, namespace: "HomePage" });
	const tListing = await getTranslations({ locale, namespace: "Listing" });
	const labels = await getTaxonomyLabels(locale);
	const mapStrings = await getMapStrings(locale);
	const empty = tPage("notProvided");
	const providers = {
		openStreetMap: tPage("providers.openStreetMap"),
		appleMaps: tPage("providers.appleMaps"),
		googleMaps: tPage("providers.googleMaps"),
	};

	// Every client component is shown here: the whole catalogue and the API client.
	return (
		<ClientIsland locale={locale} namespaces="all">
			<TRPCReactProvider>
				<SiteHeader locale={locale} href="/_ui" />
				<main id="main" tabIndex={-1} className="flex-1 outline-none">
					<PageFrame title={t("title")} lead={t("intro")}>
						<section aria-labelledby="g-tokens" className="flex flex-col gap-6">
							<SectionHeading id="g-tokens">{t("sections.tokens")}</SectionHeading>
							<ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
								{PALETTE.map(([name, swatch]) => (
									<li key={name} className="flex items-center gap-3">
										<span
											aria-hidden="true"
											className={`size-12 shrink-0 rounded-mark ${swatch}`}
										/>
										<span className="flex min-w-0 flex-col">
											<span className="text-meta font-semibold text-ink">
												{t(`palette.${name}`)}
											</span>
											{/* Light, then dark: the value and its contrast on the ground. */}
											<span className="text-meta text-ink-muted tabular">
												{paletteHex[name]} ·{" "}
												{contrastRatio(paletteHex[name], paletteHex.paper).toFixed(2)}:1 /{" "}
												{paletteDarkHex[name]} ·{" "}
												{contrastRatio(paletteDarkHex[name], paletteDarkHex.paper).toFixed(2)}:1
											</span>
										</span>
									</li>
								))}
							</ul>
						</section>

						<section aria-labelledby="g-type" className="flex flex-col gap-4">
							<SectionHeading id="g-type">{t("sections.type")}</SectionHeading>
							<p className="type-display">Apercura</p>
							<p className="type-headline">{t("typeRoles.headline")}</p>
							<p className="type-title">{t("typeRoles.title")}</p>
							<p className="text-lead">{t("typeRoles.lead")}</p>
							<p className="max-w-[65ch] text-body">{t("typeRoles.body")}</p>
							<p className="text-meta text-ink-muted">{t("typeRoles.meta")}</p>
							<p className="type-caption">{t("typeRoles.caps")}</p>
							<p className="text-meta text-ink-muted">{t("typeRoles.display")}</p>
						</section>

						{/* React Aria date components read the clock while rendering: stream them. */}
						<Suspense fallback={<SkeletonText lines={6} label={t("feedback.loadingLabel")} />}>
							<GalleryPrimitives />
						</Suspense>

						<section aria-labelledby="g-domain" className="flex flex-col gap-10">
							<SectionHeading id="g-domain">{t("sections.domain")}</SectionHeading>

							<div className="flex flex-col gap-3">
								<h3 className="type-subtitle">{t("domain.seals")}</h3>
								<ul className="flex flex-wrap gap-6">
									{SAMPLE_PRACTITIONERS.map((practitioner) => (
										<li key={practitioner.id} className="flex flex-col items-center gap-2">
											<Seal
												rpps={practitioner.rpps}
												verified={practitioner.status === "verified"}
											/>
											<span className="text-meta tabular text-ink-muted">{practitioner.rpps}</span>
										</li>
									))}
								</ul>
								<p className="text-meta text-ink-muted">{t("domain.sealVerified")}</p>
							</div>

							<div className="grid gap-8 md:grid-cols-2">
								<div className="flex flex-col gap-3">
									<h3 className="type-subtitle">{t("domain.fieldRows")}</h3>
									<FieldList>
										<FieldRow
											label={tPage("fields.address")}
											value={SAMPLE_SITE.address.join(", ")}
											emptyLabel={empty}
										/>
										<FieldRow label={tPage("fields.phone")} emptyLabel={empty} />
										<FieldRow label={tPage("fields.access")} value="" emptyLabel={empty} />
									</FieldList>
								</div>
								<div className="flex flex-col gap-3">
									<h3 className="type-subtitle">{t("domain.provenance")}</h3>
									<ProvenanceNote
										locale={locale}
										sourceLabel={tPage("source.label")}
										source={tPage("source.name")}
										sourceHref="https://annuaire.sante.fr"
										externalLabel={tSite("externalLink")}
										updatedLabel={tPage("source.updated")}
										updatedAt={SAMPLE_UPDATED_AT}
									/>
								</div>
							</div>

							<div className="flex flex-col gap-3">
								<h3 className="type-subtitle">{t("domain.actions")}</h3>
								<div className="grid gap-6 md:grid-cols-2">
									<NextStep
										headingLevel={4}
										kind="book"
										title={tPage("action.title")}
										statement={tPage("action.book.statement")}
										action={
											<ActionButton
												href="#g-domain"
												label={tPage("action.book.label")}
												variant="primary"
												size="lg"
												width="100%"
											/>
										}
									/>
									<NextStep
										headingLevel={4}
										kind="call"
										title={tPage("action.title")}
										statement={tPage("action.call.statement")}
										action={
											<ActionButton
												href={`tel:${SAMPLE_SITE.phone}`}
												label={tPage("action.call.label", { phone: SAMPLE_SITE.phoneDisplay })}
												icon={<PhoneIcon />}
												variant="primary"
												size="lg"
												width="100%"
											/>
										}
									/>
									<NextStep
										headingLevel={4}
										kind="establishment"
										title={tPage("action.title")}
										statement={tPage("action.establishment.statement", {
											establishment: SAMPLE_SITE.establishment,
										})}
										action={
											<ActionButton
												href={SAMPLE_SITE.establishmentUrl}
												label={tPage("action.establishment.label", {
													establishment: SAMPLE_SITE.establishment,
												})}
												icon={<BuildingIcon />}
												variant="primary"
												size="lg"
												width="100%"
											/>
										}
									/>
									<NextStep
										headingLevel={4}
										kind="locum"
										isNotice
										title={tPage("action.title")}
										statement={tPage("action.locum.statement")}
										hint={tPage("action.locum.hint")}
									/>
								</div>
							</div>

							<div className="flex flex-col gap-3">
								<h3 className="type-subtitle">{t("domain.slots")}</h3>
								<Suspense fallback={<SkeletonText lines={4} label={t("feedback.loadingLabel")} />}>
									<SlotDemo defaultValue="2026-11-25T09:30" />
								</Suspense>
							</div>

							<ProDemo />

							<div className="grid gap-8 md:grid-cols-2">
								<div className="flex flex-col gap-3">
									<h3 className="type-subtitle">{t("domain.site")}</h3>
									<Place
										headingLevel={4}
										name={SAMPLE_SITE.name}
										address={[...SAMPLE_SITE.address]}
										directions={{
											coordinates: SAMPLE_SITE.coordinates,
											label: tPage("directions"),
											providers,
											externalLabel: tSite("externalLink"),
										}}
									/>
								</div>
								<div className="flex flex-col gap-3">
									<h3 className="type-subtitle">{t("domain.map")}</h3>
									<MapView
										className="h-72"
										center={SAMPLE_SITE.coordinates}
										styleUrl={clientEnv.NEXT_PUBLIC_MAP_STYLE_URL}
										label={tPage("mapLabel", { place: SAMPLE_SITE.name })}
										markerLabel={tPage("mapPin", { place: SAMPLE_SITE.name })}
										strings={mapStrings}
										fallback={
											<p className="bg-paper/90 p-2 text-meta text-ink">
												{SAMPLE_SITE.address.join(", ")}
											</p>
										}
									/>
								</div>
							</div>

							<div className="flex flex-col gap-3">
								<h3 className="type-subtitle">{t("domain.pager")}</h3>
								<Pagination
									locale={locale}
									page={187}
									pages={219}
									hrefOf={(page) => ({
										pathname: "/[specialite]/[dept]/[[...rest]]",
										params: {
											specialite: "medecin-generaliste",
											dept: "75-paris",
											rest: page > 1 ? [String(page)] : undefined,
										},
									})}
								/>
							</div>

							<div className="flex flex-col gap-3">
								<h3 className="type-subtitle">{t("domain.search")}</h3>
								<BookletSearch
									idPrefix="gallery-search"
									action="#g-domain"
									label={tSearch("label")}
									submitLabel={tSearch("submit")}
									fields={[
										{ name: "quoi", label: tSearch("who"), hint: tSearch("whoHint") },
										{ name: "ou", label: tSearch("where"), hint: tSearch("whereHint") },
									]}
								/>
							</div>
						</section>

						{/* The homes' hero band and specialty tiles, as a market's home prints them. */}
						<section aria-labelledby="g-home" className="flex flex-col gap-8">
							<SectionHeading id="g-home">{t("sections.home")}</SectionHeading>
							<HomeHero locale={locale} idPrefix="g-home-search" titleAs="p" />
							<SpecialtyTiles
								items={SAMPLE_TILES.map((slug, index) => ({
									key: slug,
									label: labels.listing(slug) ?? slug,
									href: getPathname({
										href: { pathname: "/[specialite]", params: { specialite: slug } },
										locale,
									}),
									count: 9_000 - index * 850,
								}))}
								count={(value) => tListing("count", { count: value })}
								more={tHome("market.moreListings")}
								shown={8}
							/>
						</section>

						<section aria-labelledby="g-booklet" className="flex flex-col gap-8">
							<SectionHeading id="g-booklet">{t("sections.booklet")}</SectionHeading>
							<BookletSample locale={locale} variant="unclaimed" />
							<Suspense fallback={<SkeletonText lines={8} label={t("feedback.loadingLabel")} />}>
								<BookletSample locale={locale} variant="verified" />
							</Suspense>
						</section>
					</PageFrame>
				</main>
			</TRPCReactProvider>
		</ClientIsland>
	);
}
