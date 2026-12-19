import { isHrDerivedScheme, practitionerRoute } from "@apercura/core";
import { dutyPlaceLevel, isDutyListing, isDutyPharmacy } from "@apercura/core/duty";
import { PractitionerHeader, ProvenanceNote } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { DutyLink } from "~/components/duty/duty-link";
import { PharmacyDuty } from "~/components/duty/pharmacy-duty";
import { JsonLd } from "~/components/json-ld";
import { LinkColumns } from "~/components/link-columns";
import { FeesSection, PracticalSection, PresentationSection } from "~/components/owner-sections";
import { PageFrame } from "~/components/page-frame";
import { AbsenceNotice } from "~/components/practitioner/absence-notice";
import { AnnouncementBanner, AnnouncementsSection } from "~/components/practitioner/announcements";
import { LinkRows } from "~/components/practitioner/link-rows";
import { NextStepCard } from "~/components/practitioner/next-step-card";
import { OwnerCard } from "~/components/practitioner/owner-card";
import { PlaceCard } from "~/components/practitioner/place-card";
import { ProfessionSection } from "~/components/practitioner/profession-section";
import { factSourcesOf, pageSourcesOf } from "~/components/practitioner/sources";
import { PublicPage } from "~/components/public-page";
import { TextLink } from "~/components/text-link";
import { Trail, type TrailItem, trailEntries } from "~/components/trail";
import { marketOf } from "~/i18n/locales";
import { getPathname, permanentRedirect } from "~/i18n/navigation";
import { type Locale, routing } from "~/i18n/routing";
import { croatianSourceDates } from "~/lib/croatian-wording";
import { euphonic } from "~/lib/euphony";
import { relatedGuides } from "~/lib/guides/catalog";
import { genderOf, getTaxonomyLabels, inSentence } from "~/lib/labels";
import { sourcesCheckedAt } from "~/lib/legal/checked";
import {
	professionFees,
	professionFeesWord,
	professionSlugOf,
	showsAgreementFacts,
	showsBillingFacts,
} from "~/lib/market";
import { listsPractices } from "~/lib/markets";
import { ownerContentOf } from "~/lib/owner-content";
import { pageShowsPhone, phoneArg } from "~/lib/phone-reach";
import { isDepartmentCity, placeName, placeText } from "~/lib/places";
import { displayId, identityOf, parsePractitionerKey, registerCode } from "~/lib/practitioner-key";
import { isInstitutionPage, pageSites, professionKindSlugOf } from "~/lib/practitioner-page-facts";
import {
	actionPlan,
	localityOf,
	marketLabel,
	ownTown,
	PLACES_SHOWN,
} from "~/lib/practitioner-view";
import { rhythm, sectionTitle } from "~/lib/rhythm";
import { openingHoursInput } from "~/lib/schedule-structured-data";
import {
	CONTENT_LANGUAGES,
	DESCRIPTION_MAX,
	fitText,
	ogImageOf,
	pageMetadata,
	pickTitle,
	practitionerSeoPlaces,
	shortPlaceName,
	withoutBrand,
} from "~/lib/seo";
import { absoluteUrl, siteOrigin } from "~/lib/site-url";
import { slovenianActivitiesAt } from "~/lib/slovenian-practice";
import {
	breadcrumbNode,
	graph,
	practitionerNodes,
	practitionerSubjectId,
	webPageNode,
} from "~/lib/structured-data";
import { databaseAvailable } from "~/server/db";
import { practitionerOgImageOf } from "~/server/og/practitioner-image";
import { getPractitionerAnnouncements } from "~/server/queries/announcements";
import { getStructuresOf } from "~/server/queries/establishment";
import {
	getMergedPractitionerSlug,
	getPractitionerPage,
	samplePractitionerSlugs,
} from "~/server/queries/practitioner";
import { getPractitionerSchedule } from "~/server/queries/schedule";
import { statesHours } from "~/server/schedule/read";
import { photoUrl } from "~/server/storage";

/** The first request of a page waits for the complete page, never a shell. */
export const ensureStatic = "navigation";
/**
 * The response status (404, 308) is decided from the URL before anything
 * renders, so the page blocks on its params by design instead of streaming a
 * shell: a late notFound() inside Suspense would answer 200.
 */
export const instant = false;

/** Never a valid RPPS (bad Luhn check): answers 404 without touching the database. */
const BUILD_WITHOUT_DATABASE = "exemple-10000000008";

