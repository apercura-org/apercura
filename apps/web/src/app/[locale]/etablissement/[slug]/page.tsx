import { parseEstablishmentSegment, withoutTrunkZero } from "@apercura/core";
import { frEstablishmentSchemaTypeOf, isFrStructureProfession } from "@apercura/core/taxonomy";
import {
	Fact,
	FactList,
	MapView,
	NextStep,
	PhoneIcon,
	Place,
	ProvenanceNote,
	Stamp,
	StampFoot,
} from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ActionLink } from "~/components/action-link";
import {
	StructureClaimLine,
	StructureProfessionals,
	StructureSection,
} from "~/components/establishment-structure";
import { JsonLd } from "~/components/json-ld";
import { PageFrame, PageSection } from "~/components/page-frame";
import { AbsenceNotice } from "~/components/practitioner/absence-notice";
import { PublicPage } from "~/components/public-page";
import { TextLink } from "~/components/text-link";
import { Trail, type TrailItem, trailEntries } from "~/components/trail";
import { clientEnv } from "~/env";
import { marketOf } from "~/i18n/locales";
import { Link, permanentRedirect } from "~/i18n/navigation";
import { type Locale, routing } from "~/i18n/routing";
import {
	establishmentIndexable,
	establishmentKindOf,
	establishmentSourceKey,
} from "~/lib/establishment-page-facts";
import { getTaxonomyLabels } from "~/lib/labels";
import { sourcesCheckedAt } from "~/lib/legal/checked";
import { getMapStrings } from "~/lib/map-strings";
import { placeText } from "~/lib/places";
import { addressLines, formatPhone } from "~/lib/practitioner-view";
import { rhythm, standaloneLink } from "~/lib/rhythm";
import { openingHoursInput } from "~/lib/schedule-structured-data";
import {
	CONTENT_LANGUAGES,
	DESCRIPTION_MAX,
	fitText,
	pageMetadata,
	pickTitle,
	shortPlaceName,
} from "~/lib/seo";
import { absoluteUrl, siteOrigin } from "~/lib/site-url";
import { breadcrumbNode, establishmentNode, graph, ids, webPageNode } from "~/lib/structured-data";
import { databaseAvailable } from "~/server/db";
import { establishmentOgImageOf } from "~/server/og/establishment-image";
import { getEstablishment, sampleEstablishmentSlugs } from "~/server/queries/establishment";
import { getPageSchedule } from "~/server/queries/schedule";
import { structuresOffered } from "~/server/structures/config";

export const ensureStatic = "navigation";
/**
 * The response status (404, 308) is decided from the URL before anything
 * renders, so the page blocks on its params by design instead of streaming a
 * shell: a late notFound() inside Suspense would answer 200.
 */
export const instant = false;

export async function generateStaticParams() {
	const slugs = (await databaseAvailable()) ? await sampleEstablishmentSlugs(5) : [];
	// Not a FINESS number: answers 404 without touching the database.
	return (slugs.length > 0 ? slugs : ["exemple"]).map((slug) => ({ slug }));
}

type Props = PageProps<"/[locale]/etablissement/[slug]">;

async function resolve(params: Props["params"]) {
	const { locale: requested, slug } = await params;
	const locale: Locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
	// Establishment pages are FINESS establishments: France only (none under /at).
	const segment = marketOf(locale) === "FR" ? parseEstablishmentSegment(slug) : null;
	if (!segment) notFound();
	const result = await getEstablishment(slug, segment.finess);
	if (result.kind === "not_found") notFound();
	if (result.kind === "moved") {
		permanentRedirect({
			href: { pathname: "/etablissement/[slug]", params: { slug: result.slug } },
			locale,
		});
	}
	const page = result.page;
	return {
		locale,
		page,
		// An establishment of a kind listed (#323), or a place where a practitioner with an indexed
		// page works.
		indexable: establishmentIndexable(page),
		href: { pathname: "/etablissement/[slug]", params: { slug: page.slug } } as const,
	};
}

/** What the establishment is: its kind of FINESS+ (#323), else the kind of place. */
const kindOf = establishmentKindOf;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { locale, page, indexable, href } = await resolve(params);
	const t = await getTranslations({ locale, namespace: "Establishment" });
	const labels = await getTaxonomyLabels(locale);
	const place = page.commune ? shortPlaceName(page.commune.name) : null;
	const kind = kindOf(page, labels) ?? "";
	const phone = page.phone ? "yes" : "no";
	return pageMetadata({
		locale,
		href,
		title: pickTitle([
			...(place ? [t("metaTitlePlace", { name: page.name, place })] : []),
			t("metaTitle", { name: page.name }),
		]),
		description: fitText(
			page.practitioners.length > 0 || !page.establishment
				? [
						t("metaDescription", {
							name: page.name,
							count: page.practitioners.length,
							// The switchboard is named only when the establishment publishes one.
							phone,
						}),
					]
				: place
					? [
							t("metaDescriptionOwn", {
								name: page.name,
								kind,
								...placeText(place, locale),
								phone,
							}),
							t("metaDescriptionOwnShort", { name: page.name, kind, ...placeText(place, locale) }),
						]
					: [t("metaDescriptionOwnNoPlace", { name: page.name, kind, phone })],
			DESCRIPTION_MAX,
		),
		indexable,
		// The establishment's own card first; the directory's image as the fallback.
		ownImage: await establishmentOgImageOf(page, locale),
	});
}

