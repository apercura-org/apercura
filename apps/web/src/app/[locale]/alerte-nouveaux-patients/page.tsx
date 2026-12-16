import { hasNewPatientAlerts } from "@apercura/core/new-patient-alerts";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ClientIsland } from "~/components/client-island";
import { NewPatientAlertForm } from "~/components/new-patient-alert-form";
import { PageFrame, PageSection } from "~/components/page-frame";
import { PublicPage } from "~/components/public-page";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { getTaxonomyLabels } from "~/lib/labels";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { placeLabel } from "~/lib/places";
import { standaloneLink } from "~/lib/rhythm";
import { getDb } from "~/server/db";
import { newPatientAlertsOffered } from "~/server/new-patient-alerts/config";
import { alertPlace } from "~/server/new-patient-alerts/places";
import { TRPCReactProvider } from "~/trpc/client";

export const instant = false;

type Props = PageProps<"/[locale]/alerte-nouveaux-patients">;

const PATH = "/alerte-nouveaux-patients";
/** The largest id a place can have: a larger number is no place, and no error of the database. */
const MAX_PLACE_ID = 2_147_483_647;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "NewPatientAlerts.page" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

/**
 * The form of the alerts about new patients, for the kind of care and the town of the page the
 * person comes from. Without them, it says where to start.
 */
async function Asking({ locale, searchParams }: { locale: Locale } & Pick<Props, "searchParams">) {
	const { specialite, lieu } = await searchParams;
	// After the request is read: the flag is the running server's, not the build's.
	if (!newPatientAlertsOffered(locale)) notFound();
	const t = await getTranslations({ locale, namespace: "NewPatientAlerts.page" });
	const listingSlug =
		typeof specialite === "string" && hasNewPatientAlerts(specialite) ? specialite : null;
	const placeId = typeof lieu === "string" && /^\d{1,10}$/.test(lieu) ? Number(lieu) : 0;
	const place =
		listingSlug && placeId >= 1 && placeId <= MAX_PLACE_ID
			? await alertPlace(getDb(), placeId)
			: null;
	if (!listingSlug || !place) {
		return (
			<PublicPage locale={locale} href={PATH}>
				<PageFrame title={t("title")} lead={t("startBody")}>
					<p>
						<Link href="/recherche" className={`link ${standaloneLink} font-semibold`}>
							{t("startLink")}
						</Link>
					</p>
				</PageFrame>
			</PublicPage>
		);
	}
	const labels = await getTaxonomyLabels(locale);
	return (
		<PublicPage
			locale={locale}
			href={{ pathname: PATH, query: { specialite: listingSlug, lieu: String(placeId) } }}
		>
			<PageFrame
				title={t("title")}
				lead={t("asked", {
					listing: labels.listing(listingSlug) ?? listingSlug,
					place: placeLabel(place, "FR", locale),
				})}
			>
				<PageSection id="form-heading" title={t("formHeading")}>
					{/* /theme.js marks the document `data-js`: without it, the form could do nothing. */}
					<p className="max-w-[65ch] text-body text-ink [html[data-js]_&]:hidden">
						{t("noScript")}
					</p>
					<div className="hidden [html[data-js]_&]:block">
						<ClientIsland
							locale={locale}
							namespaces={["NewPatientAlerts.form", "booking.panel.altcha"]}
						>
							<TRPCReactProvider>
								<NewPatientAlertForm listingSlug={listingSlug} placeId={placeId} />
							</TRPCReactProvider>
						</ClientIsland>
					</div>
				</PageSection>
				<PageSection id="how-heading" title={t("howHeading")}>
					<ul className="flex max-w-[65ch] list-disc flex-col gap-2 ps-6 text-body text-ink">
						{(["statement", "order", "frequency", "end"] as const).map((point) => (
							<li key={point}>{t(`how.${point}`)}</li>
						))}
					</ul>
				</PageSection>
			</PageFrame>
		</PublicPage>
	);
}

export default async function NewPatientAlertPage({ params, searchParams }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	const t = await getTranslations({ locale, namespace: "NewPatientAlerts.page" });
	return (
		<Suspense
			fallback={
				<PublicPage locale={locale} href={PATH}>
					<PageFrame title={t("title")} lead={t("loading")}>
						{null}
					</PageFrame>
				</PublicPage>
			}
		>
			<Asking locale={locale} searchParams={searchParams} />
		</Suspense>
	);
}