export async function generateStaticParams() {
	const slugs = (await databaseAvailable())
		? await samplePractitionerSlugs(5)
		: [BUILD_WITHOUT_DATABASE];
	return (slugs.length > 0 ? slugs : [BUILD_WITHOUT_DATABASE]).map((slug) => ({ slug }));
}

type Props = PageProps<"/[locale]/praticien/[slug]">;

/**
 * Resolves the page before anything renders: Luhn check (no database access
 * for a malformed number), read model lookup, then 404 or 308 to the
 * canonical slug. Called first by both the metadata and the page.
 */
async function resolve(params: Props["params"]) {
	const { locale: requested, slug } = await params;
	const locale: Locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
	const segment = parsePractitionerKey(locale, slug);
	if (!segment) notFound();
	const page = await getPractitionerPage(identityOf(segment));
	if (!page) {
		// A page merged into another (a Walloon home's site at the home's address, #280) moves there.
		const merged = await getMergedPractitionerSlug(identityOf(segment));
		if (merged) {
			permanentRedirect({
				href: { pathname: "/praticien/[slug]", params: { slug: merged } },
				locale,
			});
		}
	}
	const decision = practitionerRoute(
		slug,
		page && {
			slug: page.slug,
			indexable: page.indexable,
			activities: page.payload.activities.map((activity) => ({
				practiceKind: activity.practiceKind,
				hasSite: activity.site !== null,
			})),
		},
	);
	// A page withheld while a removal request is checked (GDPR art. 21) answers like an unknown
	// one: a real 404 (noindex), so search engines drop it at once and nothing about the person
	// is shown, as its Open Graph image and the contact form already do.
	if (decision.kind === "not_found" || !page || page.payload.withheld) notFound();
	if (decision.kind === "redirect") {
		permanentRedirect({
			href: { pathname: "/praticien/[slug]", params: { slug: decision.to } },
			locale,
		});
	}
	return { locale, page };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { locale, page } = await resolve(params);
	const t = euphonic(await getTranslations({ locale, namespace: "PractitionerPage" }), locale);
	const labels = await getTaxonomyLabels(locale);
	const { payload } = page;
	const gender = genderOf(payload.civilityCode);
	const name = labels.personName(payload);
	const occupation = inSentence(
		labels.occupation(payload.listingSlug, gender, payload.professionCode) ??
			labels.profession(payload.listingSlug ?? "", gender) ??
			"",
		locale,
	);
	// A London practice is listed in its borough, without a town: the borough names its place.
	const locality = page.commune ?? (listsPractices(payload.country) ? page.department : null);
	const place = locality ? shortPlaceName(placeName(locality, locale)) : null;
	const localSite = payload.activities.find(
		(activity) => activity.site?.placeId === payload.primaryPlaceId,
	)?.site;
	const places = practitionerSeoPlaces(place, payload.country, localSite?.locality);
	const href = { pathname: "/praticien/[slug]", params: { slug: page.slug } } as const;
	// The description only mentions online booking when the agenda is open.
	const bookable = page.booking.open;
	const values = {
		name,
		occupation,
		...placeText(place ?? "", locale),
		// No agreement facts for an osteopath or a dietitian: the description names none.
		fees: professionFeesWord(locale, payload.professionCode),
		// The description names a phone only when the page shows one.
		phone: phoneArg(pageShowsPhone(payload)),
	};
	// A Croatian institution's description names its locations, never a doctor's practices.
	const institution = isInstitutionPage(payload);
	const descriptionOf = (withPlace: boolean, candidate = place ?? "") =>
		bookable
			? t(withPlace ? "metaDescriptionBookablePlace" : "metaDescriptionBookable", {
					...values,
					...placeText(candidate, locale),
				})
			: institution
				? t(withPlace ? "croatianFacts.metaDescriptionPlace" : "croatianFacts.metaDescription", {
						...values,
						...placeText(candidate, locale),
					})
				: t(withPlace ? "metaDescriptionPlace" : "metaDescription", {
						...values,
						...placeText(candidate, locale),
					});
	return pageMetadata({
		locale,
		href,
		// The commune tells namesakes apart: the brand goes before it does.
		title: pickTitle([
			...places.flatMap((candidate) => {
				const title = t("metaTitlePlace", { ...values, ...placeText(candidate, locale) });
				return [title, withoutBrand(title)];
			}),
			t("metaTitle", values),
			t("metaTitleName", values),
		]),
		description: fitText(
			[...places.map((candidate) => descriptionOf(true, candidate)), descriptionOf(false)],
			DESCRIPTION_MAX,
		),
		indexable: page.indexable,
		image: ogImageOf(payload.professionCode),
		// The practitioner's own card first; the profession's image as the fallback.
		ownImage:
			(await practitionerOgImageOf(
				{
					country: marketOf(locale),
					idScheme: payload.idScheme,
					nationalId: payload.nationalId,
				},
				page.slug,
				locale,
			)) ?? undefined,
		type: "profile",
	});
}