export default async function EstablishmentPage({ params }: Props) {
	const { locale, page, href } = await resolve(params);
	setRequestLocale(locale);
	const t = await getTranslations({ locale, namespace: "Establishment" });
	const tP = await getTranslations({ locale, namespace: "Practitioner" });
	const tSite = await getTranslations({ locale, namespace: "Site" });
	const labels = await getTaxonomyLabels(locale);
	const mapStrings = await getMapStrings(locale);
	const lines = addressLines(page);
	const kind = kindOf(page, labels);
	const own = page.establishment;
	const place = page.commune ? shortPlaceName(page.commune.name) : null;
	// What the structure that manages the page states (FEATURE_STRUCTURES), apart from the facts.
	const { structure } = page;
	const schedule = own && structure ? await getPageSchedule(own.id) : null;
	// Where the facts come from and when they were imported, printed under them: the registry
	// and FINESS+ for a place where practitioners work, FINESS+ (and Ameli's list of health
	// centres for its phone or its care) for an establishment alone (#323).
	const source = t(establishmentSourceKey(page));
	const provenance = (
		<ProvenanceNote
			locale={locale}
			sourceLabel={tP("source.label")}
			source={source}
			updatedLabel={tP("source.updated")}
			updatedAt={page.updatedAt}
			checkedLabel={tP("source.checked")}
			checkedAt={await sourcesCheckedAt("FR")}
		/>
	);
	// A pharmacy, a laboratory or a centre answers its own phone; a hospital's switchboard puts
	// the patient through to the department.
	const callStatement = own && page.kind !== "hospital" ? t("action.callDirect") : t("action.call");
	const specialties = (own?.specialties ?? [])
		.map((slug) => labels.listing(slug))
		.filter((name): name is string => Boolean(name));
	const precise = page.geoPrecision === "address" || page.geoPrecision === "street";
	const coordinates =
		precise && page.latitude !== null && page.longitude !== null
			? { lat: Number(page.latitude), lon: Number(page.longitude) }
			: null;
	const phone = page.phone
		? { e164: withoutTrunkZero(page.phone), display: formatPhone(page.phone) }
		: null;

	const trail: TrailItem[] = [{ label: t("directory"), href: "/annuaire" }];
	if (page.department) {
		trail.push({
			label: page.department.name,
			href: { pathname: "/annuaire/[dept]", params: { dept: page.department.slug } },
		});
		if (page.commune && page.commune.code !== "75056") {
			trail.push({
				label: page.commune.name,
				href: {
					pathname: "/annuaire/[dept]/[commune]",
					params: { dept: page.department.slug, commune: page.commune.slug },
				},
			});
		}
	}
	trail.push({ label: page.name, href });
	const url = absoluteUrl(href, locale);

	// Group the practitioners by listing, in a stable order.
	const groups = new Map<string, typeof page.practitioners>();
	for (const practitioner of page.practitioners) {
		const key = practitioner.listingSlug ?? "";
		groups.set(key, [...(groups.get(key) ?? []), practitioner]);
	}
	const sortedGroups = [...groups.entries()]
		.map(([slug, items]) => ({ slug, label: labels.listing(slug) ?? t("otherProfessions"), items }))
		.sort((a, b) => a.label.localeCompare(b.label, locale));

	return (
		<PublicPage locale={locale} href={href}>
			<JsonLd
				data={graph([
					webPageNode({
						url,
						origin: siteOrigin(),
						name: page.name,
						language: CONTENT_LANGUAGES[locale],
						hasBreadcrumb: true,
						mainEntity: ids.establishment(url),
						dateModified: page.updatedAt,
					}),
					breadcrumbNode(url, await trailEntries(locale, trail)),
					establishmentNode({
						url,
						kind: page.kind,
						schemaType: own ? frEstablishmentSchemaTypeOf(own.professionCode) : null,
						name: page.name,
						finess: page.finessEt,
						addressLine: page.addressLine,
						addressComplement: page.addressComplement,
						postcode: page.postcode,
						placeName: page.placeName,
						coordinates,
						phone: page.phone,
						openingHours: own && schedule ? openingHoursInput(schedule, own.siteId) : undefined,
					}),
				])}
			/>
			<PageFrame
				trail={<Trail locale={locale} items={trail} />}
				head={
					// The establishment's identity as its stamp: name, kind, address, FINESS number.
					<div className={rhythm.blocks}>
						<Stamp ink="outlined" className="w-full min-w-0 sm:w-fit sm:min-w-[22rem]">
							<div className="flex flex-col gap-1 px-4 pt-3 pb-3.5 sm:px-5 sm:pt-4">
								<h1 className="type-headline">{page.name}</h1>
								{kind ? <p className="text-lead">{kind}</p> : null}
								<p className="text-meta">{lines.join(", ")}</p>
							</div>
							<StampFoot>
								<span>
									<span className="me-1.5">{t("finess")}</span>
									<span>{page.finessEt}</span>
								</span>
							</StampFoot>
						</Stamp>
						<p className="max-w-[60ch] text-lead text-ink">
							{page.practitioners.length > 0 || !own
								? t("lead", { count: page.practitioners.length, kind: kind ?? "" })
								: place
									? t("leadOwn", { kind: kind ?? "", ...placeText(place, locale) })
									: t("leadOwnNoPlace", { kind: kind ?? "" })}
						</p>
					</div>
				}
			>
				{own && schedule ? (
					<AbsenceNotice
						absences={schedule.absences}
						places={[{ siteId: own.siteId, name: page.name }]}
						closes
						country="FR"
						locale={locale}
					/>
				) : null}
				{/*
				 * The next step first, in reading order on every screen: the page's one contained block,
				 * held in the side column from 1024 px. Then the address, its facts and the map.
				 */}
				<div className="grid gap-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-x-16">
					<div className="lg:col-start-2 lg:row-start-1">
						<div className="lg:sticky lg:top-8">
							{phone ? (
								<NextStep
									kind="call"
									title={tP("action.title")}
									statement={callStatement}
									action={
										<ActionLink href={`tel:${phone.e164}`} icon={<PhoneIcon />}>
											{tP("action.call.label", { phone: phone.display })}
										</ActionLink>
									}
								/>
							) : (
								<NextStep
									kind="notice"
									isNotice
									title={tP("action.title")}
									statement={t("action.noPhone")}
									hint={t("action.noPhoneHint")}
								/>
							)}
						</div>
					</div>
					<div className={`${rhythm.blocks} lg:col-start-1 lg:row-start-1`}>
						<Place
							headingLevel={2}
							name={t("addressHeading")}
							address={lines}
							directions={
								coordinates
									? {
											coordinates,
											label: tP("directions"),
											providers: {
												openStreetMap: tP("providers.openStreetMap"),
												appleMaps: tP("providers.appleMaps"),
												googleMaps: tP("providers.googleMaps"),
											},
											externalLabel: tSite("externalLink"),
										}
									: null
							}
							map={
								coordinates ? (
									<MapView
										className="h-64 sm:h-72"
										center={coordinates}
										styleUrl={clientEnv.NEXT_PUBLIC_MAP_STYLE_URL}
										label={tP("mapLabel", { place: page.name })}
										markerLabel={tP("mapPin", { place: page.name })}
										strings={mapStrings}
										fallback={
											<p className="bg-paper/90 p-2 text-meta text-ink">{lines.join(", ")}</p>
										}
									/>
								) : null
							}
						>
							<FactList missing={(fields) => tP("notProvidedList", { fields })}>
								<Fact
									label={t("finess")}
									value={<span className="tabular">{page.finessEt}</span>}
								/>
								<Fact
									label={tP("fields.phone")}
									value={
										phone ? (
											<>
												<TextLink
													href={`tel:${phone.e164}`}
													className={`${standaloneLink} tabular`}
												>
													{phone.display}
												</TextLink>
												{page.phoneSource === "structure" ? (
													<span className="block text-meta text-ink-muted">
														{t("structure.stated")}
													</span>
												) : null}
											</>
										) : null
									}
								/>
								{specialties.length > 0 ? (
									// What a health centre offers, from Ameli's list (#323).
									<Fact label={t("specialties")} value={specialties.join(", ")} />
								) : null}
							</FactList>
							{provenance}
						</Place>
						{own && structure ? (
							<StructureSection
								structure={structure}
								hours={schedule?.hours.find((item) => item.siteId === own.siteId) ?? null}
								locale={locale}
							/>
						) : null}
					</div>
				</div>

				{structure && structure.professionals.length > 0 ? (
					<PageSection
						id="structure-professionals"
						title={t("structure.professionalsHeading")}
						intro={t("structure.professionalsIntro")}
					>
						<StructureProfessionals
							professionals={structure.professionals}
							labels={labels}
							locale={locale}
						/>
					</PageSection>
				) : null}

				{page.practitioners.length > 0 ? (
					<PageSection
						id="practitioners-heading"
						title={t("practitionersHeading", { count: page.practitioners.length })}
						intro={t("practitionersIntro")}
					>
						<div className={rhythm.blocks}>
							{sortedGroups.map((group) => (
								<div key={group.slug} className={rhythm.group}>
									<h3 className="type-subtitle text-ink">{group.label}</h3>
									<ul className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
										{group.items.map((practitioner) => (
											<li key={practitioner.id}>
												<Link
													href={{
														pathname: "/praticien/[slug]",
														params: { slug: practitioner.slug },
													}}
													className={`link ${standaloneLink} text-body`}
												>
													{labels.personName(practitioner)}
												</Link>
											</li>
										))}
									</ul>
								</div>
							))}
						</div>
					</PageSection>
				) : null}
				{own && structuresOffered(locale) && isFrStructureProfession(own.professionCode) ? (
					<StructureClaimLine page={page} locale={locale} />
				) : null}
			</PageFrame>
		</PublicPage>
	);
}
