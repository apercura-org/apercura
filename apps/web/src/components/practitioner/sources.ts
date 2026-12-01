import { countryAdapter } from "@apercura/core/country";
import { getTranslations } from "next-intl/server";
import { CATALOG_LANGUAGES } from "~/i18n/locales";
import type { Locale } from "~/i18n/routing";
import { italianSourceDate, openDataSourcesOf, pageRegistryIds } from "~/lib/market";
import { sourceDatesLine } from "~/lib/source-dates";
import { swissFacilityFacts } from "~/lib/swiss-facility";
import type { PractitionerPage } from "~/server/queries/practitioner";
import { getImportStatus } from "~/server/queries/registry";

/**
 * Where a page's facts come from: each open-data source with its attribution, and the dates of
 * Slovenia's lists (and Croatia's, which date its credit line). Open licences (CC BY 4.0, OGL) require each source's attribution, word for
 * word; Spain's Ministry of Health asks for the date of its data: the last Spanish import's;
 * Italy's is cited with the date of its list's data; Geneva's SITG with the day of the last
 * Swiss import; RPWDL with the time its report was produced and the time it was obtained.
 *
 * `sourceDates` says how old the page's own sources are where their publishers date them behind
 * the import (`RegistrySource.asOf`: Germany's directory of hospitals describes the 31st of
 * December 2024, the FOPH's figures 2023): a page never passes the import's day off as its
 * data's (#287). Null when none of its sources is dated.
 */
export async function pageSourcesOf(page: PractitionerPage, locale: Locale) {
	const { payload } = page;
	const country = payload.country;
	const language = CATALOG_LANGUAGES[locale];
	const polishStatus = country === "PL" ? await getImportStatus("pl") : null;
	const slovenianDates = country === "SI" ? ((await getImportStatus("si"))?.files ?? {}) : {};
	// Croatia's credit line names the date of each HZZO list the last import read.
	const croatianDates = country === "HR" ? ((await getImportStatus("hr"))?.files ?? {}) : {};
	const sourceDate =
		country === "ES"
			? ((await getImportStatus("es"))?.importedAt ?? page.updatedAt)
			: country === "IT"
				? italianSourceDate(payload.activities[0]?.source, await getImportStatus("it"))
				: country === "CH"
					? ((await getImportStatus("ch"))?.importedAt ?? page.updatedAt)
					: country === "PL"
						? (polishStatus?.importedAt ?? null)
						: null;
	const credited =
		country === "CH" ? swissFacilityFacts(payload.qualifications, language).sources : [];
	const sources = openDataSourcesOf(country, payload.activities, sourceDate, {
		language,
		sources: credited,
		producedAt: polishStatus?.files.rpwdl ?? null,
		dates: country === "HR" ? croatianDates : slovenianDates,
	});
	const sourceDates = sourceDatesLine(
		await getTranslations({ locale, namespace: "Institutional" }),
		locale,
		countryAdapter(country).registries,
		pageRegistryIds(
			payload.activities.map((activity) => activity.source),
			credited,
		),
	);
	return { sources, slovenianDates, sourceDates, croatianDates };
}