export default async function PractitionerPage({ params }: Props) {
	const { locale, page } = await resolve(params);
	setRequestLocale(locale);
	const t = euphonic(await getTranslations({ locale, namespace: "PractitionerPage" }), locale);
	const tP = await getTranslations({ locale, namespace: "Practitioner" });
	const tSite = await getTranslations({ locale, namespace: "Site" });
	const tGuides = await getTranslations({ locale, namespace: "Guides" });
	const labels = await getTaxonomyLabels(locale);

	const { payload } = page;
	// A Croatian institution of HZZO's lists (not a doctor): its locations are its own premises.
	const institution = isInstitutionPage(payload);
	const gender = genderOf(payload.civilityCode);
	const name = labels.personName(payload);
	const content = ownerContentOf(payload, photoUrl);
	const professionSlug = payload.listingSlug ?? "";
	// A Spanish centre's, German facility's, Estonian provider's, Norwegian establishment's,
	// Cypriot, Swedish, Dutch, Danish, Icelandic or Slovak facility's, or Croatian institution's
	// kind has a singular label of its own ("Consultorio local", "Reha-Klinik", "Perearstikeskus",
	// "Legekontor", "Φαρμακείο", "Öppenvårdsapotek", "Apoteksfilial", "Lyfjaútibú", "Všeobecná
	// ambulancia pre dospelých", "Poliklinika"). A Slovak facility named after its doctor still says
	// first what it is.
	const professionLabel =
		labels.profession(professionKindSlugOf(payload.professionCode), gender) ??
		t("unknownProfession");
	const listingLabel =
		labels.occupation(payload.listingSlug, gender, payload.professionCode) ?? professionLabel;
	const specialty =
		payload.listingSlug && labels.profession(professionSlug, gender) === null ? listingLabel : null;
	// The owner may hide the practice's phone from the page. A practice's or facility's own address
	// is the place of care: its card carries its name, at each of a Croatian institution's locations.
	const sites = pageSites(payload, { showPhone: content.showPhone, name });
	const plan = actionPlan(sites);
	// The first places in full; the others summed up by region and listing (`otherPlaces`).
	const shown = sites.slice(0, PLACES_SHOWN);
	const format = await getFormatter({ locale });
	const otherPlaces = page.otherPlaces.map((group) => ({
		key: `${group.placeId}:${group.listingSlug ?? ""}`,
		label: [group.listingSlug ? labels.listing(group.listingSlug) : null, group.placeName]
			.filter(Boolean)
			.join(", "),
		// The listing they are in there, else the place's directory.
		href: getPathname({
			href:
				group.listed && group.listingSlug
					? {
							pathname: "/[specialite]/[dept]/[[...rest]]",
							params: { specialite: group.listingSlug, dept: group.placeSlug, rest: undefined },
						}
					: { pathname: "/annuaire/[dept]", params: { dept: group.placeSlug } },
			locale,
		}),
		count: group.siteCount,
	}));
	const claimed = payload.claimStatus === "claimed";
	// What the owner of a claimed page states about their presence: read beside the page's facts,
	// as it changes with the day.
	const schedule = await getPractitionerSchedule(payload);
	// What the owner announces today (FEATURE_ANNOUNCEMENTS, France): the urgent ones on top.
	const announcements = await getPractitionerAnnouncements(payload);
	const reportHref = getPathname({
		href: { pathname: "/praticien/[slug]/signaler", params: { slug: page.slug } },
		locale,
	});
	// The structures the practitioner agreed to be shown by, while they manage their page.
	const structures =
		payload.country === "FR" && payload.claimStatus === "claimed"
			? await getStructuresOf(payload.id)
			: [];
	const ownerStatesHours = (practiceKind: string) =>
		claimed && payload.profile !== null && statesHours(practiceKind);
	// The stamp's ink: outlined while unclaimed, hatched while a claim is checked, solid once verified.
	const status = claimed ? "verified" : payload.claimStatus === "pending" ? "claimed" : "unclaimed";
	const href = { pathname: "/praticien/[slug]", params: { slug: page.slug } } as const;
	const url = absoluteUrl(href, locale);

	const slovenian = payload.country === "SI";
	const identifier = displayId(payload);
	// The stamp prints the register's own code, never the page key Apercura derives from it (#354).
	const stampCode = registerCode(payload);
	// The day the market's sources were last read, as its data page gives it (#354).
	const checkedAt = await sourcesCheckedAt(marketOf(locale));
	const {
		sources,
		slovenianDates,
		sourceDates: registryDates,
		croatianDates,
	} = await pageSourcesOf(page, locale);
	const tInstitutional = await getTranslations({ locale, namespace: "Institutional" });
	// Croatia: the date of each HZZO list the page comes from, beside the day of the import (a
	// pharmacy's list may be years older than the import that read it).
	const sourceDates =
		payload.country === "HR"
			? croatianSourceDates(
					tInstitutional,
					locale,
					payload.activities.map((activity) => activity.source),
					croatianDates,
				)
			: registryDates;
	// A Croatian institution's identifier: HZZO's code of it, or, for a pharmacy or a hospital,
	// which HZZO numbers neither, the key of its page, said to be Apercura's.
	const identifierLabel = institution
		? isHrDerivedScheme(payload.idScheme)
			? t("croatianFacts.pageKey")
			: t("croatianFacts.code")
		: tP("rpps");
	const statusNote =
		status === "claimed"
			? undefined
			: institution
				? t(status === "verified" ? "croatianFacts.verifiedNote" : "croatianFacts.unclaimedNote")
				: tP(`statusNote.${status}`);

	// Where the facts come from, once, under them: each source by name, with its attribution
	// word for word where an open licence (CC BY 4.0, the OGL) asks for it, and the date of the
	// data; the fees' source joins them when the page prints fees, and Ameli's directory when an
	// address it prints is Ameli's, the registry placing the practitioner nowhere (#370), or a
	// phone it prints is, the registry having none for that place (#290).
	const factSources = factSourcesOf({
		sources,
		billing: showsAgreementFacts(locale, payload.professionCode)
			? content.billing.source === "owner"
				? t("fees.sourceOwner")
				: t("fees.source")
			: null,
		sites,
		texts: { registry: tP("source.name"), address: t("addressSource"), phone: t("phoneSource") },
	});

	const trail: TrailItem[] = [];
	if (payload.listingSlug && page.listings.country) {
		trail.push({
			label: labels.listing(payload.listingSlug, gender) ?? listingLabel,
			href: { pathname: "/[specialite]", params: { specialite: payload.listingSlug } },
		});
	}
	if (payload.listingSlug && page.department && page.listings.department) {
		trail.push({
			label: placeName(page.department, locale),
			href: {
				pathname: "/[specialite]/[dept]/[[...rest]]",
				params: { specialite: payload.listingSlug, dept: page.department.slug, rest: undefined },
			},
		});
	}
	if (
		payload.listingSlug &&
		page.department &&
		page.commune &&
		page.listings.commune &&
		!isDepartmentCity(payload.country, page.commune.code)
	) {
		trail.push({
			label: placeName(page.commune, locale),
			href: {
				pathname: "/[specialite]/[dept]/[[...rest]]",
				params: {
					specialite: payload.listingSlug,
					dept: page.department.slug,
					rest: [page.commune.slug],
				},
			},
		});
	}
	trail.push({ label: name, href });

	const establishmentUrl = (slug: string) =>
		absoluteUrl({ pathname: "/etablissement/[slug]", params: { slug } }, locale);

	return (
		<PublicPage locale={locale} href={href}>
			<JsonLd
				data={graph([
					webPageNode({
						url,
						origin: siteOrigin(),
						name,
						language: CONTENT_LANGUAGES[locale],
						hasBreadcrumb: true,
						mainEntity: practitionerSubjectId(url, payload.professionCode),
						dateModified: page.updatedAt,
					}),
					breadcrumbNode(url, await trailEntries(locale, trail)),
					...practitionerNodes({
						url,
						professionCode: payload.professionCode,
						rpps: payload.nationalId,
						idScheme: payload.idScheme,
						country: payload.country,
						name,
						givenName: payload.firstName,
						familyName: payload.lastName,
						honorificPrefix: labels.title(payload.titleCode),
						occupation: listingLabel,
						listingSlug: payload.listingSlug,
						languages: content.languages,
						photoUrl: content.photoUrl,
						website: content.website,
						places: shown.map((site) => ({
							siteId: site.site.id,
							practiceKind: site.practiceKind,
							// As printed on the place's card: a LocalBusiness needs a name.
							name: site.name ?? labels.practiceKind(site.practiceKind),
							addressLine: marketLabel(site.site.addressLine, payload.country),
							addressComplement: marketLabel(site.site.addressComplement, payload.country),
							postcode: site.site.postcode,
							// The town the address writes, as printed above it: its own where the page carries
							// one (a post town, `Kirkenes`), else its place's.
							placeName:
								ownTown(site.site, payload.country) ??
								localityOf(site.site.placeName, payload.country),
							country: payload.country,
							coordinates: site.coordinates,
							phone: site.phone?.e164 ?? null,
							establishmentUrl: site.establishment
								? establishmentUrl(site.establishment.slug)
								: null,
							// A practitioner's hours at an establishment are not the establishment's own.
							openingHours:
								schedule && !site.establishment
									? openingHoursInput(schedule, site.site.id)
									: undefined,
						})),
						bookingUrl: page.booking.open ? `${url}?rdv=1` : null,
					}),
				])}
			/>
			{/*
			 * One ground, one column. Patients first, in reading order on every screen: the stamp,
			 * the next step (book or call: the page's one contained block), the places of practice,
			 * the facts and their sources, then what concerns the practitioner. From 1024 px the
			 * next step is held in the side column while the rest scrolls beside it.
			 */}
			<PageFrame
				trail={<Trail locale={locale} items={trail} />}
				head={
					<PractitionerHeader
						name={name}
						profession={listingLabel}
						rpps={stampCode}
						rppsLabel={identifierLabel}
						status={status}
						statusLabel={tP(`status.${status}`)}
						statusNote={statusNote}
						headline={content.headline}
						address={sites[0]?.addressLines.join(", ")}
						photo={
							content.photoUrl ? { src: content.photoUrl, alt: t("photoAlt", { name }) } : null
						}
					/>
				}
			>
				{schedule ? (
					<AbsenceNotice
						absences={schedule.absences}
						places={sites.map((site) => ({
							siteId: site.site.id,
							name: site.name ?? labels.practiceKind(site.practiceKind) ?? t("unnamedPlace"),
						}))}
						closes={listsPractices(payload.country) || institution}
						country={payload.country}
						locale={locale}
					/>
				) : null}
				<AnnouncementBanner
					announcements={announcements.filter((item) => item.kind === "urgent")}
					reportHref={reportHref}
				/>
				<div className="grid gap-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-x-16 lg:gap-y-16">
					<div className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
						<div className="lg:sticky lg:top-8">
							<NextStepCard
								plan={plan}
								locale={locale}
								booking={page.booking}
								practitionerId={page.practitionerId}
								practitionerName={name}
								institution={institution}
							/>
						</div>
					</div>
					<div className={`${rhythm.sections} lg:col-start-1 lg:row-start-1`}>
						<AnnouncementsSection
							announcements={announcements.filter((item) => item.kind !== "urgent")}
							headingId="announcements-heading"
							reportHref={reportHref}
							headingClassName={sectionTitle}
						/>
						<PresentationSection bio={content.bio} headingId="presentation-heading" />
						<section aria-labelledby="sites-heading" className={rhythm.blocks}>
							<h2 id="sites-heading" className={sectionTitle}>
								{institution ? t("croatianFacts.sitesHeading") : tP("sitesHeading")}
							</h2>
							{shown.map((site, index) => (
								<PlaceCard
									key={site.site.id}
									site={site}
									locale={locale}
									showMap={index === 0}
									labels={{
										kind: institution ? null : labels.practiceKind(site.practiceKind),
										mode: institution ? null : labels.mode(site.modeCode),
									}}
									premises={institution}
									hours={
										ownerStatesHours(site.practiceKind)
											? (schedule?.hours.find((item) => item.siteId === site.site.id) ?? null)
											: undefined
									}
									closes={listsPractices(payload.country) || institution}
									newPatients={schedule?.newPatients.find((item) => item.siteId === site.site.id)}
									listingSlug={payload.listingSlug}
									slovenian={
										slovenian
											? slovenianActivitiesAt(payload.activities, site.site.id, slovenianDates)
											: undefined
									}
								/>
							))}
							{otherPlaces.length > 0 ? (
								<div className={rhythm.group}>
									<h3 id="other-sites-heading" className="type-subtitle text-ink">
										{tP("otherSites", { count: sites.length - shown.length })}
									</h3>
									<LinkColumns
										items={otherPlaces}
										count={(value) => format.number(value)}
										columns={3}
									/>
								</div>
							) : null}
							{structures.length > 0 ? (
								<p className="text-body text-ink">
									{t("structures")}{" "}
									{structures.map((structure, index) => (
										<span key={structure.id}>
											{index > 0 ? ", " : null}
											<TextLink
												href={getPathname({
													href: {
														pathname: "/etablissement/[slug]",
														params: { slug: structure.slug },
													},
													locale,
												})}
											>
												{structure.name}
											</TextLink>
										</span>
									))}
								</p>
							) : null}
						</section>
						{/* A pharmacy on a rota: its duties over the coming week (Cyprus). */}
						{isDutyPharmacy(payload.country, payload.professionCode) ? (
							<PharmacyDuty
								locale={locale}
								country={payload.country}
								practitionerId={page.practitionerId}
								department={page.department}
								commune={page.commune}
							/>
						) : null}
						{/* A pharmacy where no rota is read: who to ask which pharmacy is on duty there. */}
						{payload.listingSlug &&
						isDutyListing(payload.country, payload.listingSlug) &&
						page.department &&
						dutyPlaceLevel(payload.country, page.department.code) === "guide" ? (
							<DutyLink locale={locale} department={page.department} commune={page.commune} />
						) : null}
						<ProfessionSection
							page={page}
							locale={locale}
							professionLabel={professionLabel}
							listingLabel={listingLabel}
							specialty={specialty}
							identifier={identifier}
							hoursWithPlaces={shown.some((site) => ownerStatesHours(site.practiceKind))}
						/>
						<PracticalSection
							content={content}
							headingId="practical-heading"
							externalLabel={tSite("externalLink")}
						/>
						{/* Austria's sources publish no fees, sectors or Carte Vitale facts. */}
						{showsBillingFacts(locale) ? (
							<FeesSection
								content={content}
								headingId="fees-heading"
								externalLabel={tSite("externalLink")}
								sectors={professionFees(locale, payload.professionCode)}
								agreement={showsAgreementFacts(locale, payload.professionCode)}
							/>
						) : null}
						{/*
						 * A source its publisher dates behind the import (Germany's directory of
						 * hospitals, the FOPH's 2023 figures) prints that date, and the import's day is
						 * the day the page retrieved it, never the data's own (#287).
						 */}
						<ProvenanceNote
							locale={locale}
							sourceLabel={tP("source.label")}
							source={factSources.join("; ")}
							updatedLabel={sourceDates ? tP("source.retrieved") : tP("source.updated")}
							updatedAt={page.updatedAt}
							checkedLabel={tP("source.checked")}
							checkedAt={checkedAt}
							sourceDatesLabel={tInstitutional("sourceDates.label")}
							sourceDates={sourceDates}
						/>
					</div>
					<aside aria-label={t("asideLabel")} className="lg:col-start-1 lg:row-start-2">
						<OwnerCard
							locale={locale}
							claimed={claimed}
							rpps={identifier}
							slug={page.slug}
							practitionerId={page.practitionerId}
						/>
					</aside>
				</div>

				<div className="grid gap-12 md:grid-cols-2 lg:gap-16">
					{page.commune ? (
						<LinkRows
							id="ring-heading"
							heading={t(institution ? "croatianFacts.ringHeading" : "ring.heading", {
								occupation: inSentence(
									labels.listing(payload.listingSlug, gender) ?? listingLabel,
									locale,
								),
								...placeText(placeName(page.commune, locale), locale),
							})}
							items={page.neighbours.map((neighbour) => ({
								key: neighbour.id,
								label: labels.personName(neighbour),
								href: getPathname({
									href: { pathname: "/praticien/[slug]", params: { slug: neighbour.slug } },
									locale,
								}),
							}))}
						/>
					) : null}
					{/* The guides are French and written for France. */}
					{marketOf(locale) === "FR" ? (
						<LinkRows
							id="related-guides-heading"
							heading={tGuides("relatedHeading")}
							items={relatedGuides([
								payload.listingSlug,
								professionSlugOf(payload.professionCode),
							]).map((guide) => ({
								key: guide.slug,
								label: guide.shortTitle ?? guide.title,
								lang: locale === "fr" ? undefined : "fr",
								href: getPathname({
									href: { pathname: "/guides/[slug]", params: { slug: guide.slug } },
									locale,
								}),
							}))}
						/>
					) : null}
				</div>
			</PageFrame>
		</PublicPage>
	);
}
