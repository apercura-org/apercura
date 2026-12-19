import "server-only";

import {
	declaredSpecialties,
	feesStated,
	isHrDerivedScheme,
	withoutTrunkZero,
} from "@apercura/core";
import { isDutyPharmacy } from "@apercura/core/duty";
import { hasOpeningHours } from "@apercura/core/schedule";
import { isProtectedTitle } from "@apercura/core/taxonomy";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { factSourcesOf, pageSourcesOf } from "~/components/practitioner/sources";
import { type Locale, marketOf } from "~/i18n/locales";
import { croatianSourceDates } from "~/lib/croatian-wording";
import { establishmentKindOf, establishmentSourceKey } from "~/lib/establishment-page-facts";
import { euphonic } from "~/lib/euphony";
import { genderOf, getTaxonomyLabels } from "~/lib/labels";
import { sourcesCheckedAt } from "~/lib/legal/checked";
import { professionFees, showsAgreementFacts, showsBillingFacts } from "~/lib/market";
import { ownerContentOf } from "~/lib/owner-content";
import { displayId, registerCode } from "~/lib/practitioner-key";
import { isInstitutionPage, pageSites, professionKindSlugOf } from "~/lib/practitioner-page-facts";
import { addressLines, formatPhone, PLACES_SHOWN } from "~/lib/practitioner-view";
import { absoluteUrl } from "~/lib/site-url";
import { getPharmacyDuty } from "~/server/queries/duty";
import type { EstablishmentPage } from "~/server/queries/establishment";
import type { PractitionerPage } from "~/server/queries/practitioner";
import { getPractitionerSchedule } from "~/server/queries/schedule";
import type { PractitionerSchedule } from "~/server/schedule/read";
import { LANGUAGES, MARKETS, pageLocaleFor, textLocaleFor } from "../locale";
import { readableEstablishmentPage, readablePractitionerPage } from "../pages";
import { ok, ToolFailure } from "../result";
import { type PageRef, pageRefOfSlug, pageRefOfUrl } from "../urls";
import { dutyNotice } from "./duty-texts";

export const getPageInput = z.object({
	url: z
		.string()
		.max(500)
		.optional()
		.describe(
			"The page's address on apercura.org, as search_care returns it (https://apercura.org/fr/praticien/…).",
		),
	market: z
		.enum(MARKETS)
		.optional()
		.describe("With slug, instead of url: the market of the page (ISO 3166-1 alpha-2)."),
	slug: z
		.string()
		.max(200)
		.optional()
		.describe("With market, instead of url: the last segment of the page's address."),
	language: z
		.enum(LANGUAGES)
		.optional()
		.describe(
			"Language of the answer (ISO 639-1). The page's own language when the market has no page in it.",
		),
});

export type GetPageInput = z.infer<typeof getPageInput>;

const INVALID_REF =
	"Give the page's address on apercura.org (url), or its market and slug. Only practitioner, facility and establishment pages can be read.";

/** The page an input names, in the locale of the answer. */
export function pageRefOf(input: GetPageInput): PageRef {
	const ref = input.url
		? pageRefOfUrl(input.url)
		: input.market && input.slug
			? pageRefOfSlug(input.slug, pageLocaleFor(input.market, input.language))
			: null;
	if (!ref) throw new ToolFailure("INVALID_INPUT", INVALID_REF);
	// A language asked moves the page to its market's locale in that language, where there is one.
	return input.language && input.url
		? { ...ref, locale: pageLocaleFor(marketOf(ref.locale), input.language) }
		: ref;
}

function phoneOf(stored: string | null | undefined) {
	return stored ? { display: formatPhone(stored), e164: withoutTrunkZero(stored) } : null;
}

/**
 * The hours the page's owner states for a place, by ISO weekday (a day left out is closed; a
 * range's `kind` left out is by appointment at the place), then the next 14 days by date as the
 * page prints them: each day's status, its ranges, the public holiday, the note of special hours
 * and the locum, whose page is linked while it is online.
 */
function hoursOf(schedule: PractitionerSchedule | null, siteId: number, locale: Locale) {
	const hours = schedule?.hours.find((item) => item.siteId === siteId);
	return hours
		? {
				week: hours.week,
				byAppointmentOnly: hours.byAppointmentOnly,
				closesOnHolidays: hours.closesOnHolidays,
				note: hours.note,
				nextDays: hasOpeningHours(hours.week)
					? hours.days.map((day) => ({
							date: day.date,
							status: day.status,
							ranges: day.ranges,
							publicHoliday: day.holiday,
							note: day.status === "exception" ? day.note : null,
							locum: day.locum
								? {
										name: day.locum.name,
										url: day.locum.slug
											? absoluteUrl(
													{ pathname: "/praticien/[slug]", params: { slug: day.locum.slug } },
													locale,
												)
											: null,
									}
								: null,
						}))
					: [],
			}
		: null;
}

