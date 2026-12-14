import { countryAdapter, swissRegistriesForYear } from "@apercura/core/country";
import { FR_AMELI_SOURCE } from "@apercura/core/taxonomy";
import { getTranslations } from "next-intl/server";
import { CATALOG_LANGUAGES } from "~/i18n/locales";
import type { Locale } from "~/i18n/routing";
import {
	ES_DATED_SOURCE_IDS,
	italianCredits,
	openDataSourcesOf,
	pageRegistryIds,
	spanishSourceDate,
} from "~/lib/market";
import type { SiteView } from "~/lib/practitioner-view";
import { sourceDatesLine } from "~/lib/source-dates";
import { swissFacilityFacts } from "~/lib/swiss-facility";
import type { PractitionerPage } from "~/server/queries/practitioner";
import { getImportStatus } from "~/server/queries/registry";
import { getSwissBagYear } from "~/server/queries/swiss-coverage";

/**
 * Where a page's facts come from: each open-data source with its attribution, and the dates of
 * Slovenia's lists (and Croatia's, which date its credit line). Open licences (CC BY 4.0, OGL) require each source's attribution, word for
 * word; Spain's Ministry of Health asks for the date of its data: the last Spanish import's;
 * a Spanish page's point (a regional list's, CartoCiudad's) is credited with its own source and
 * date; Italy's is cited with the date of its list's data; Geneva's SITG with the day of the last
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
	// Italy's, the date of each list's file: the ministry's and the regions' (#331).
	const italianStatus = country === "IT" ? await getImportStatus("it") : null;
	const spanishStatus = country === "ES" ? await getImportStatus("es") : null;
	// Spain's point lists and Catalonia's register of social services are dated by their own
	// data, CartoCiudad by the lookups.
	const spanishDates: Record<string, string> = {};
	for (const id of ES_DATED_SOURCE_IDS) {
		const date = spanishSourceDate(id, spanishStatus);
		if (date) spanishDates[id] = date;
	}
	const sourceDate =
		country === "ES"
			? (spanishStatus?.importedAt ?? page.updatedAt)
			: country === "IT"
				? (italianStatus?.importedAt ?? null)
				: country === "CH"
					? ((await getImportStatus("ch"))?.importedAt ?? page.updatedAt)
					: country === "PL"
						? (polishStatus?.importedAt ?? null)
						: null;
	const credited =
		country === "CH"
			? swissFacilityFacts(payload.qualifications, language).sources
			: country === "ES"
				? page.pointSources
				: country === "IT"
					? italianCredits(payload.qualifications)
					: [];
	const swissYear = country === "CH" ? await getSwissBagYear() : undefined;
	const sources = openDataSourcesOf(country, payload.activities, sourceDate, {
		language,
		swissYear,
		sources: credited,
		producedAt: polishStatus?.files.rpwdl ?? null,
		dates:
			country === "HR"
				? croatianDates
				: country === "ES"
					? spanishDates
					: country === "IT"
						? (italianStatus?.files ?? {})
						: slovenianDates,
	});
	const sourceDates = sourceDatesLine(
		await getTranslations({ locale, namespace: "Institutional" }),
		locale,
		swissYear === undefined
			? countryAdapter(country).registries
			: swissRegistriesForYear(swissYear),
		pageRegistryIds(
			payload.activities.map((activity) => activity.source),
			credited,
		),
	);
	return { sources, slovenianDates, sourceDates, croatianDates };
}

/**
 * The page's provenance line (`ProvenanceNote`'s source), each source once: every open-data source
 * by name with its attribution word for word where an open licence (CC BY 4.0, the OGL) asks for
 * it (`sources`, from `pageSourcesOf`), else the registry's name; the fees' source when the page
 * prints fees (`billing`); and Ameli's directory when an address it prints is Ameli's, the
 * registry placing the practitioner nowhere (#370), or a phone it prints is, the registry having
 * none for that place (#290). `sites` are the places the page prints, a phone its owner hid
 * already removed. Shared by the page and the MCP server's `get_page`.
 */
export function factSourcesOf(input: {
	sources: readonly { name: string; attribution: string }[];
	/** The fees' source the page prints, or null when it prints no fees. */
	billing: string | null;
	sites: readonly Pick<SiteView, "source" | "phone" | "site">[];
	texts: { registry: string; address: string; phone: string };
}): string[] {
	const { sources, billing, sites, texts } = input;
	const all = [
		...(sources.length > 0
			? sources.map((source) => `${source.name} (${source.attribution})`)
			: [texts.registry]),
		...(billing ? [billing] : []),
		...(sites.some((site) => site.source === FR_AMELI_SOURCE) ? [texts.address] : []),
		...(sites.some((site) => site.phone && site.site.phoneSource === "ameli") ? [texts.phone] : []),
	];
	return [...new Set(all)];
}
