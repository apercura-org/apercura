import { hasOpeningHours } from "@apercura/core/schedule";
import { Fact, FactList, MapView, PhoneIcon, Place } from "@apercura/ui";
import { getFormatter, getTranslations } from "next-intl/server";
import { NewPatientAlertLink } from "~/components/new-patient-alert-link";
import { NewPatientsStatement } from "~/components/new-patients";
import { TextLink } from "~/components/text-link";
import { clientEnv } from "~/env";
import { marketOf } from "~/i18n/locales";
import { getPathname } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { getMapStrings } from "~/lib/map-strings";
import { listsPractices } from "~/lib/markets";
import type { SiteView } from "~/lib/practitioner-view";
import { standaloneLink } from "~/lib/rhythm";
import type { SlovenianActivity } from "~/lib/slovenian-practice";
import type { PlaceHours, PlaceNewPatients } from "~/server/schedule/read";
import { NextDays } from "./next-days";
import { OpeningHours } from "./opening-hours";

/**
 * One place of practice: its name and address, its type, its phone (a `tel:` link), the
 * establishment it belongs to, one "Directions" menu, and a small map under the first one.
 */
export async function PlaceCard({
	site,
	locale,
	showMap,
	labels,
	slovenian,
	premises,
	hours,
	closes = false,
	newPatients,
	listingSlug,
}: {
	site: SiteView;
	locale: Locale;
	showMap: boolean;
	labels: { kind: string | null; mode: string | null };
	/** A Slovenian practice's activities, each with whether the doctor takes new patients there. */
	slovenian?: SlovenianActivity[];
	/** The page's own premises (a Croatian institution's location): no type of practice to tell apart. */
	premises?: boolean;
	/**
	 * The hours the owner of a claimed page states here; null when they state none, undefined on a
	 * page that says nothing of them.
	 */
	hours?: PlaceHours | null;
	/** A practice's or a facility's page: its days of absence read closed, a person is away. */
	closes?: boolean;
	/** Whether the owner takes new patients here, while their statement is recent. */
	newPatients?: PlaceNewPatients;
	/** The listing the practitioner is in: who else nearby may take new patients. */
	listingSlug?: string | null;
}) {
	const t = await getTranslations({ locale, namespace: "PractitionerPage" });
	const tP = await getTranslations({ locale, namespace: "Practitioner" });
	const tSite = await getTranslations({ locale, namespace: "Site" });
	const tSchedule = await getTranslations({ locale, namespace: "Schedule" });
	const mapStrings = showMap ? await getMapStrings(locale) : undefined;
	const name = site.name ?? labels.kind ?? t("unnamedPlace");
	return (
		<Place
			name={name}
			address={site.addressLines}
			directions={
				site.coordinates
					? {
							coordinates: site.coordinates,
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
				showMap && site.coordinates ? (
					<MapView
						className="h-48 sm:h-56"
						center={site.coordinates}
						styleUrl={clientEnv.NEXT_PUBLIC_MAP_STYLE_URL}
						label={tP("mapLabel", { place: name })}
						markerLabel={tP("mapPin", { place: name })}
						strings={mapStrings}
						fallback={
							<p className="bg-paper/90 p-2 text-meta text-ink">{site.addressLines.join(", ")}</p>
						}
					/>
				) : null
			}
		>
			<FactList missing={(fields) => tP("notProvidedList", { fields })}>
				{slovenian ? <SlovenianActivities activities={slovenian} locale={locale} /> : null}
				{newPatients ? (
					<Fact
						label={tSchedule("newPatients.label")}
						value={
							<>
								<NewPatientsStatement locale={locale} statement={newPatients} />
								{newPatients.status !== "open" && site.site.placeId ? (
									<span className="block">
										<NewPatientAlertLink
											locale={locale}
											listingSlug={listingSlug ?? null}
											// A French address is in a town, never in a department alone.
											place={{ id: site.site.placeId, kind: "commune", code: "" }}
										/>
									</span>
								) : null}
							</>
						}
					/>
				) : null}
				{/* A UK practice's or Czech facility's addresses are its own premises: no type to tell apart. */}
				{listsPractices(marketOf(locale)) || slovenian || premises ? null : (
					<Fact
						label={t("practiceType")}
						value={[labels.kind, labels.mode].filter(Boolean).join(" · ")}
					/>
				)}
				<Fact
					label={tP("fields.phone")}
					value={
						site.phone ? (
							<TextLink href={`tel:${site.phone.e164}`} className={`${standaloneLink} tabular`}>
								<PhoneIcon className="me-2 inline size-[1.1em] align-[-0.15em]" />
								{site.phone.switchboard
									? t("switchboard", { phone: site.phone.display })
									: site.phone.display}
							</TextLink>
						) : null
					}
				/>
				{site.establishment ? (
					<Fact
						label={t("establishment")}
						value={
							<TextLink
								href={getPathname({
									href: {
										pathname: "/etablissement/[slug]",
										params: { slug: site.establishment.slug },
									},
									locale,
								})}
							>
								{site.establishment.name}
							</TextLink>
						}
					/>
				) : null}
				{hours === undefined ? null : (
					<Fact
						label={tP("fields.hours")}
						value={hours ? <OpeningHours hours={hours} locale={locale} /> : null}
					/>
				)}
				{hours && hasOpeningHours(hours.week) ? (
					<Fact
						label={tSchedule("nextDays")}
						value={<NextDays hours={hours} closes={closes} locale={locale} />}
					/>
				) : null}
			</FactList>
		</Place>
	);
}

/**
 * A Slovenian practice's activities, each with whether the doctor still takes new patients there,
 * as the health insurer's list of that day says ("Takes new patients", "ZZZS list of 26 November
 * 2026 · Source: ZZZS, CC BY 4.0"): the practice confirms it when a patient chooses the doctor.
 */
async function SlovenianActivities({
	activities,
	locale,
}: {
	activities: readonly SlovenianActivity[];
	locale: Locale;
}) {
	const t = await getTranslations({ locale, namespace: "PractitionerPage" });
	const format = await getFormatter({ locale });
	return (
		<>
			{activities.map((activity, index) => (
				<Fact
					key={`${activity.kind}-${activity.acceptance}`}
					label={t("slovenia.activity", { kind: activity.kind })}
					value={
						<>
							<span className="font-semibold">
								{t(
									activity.acceptance === "accepting"
										? "slovenia.accepts"
										: activity.acceptance === "closed"
											? "slovenia.closed"
											: "slovenia.unknown",
								)}
							</span>
							<span className="mt-1 block text-meta text-ink-muted">
								{activity.asOf
									? `${t("slovenia.asOf", {
											date: format.dateTime(new Date(`${activity.asOf}T12:00:00Z`), {
												dateStyle: "long",
											}),
										})} · ${t("slovenia.source")}`
									: t("slovenia.source")}
							</span>
							{/* Once, under the last activity: a `<dl>` holds rows only. */}
							{index === activities.length - 1 ? (
								<span className="mt-2 block text-meta text-ink-muted">{t("slovenia.note")}</span>
							) : null}
						</>
					}
				/>
			))}
		</>
	);
}