/** Whether the owner takes new patients at a place, with the day they last said so. */
function newPatientsOf(schedule: PractitionerSchedule | null, siteId: number) {
	const statement = schedule?.newPatients.find((item) => item.siteId === siteId);
	return statement
		? {
				status: statement.status,
				asFamilyDoctor: statement.asFamilyDoctor,
				statedOn: statement.statedOn,
			}
		: null;
}

/**
 * A practitioner's or facility's page as its public page prints it: the same places (a phone its
 * owner hid left out), facts, fees where the market prints fees, booking state and sources.
 */
export async function describePractitioner(
	page: PractitionerPage,
	locale: Locale,
	textLocale: Locale,
) {
	const t = euphonic(await getTranslations({ locale, namespace: "PractitionerPage" }), locale);
	const tP = await getTranslations({ locale, namespace: "Practitioner" });
	const tProfile = await getTranslations({ locale, namespace: "Profile" });
	const tInstitutional = await getTranslations({ locale, namespace: "Institutional" });
	const labels = await getTaxonomyLabels(locale);
	const { payload } = page;
	const market = marketOf(locale);
	const institution = isInstitutionPage(payload);
	const gender = genderOf(payload.civilityCode);
	const name = labels.personName(payload);
	// The photo is not given out: the URL of an image is not a fact of the page.
	const content = ownerContentOf(payload, () => "");
	const professionLabel =
		labels.profession(professionKindSlugOf(payload.professionCode), gender) ??
		t("unknownProfession");
	const listingLabel =
		labels.occupation(payload.listingSlug, gender, payload.professionCode) ?? professionLabel;
	const sites = pageSites(payload, { showPhone: content.showPhone, name });
	const shown = sites.slice(0, PLACES_SHOWN);
	const url = absoluteUrl({ pathname: "/praticien/[slug]", params: { slug: page.slug } }, locale);
	const billing = showsBillingFacts(locale);
	// No agreement facts for the professions no Ameli code matches (osteopaths, dietitians…).
	const agreement = showsAgreementFacts(locale, payload.professionCode);
	const { sources, sourceDates: registryDates, croatianDates } = await pageSourcesOf(page, locale);
	const sourceDates =
		payload.country === "HR"
			? croatianSourceDates(
					tInstitutional,
					locale,
					payload.activities.map((activity) => activity.source),
					croatianDates,
				)
			: registryDates;
	const factSources = factSourcesOf({
		sources,
		billing: agreement
			? content.billing.source === "owner"
				? t("fees.sourceOwner")
				: t("fees.source")
			: null,
		sites,
		texts: { registry: tP("source.name"), address: t("addressSource"), phone: t("phoneSource") },
	});
	const sectors = professionFees(locale, payload.professionCode);
	const fees = feesStated(content.fees) ? content.fees : null;
	const duty = isDutyPharmacy(payload.country, payload.professionCode)
		? await getPharmacyDuty(payload.country, page.practitionerId)
		: null;
	const schedule = await getPractitionerSchedule(payload);
	const firstPhone = shown.find((site) => site.phone)?.phone ?? null;

	return {
		kind: institution ? "institution" : "practitioner",
		market,
		url,
		name,
		profession: professionLabel,
		specialty: listingLabel === professionLabel ? null : listingLabel,
		// France's protected titles: not a health profession of the public health code, as the page
		// says under the profession.
		professionNotice:
			payload.country === "FR" && isProtectedTitle(payload.professionCode)
				? tP("protectedTitle", {
						kind: payload.professionCode === "93" ? "psychologist" : "other",
					})
				: null,
		// The specialties the practitioner declared, from their profession's closed list.
		declaredSpecialties:
			payload.country === "FR"
				? declaredSpecialties(payload.professionCode, payload.profile?.expertises).map((code) =>
						tProfile(`expertise.${code}`),
					)
				: [],
		identifier: {
			label: institution
				? isHrDerivedScheme(payload.idScheme)
					? t("croatianFacts.pageKey")
					: t("croatianFacts.code")
				: tP("rpps"),
			value: registerCode(payload) ?? displayId(payload),
		},
		claimedByOwner: payload.claimStatus === "claimed",
		headline: content.headline,
		presentation: content.bio,
		places: shown.map((site) => ({
			name: site.name,
			kind: institution ? null : labels.practiceKind(site.practiceKind),
			mode: institution ? null : labels.mode(site.modeCode),
			address: site.addressLines.join(", "),
			phone: site.phone
				? {
						display: site.phone.display,
						e164: site.phone.e164,
						switchboard: site.phone.switchboard,
					}
				: null,
			establishmentUrl: site.establishment
				? absoluteUrl(
						{ pathname: "/etablissement/[slug]", params: { slug: site.establishment.slug } },
						locale,
					)
				: null,
			openingHours: hoursOf(schedule, site.site.id, locale),
			newPatients: newPatientsOf(schedule, site.site.id),
		})),
		// Running or starting within 30 days, as the page announces them.
		absences: (schedule?.absences ?? []).map((absence) => ({
			place:
				absence.siteId === null
					? null
					: (sites.find((site) => site.site.id === absence.siteId)?.name ?? null),
			startsOn: absence.startsOn,
			endsOn: absence.endsOn,
			underWay: absence.phase === "running",
			note: absence.note,
		})),
		otherPlacesCount: sites.length - shown.length,
		languages: content.languages,
		website: content.website,
		accessibility: content.accessibility,
		fees: billing
			? {
					sector: agreement ? labels.billingSector(content.billing.sector, sectors) : null,
					optam:
						agreement && sectors
							? content.billing.optam
								? labels.optam(content.billing.optam)
								: content.billing.sector
									? t("fees.optamNo")
									: null
							: null,
					carteVitale: agreement ? content.billing.carteVitale : null,
					items: (fees?.items ?? []).map((item) => ({
						label: item.label,
						amount: item.amount,
						maxAmount: item.maxAmount ?? null,
						currency: "EUR",
					})),
					note: fees?.note ?? null,
					paymentMethods: content.paymentMethods.map((method) =>
						tProfile(`paymentMethods.${method}` as never),
					),
					source: !agreement
						? fees
							? t("fees.fromOwnerFees")
							: null
						: content.billing.source === "owner"
							? tProfile("fees.fromOwner")
							: content.billing.source === "ameli"
								? t("fees.fromAmeli")
								: t("fees.notMatched"),
				}
			: null,
		booking: page.booking.open
			? {
					online: true,
					nextFreeAt: page.booking.nextFreeAt,
					timeZone: page.booking.timeZone,
					bookingUrl: `${url}?rdv=1`,
					howTo:
						"Call list_appointment_slots with this page's url for the free times; the patient books on the website.",
				}
			: {
					online: false,
					phone: firstPhone ? { display: firstPhone.display, e164: firstPhone.e164 } : null,
				},
		onDuty: duty
			? {
					duties: duty.map((day) => ({
						day: day.day,
						opens: day.opens,
						closes: day.closes,
						overnight: day.overnight,
					})),
					notice: await dutyNotice(payload.country, textLocale),
				}
			: null,
		sources: factSources,
		sourceDates,
		updatedAt: page.updatedAt,
		sourcesCheckedAt: await sourcesCheckedAt(market),
	};
}

