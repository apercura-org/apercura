import { hasNewPatientAlerts } from "@apercura/core/new-patient-alerts";
import { getTranslations } from "next-intl/server";
import { getPathname } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { standaloneLink } from "~/lib/rhythm";
import { newPatientAlertsOffered } from "~/server/new-patient-alerts/config";
import { isAlertPlace } from "~/server/new-patient-alerts/places";

/**
 * The way from a public page to the form of the alerts: a plain link with what the page already
 * knows, so the page loads no form. Nothing where the alerts are off, for a kind of care whose
 * practitioners state nothing, or around a place too wide for a distance to mean something.
 */
export async function NewPatientAlertLink({
	locale,
	listingSlug,
	place,
}: {
	locale: Locale;
	listingSlug: string | null;
	place: { id: number; kind: string; code: string } | null;
}) {
	if (!listingSlug || !place || !newPatientAlertsOffered(locale)) return null;
	if (!hasNewPatientAlerts(listingSlug) || !isAlertPlace(place)) return null;
	const t = await getTranslations({ locale, namespace: "NewPatientAlerts" });
	// A plain link: nothing is prefetched for a form few people open.
	return (
		<a
			href={getPathname({
				href: {
					pathname: "/alerte-nouveaux-patients",
					query: { specialite: listingSlug, lieu: String(place.id) },
				},
				locale,
			})}
			className={`link ${standaloneLink} text-meta font-semibold`}
			rel="nofollow"
		>
			{t("link")}
		</a>
	);
}
