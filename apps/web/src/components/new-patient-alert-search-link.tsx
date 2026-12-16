import type { SearchQuery } from "@apercura/core";
import type { Locale } from "~/i18n/routing";
import { resolveListing } from "~/lib/listing-index";
import { newPatientAlertsOffered } from "~/server/new-patient-alerts/config";
import { placesOfQuery } from "~/server/search-redirect";
import { NewPatientAlertLink } from "./new-patient-alert-link";

/** The way to the alerts from a search, when it names one kind of care and one place. */
export async function NewPatientAlertSearchLink({
	locale,
	query,
}: {
	locale: Locale;
	query: SearchQuery;
}) {
	if (!newPatientAlertsOffered(locale)) return null;
	const listingSlug = resolveListing(query.who, "FR");
	if (!listingSlug) return null;
	const { places } = await placesOfQuery("FR", query);
	const [place] = places;
	if (!place || places.length > 1) return null;
	return <NewPatientAlertLink locale={locale} listingSlug={listingSlug} place={place} />;
}