/** A French establishment's page, as it prints: its kind, address, phone and practitioners. */
export async function describeEstablishment(page: EstablishmentPage, locale: Locale) {
	const t = await getTranslations({ locale, namespace: "Establishment" });
	const labels = await getTaxonomyLabels(locale);
	const market = marketOf(locale);
	// Only the practitioners whose own page is indexed: those the server can read.
	const practitioners = page.practitioners.filter((practitioner) => practitioner.indexable);
	return {
		kind: "establishment",
		market,
		url: absoluteUrl({ pathname: "/etablissement/[slug]", params: { slug: page.slug } }, locale),
		name: page.name,
		establishmentKind: establishmentKindOf(page, labels),
		identifier: { label: t("finess"), value: page.finessEt },
		address: addressLines(page).join(", "),
		phone: phoneOf(page.phone),
		practitioners: practitioners.slice(0, 50).map((practitioner) => ({
			name: labels.personName(practitioner),
			profession: labels.listing(practitioner.listingSlug, genderOf(practitioner.civilityCode)),
			url: absoluteUrl(
				{ pathname: "/praticien/[slug]", params: { slug: practitioner.slug } },
				locale,
			),
		})),
		practitionerCount: practitioners.length,
		sources: [
			t(establishmentSourceKey(page)),
			...(page.phoneSource === "structure" ? [t("structure.stated")] : []),
		],
		updatedAt: page.updatedAt,
		sourcesCheckedAt: await sourcesCheckedAt(market),
	};
}

/** `get_page`: the public facts of one directory page. */
export async function getPage(input: GetPageInput) {
	const ref = pageRefOf(input);
	const market = marketOf(ref.locale);
	const textLocale = textLocaleFor(market, input.language);
	if (ref.kind === "establishment") {
		return ok(await describeEstablishment(await readableEstablishmentPage(ref), ref.locale));
	}
	return ok(
		await describePractitioner(await readablePractitionerPage(ref), ref.locale, textLocale),
	);
}
