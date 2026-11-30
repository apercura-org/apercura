import { countryAdapter } from "@apercura/core/country";
import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { messagesFor } from "./catalogs";
import { marketOf } from "./locales";
import { routing } from "./routing";

export default getRequestConfig(async ({ requestLocale }) => {
	const requested = await requestLocale;
	const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
	return {
		locale,
		// English is the source catalog and the fallback for keys missing in other locales.
		messages: messagesFor(locale),
		// Dates and times in the market's own zone (Europe/Paris under /fr, Europe/Dublin under /ie),
		// whatever the zone of the server; the client providers inherit it, so the browser formats
		// them as the server did (#242).
		timeZone: countryAdapter(marketOf(locale)).defaultTimeZone,
	};
});
