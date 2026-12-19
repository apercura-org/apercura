import { hasOpeningHours } from "@apercura/core/schedule";
import { getTranslations } from "next-intl/server";
import { CALENDAR_PARAM, PANEL_PARAM } from "~/components/booking/preselection";
import { PracticalSection, PresentationSection } from "~/components/owner-sections";
import { NextDays } from "~/components/practitioner/next-days";
import { OpeningHours } from "~/components/practitioner/opening-hours";
import { TextLink } from "~/components/text-link";
import { getPathname, Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { genderOf, type TaxonomyLabels } from "~/lib/labels";
import { rhythm, sectionTitle, standaloneLink } from "~/lib/rhythm";
import { civilDateText } from "~/lib/schedule-text";
import { slotParts } from "~/lib/slot-format";
import type { EstablishmentPage, StructureStatements } from "~/server/queries/establishment";
import type { PlaceHours } from "~/server/schedule/read";

/*
 * What a structure states on the page it manages (FEATURE_STRUCTURES). The register's facts stay
 * above, with their own source: these say who states them, and when.
 */

/** The presentation, the opening hours and the practical facts, then who states them and when. */
export async function StructureSection({
	structure,
	hours,
	locale,
}: {
	structure: StructureStatements;
	hours: PlaceHours | null;
	locale: Locale;
}) {
	const open = hours && (hasOpeningHours(hours.week) || hours.byAppointmentOnly || hours.note);
	const { bio, languages, website, accessibility } = structure;
	const access = Object.values(accessibility ?? {}).some(Boolean);
	// Claimed, and nothing stated yet: there is nothing to date.
	if (!open && !bio && languages.length === 0 && !website && !access) return null;
	const t = await getTranslations({ locale, namespace: "Establishment.structure" });
	const tSite = await getTranslations({ locale, namespace: "Site" });
	const tP = await getTranslations({ locale, namespace: "Practitioner" });
	const tSchedule = await getTranslations({ locale, namespace: "Schedule" });
	return (
		<div className={rhythm.blocks}>
			<PresentationSection bio={bio} headingId="structure-presentation" />
			{open ? (
				<section aria-labelledby="structure-hours" className={rhythm.section}>
					<h2 id="structure-hours" className={sectionTitle}>
						{tP("fields.hours")}
					</h2>
					<div className="max-w-md text-body text-ink">
						<OpeningHours hours={hours} locale={locale} />
					</div>
					{hasOpeningHours(hours.week) ? (
						<div className="flex max-w-md flex-col gap-2 text-body text-ink">
							<h3 className="type-subtitle text-ink">{tSchedule("nextDays")}</h3>
							<NextDays hours={hours} closes locale={locale} />
						</div>
					) : null}
				</section>
			) : null}
			<PracticalSection
				content={structure}
				headingId="structure-practical"
				externalLabel={tSite("externalLink")}
			/>
			<p className="text-meta text-ink-muted">
				{t("statedOn", { date: civilDateText(structure.statedOn, locale) })}
			</p>
		</div>
	);
}

/**
 * The professionals the structure states, who each agreed: the link to their own page, and to
 * their own booking panel when they take online bookings, with the next free start of the agenda
 * the structure runs for them. Nothing is booked here.
 */
export async function StructureProfessionals({
	professionals,
	labels,
	locale,
}: {
	professionals: StructureStatements["professionals"];
	labels: TaxonomyLabels;
	locale: Locale;
}) {
	const t = await getTranslations({ locale, namespace: "Establishment.structure" });
	const tAgendas = await getTranslations({ locale, namespace: "StructureAgendas.public" });
	return (
		<ul className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
			{professionals.map((item) => {
				const name = labels.personName(item);
				const page = { pathname: "/praticien/[slug]", params: { slug: item.slug } } as const;
				return (
					<li key={item.id} className="flex flex-col">
						<Link href={page} className={`link ${standaloneLink} text-body`}>
							{name}
						</Link>
						<span className="text-meta text-ink-muted">
							{labels.occupation(item.listingSlug, genderOf(item.civilityCode))}
						</span>
						{item.here?.nextFreeAt ? (
							<span className="text-meta text-ink">
								{tAgendas("nextFree", slotOf(item.here.nextFreeAt, item.here.timeZone, locale))}
							</span>
						) : null}
						{item.bookable ? (
							<Link
								// Their agenda here when the structure runs it, whatever other place they have.
								href={{
									...page,
									query: item.here
										? { [PANEL_PARAM]: "1", [CALENDAR_PARAM]: item.here.calendarId }
										: { [PANEL_PARAM]: "1" },
								}}
								className={`link ${standaloneLink} text-body font-semibold`}
							>
								{t("book")}
								<span className="sr-only"> ({name})</span>
							</Link>
						) : null}
					</li>
				);
			})}
		</ul>
	);
}

/** A start as the booking panel writes it, in the place's time zone. */
function slotOf(startsAt: string, timeZone: string, locale: Locale) {
	const { dayLabel, time } = slotParts(Date.parse(startsAt), timeZone, locale);
	return { day: dayLabel, time };
}

/** Who manages the page, or how the structure's person in charge claims it. */
export async function StructureClaimLine({
	page,
	locale,
}: {
	page: Pick<EstablishmentPage, "finessEt" | "structure">;
	locale: Locale;
}) {
	const t = await getTranslations({ locale, namespace: "Establishment.structure" });
	return (
		<p className="max-w-[65ch] text-body text-ink">
			{page.structure
				? t("managed")
				: t.rich("claim", {
						link: (chunks) => (
							<TextLink
								href={getPathname({
									href: { pathname: "/pro/revendiquer", query: { finess: page.finessEt } },
									locale,
								})}
							>
								{chunks}
							</TextLink>
						),
					})}
		</p>
	);
}
