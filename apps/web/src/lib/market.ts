import {
	austria,
	belgium,
	CH_ATTRIBUTION_DATE,
	CH_HOSPITAL_FIGURES_YEAR,
	croatia,
	cyprus,
	czechia,
	DE_CARE_HOME_STATES,
	DE_HOSPICE_STATES,
	DE_PHARMACY_STATES,
	DE_STATES,
	denmark,
	estonia,
	finland,
	germany,
	HR_STREET_SOURCE_IDS,
	HZZO_LISTS_PAGE,
	iceland,
	ireland,
	italy,
	latvia,
	lithuania,
	malta,
	netherlands,
	norway,
	PL_OBTAINED_AT,
	PL_PRODUCED_AT,
	poland,
	SE_COUNTIES,
	SE_HEALTH_CENTRE_COUNTIES,
	slovakia,
	slovenia,
	spain,
	sweden,
	swissRegistriesForYear,
	unitedKingdom,
} from "@apercura/core/country";
import {
	AT_PROFESSIONS,
	BE_PROFESSIONS,
	CH_PROFESSIONS,
	CY_PROFESSIONS,
	CZ_PROFESSIONS,
	DE_CARE_HOME,
	DE_HOSPICE,
	DE_PHARMACY,
	DE_PROFESSIONS,
	DK_PROFESSIONS,
	EE_PROFESSIONS,
	ES_PROFESSIONS,
	FI_PROFESSIONS,
	GB_PROFESSIONS,
	HR_PROFESSIONS,
	hasAgreementFacts,
	hasBillingSectors,
	IE_PROFESSIONS,
	IS_PROFESSIONS,
	IT_PROFESSIONS,
	LT_PROFESSIONS,
	LV_GP_PRACTICE,
	LV_PROFESSIONS,
	listingHasAgreementFacts,
	listingHasBillingSectors,
	listingIsProtectedTitle,
	MT_PROFESSIONS,
	NL_PROFESSIONS,
	NO_PROFESSIONS,
	PL_PROFESSIONS,
	professionFor,
	professionOfListingSlug,
	SE_HEALTH_CENTRE,
	SE_PROFESSIONS,
	SI_PROFESSIONS,
	SK_PROFESSIONS,
} from "@apercura/core/taxonomy";
import { type Locale, marketOf } from "~/i18n/locales";
import { marketAdapter } from "./practitioner-key";

/*
 * What the pages of a locale's market can show. France's pages carry the Assurance Maladie
 * facts (agreement sectors, Carte Vitale) and online booking; Austria's sources publish no
 * such facts and the market has no booking.
 */

/** True when `slug` is a listing page of the locale's market (its own taxonomy). */
export function isMarketListingSlug(locale: Locale, slug: string): boolean {
	return marketAdapter(locale).taxonomy.isListingSlug(slug);
}

/** True when the market's pages show the French Assurance Maladie facts (sectors, Carte Vitale). */
export function showsBillingFacts(locale: Locale): boolean {
	return marketOf(locale) === "FR";
}

/**
 * True when a practitioner's page prints the Assurance Maladie's agreement facts (agreement or
 * sector, Carte Vitale): France's pages, except for the professions no Ameli code matches
 * (osteopaths, psychologists, dietitians…), which print only the fees their owner states.
 */
export function showsAgreementFacts(locale: Locale, professionCode: string): boolean {
	return showsBillingFacts(locale) && hasAgreementFacts(professionCode);
}

/** Same as {@link showsAgreementFacts}, for a listing's facts and results. */
export function listingShowsAgreementFacts(locale: Locale, listingSlug: string): boolean {
	return showsBillingFacts(locale) && listingHasAgreementFacts(listingSlug);
}

/**
 * The protected-title notice a French listing of osteopaths, psychotherapists, chiropractors or
 * psychologists prints under its lead (`Practitioner.protectedTitle`, its `kind`), or null:
 * those are titles protected by law, not health professions of the public health code.
 */
export function protectedTitleNoticeOf(
	locale: Locale,
	listingSlug: string,
): { kind: "psychologist" | "other" } | null {
	if (marketOf(locale) !== "FR" || !listingIsProtectedTitle(listingSlug)) return null;
	return { kind: professionOfListingSlug(listingSlug) === "93" ? "psychologist" : "other" };
}

/**
 * Fees of a listing are stated as sectors (France, physicians), or as agreements, or not at all
 * (`none`: France's professions without agreement facts; `other` elsewhere, which the
 * descriptions word without fees).
 */
export function listingFees(locale: Locale, listingSlug: string): "sector" | "other" | "none" {
	if (showsBillingFacts(locale) && !listingHasAgreementFacts(listingSlug)) return "none";
	return showsBillingFacts(locale) && listingHasBillingSectors(listingSlug) ? "sector" : "other";
}

/** Same as {@link listingFees}, for one practitioner's profession, as the descriptions word it. */
export function professionFeesWord(
	locale: Locale,
	professionCode: string,
): "sector" | "other" | "none" {
	if (showsBillingFacts(locale) && !hasAgreementFacts(professionCode)) return "none";
	return professionFees(locale, professionCode) ? "sector" : "other";
}

/** True when one practitioner's profession states its fees as sectors (France, physicians). */
export function professionFees(locale: Locale, professionCode: string): boolean {
	return showsBillingFacts(locale) && hasBillingSectors(professionCode);
}

/** True when the market supports online booking (feature by market, ADR 0002 section 3). */
export function marketBooks(locale: Locale): boolean {
	return marketAdapter(locale).features.booking;
}

/**
 * The profession slug of any market's profession code (`10` → `medecin`, `ARZT` → `aerzte`,
 * `GB_GP` → `gp-practices`, `CZ_GP` → `prakticky-lekar`, `ES_PHARMACY` → `farmacias`,
 * `IT_PHARMACY` → `farmacie`, `DE_PHARMACY` → `apotheken`, `CH_HOSPITAL` → `spital`,
 * `EE_PHARMACY` → `apteegid`, `NO_PHARMACY` → `apotek`,
 * `IE_PHARMACY` → `pharmacy`, `LT_DENTAL` → `odontologijos-klinikos`, `SI_DENTIST` → `zobozdravnik`, `CY_PHARMACY` → `farmakeia`, `SE_PHARMACY` → `apoteken`,
 * `MT_PHARMACY` → `community-pharmacies`, `HR_DENTIST` → `dentalna-medicina`, `NL_PHARMACY` → `apotheek`, `BE_CARE_HOME` → `woonzorgcentra`,
 * `DK_PHARMACY_BRANCH` → `apoteker`, `SK_DENTIST` → `zubne-ambulancie`, `IS_PHARMACY_BRANCH` →
 * `lyfjautibu`).
 */
export function professionSlugOf(code: string): string {
	return (
		professionFor(code)?.slug ??
		AT_PROFESSIONS[code]?.slug ??
		GB_PROFESSIONS[code]?.slug ??
		CZ_PROFESSIONS[code]?.slug ??
		ES_PROFESSIONS[code]?.slug ??
		IT_PROFESSIONS[code]?.slug ??
		DE_PROFESSIONS[code]?.slug ??
		CH_PROFESSIONS[code]?.slug ??
		EE_PROFESSIONS[code]?.slug ??
		PL_PROFESSIONS[code]?.slug ??
		NO_PROFESSIONS[code]?.slug ??
		IE_PROFESSIONS[code]?.slug ??
		FI_PROFESSIONS[code]?.slug ??
		LT_PROFESSIONS[code]?.slug ??
		SI_PROFESSIONS[code]?.slug ??
		CY_PROFESSIONS[code]?.slug ??
		LV_PROFESSIONS[code]?.slug ??
		SE_PROFESSIONS[code]?.slug ??
		MT_PROFESSIONS[code]?.slug ??
		HR_PROFESSIONS[code]?.slug ??
		NL_PROFESSIONS[code]?.slug ??
		BE_PROFESSIONS[code]?.slug ??
		DK_PROFESSIONS[code]?.slug ??
		SK_PROFESSIONS[code]?.slug ??
		IS_PROFESSIONS[code]?.slug ??
		""
	);
}

/**
 * The sources a practitioner's page is built from, by the activities' source (`at-wien`…),
 * with their licence attribution word for word: what the Austrian page prints as its
 * provenance (CC BY 4.0 requires it). Empty for French sources, whose provenance line is the
 * catalog's.
 */
export function austrianSourcesOf(
	activitySources: readonly (string | undefined)[],
): { name: string; attribution: string }[] {
	const ids = new Set(activitySources.filter(Boolean));
	return austria.registries
		.filter((registry) => ids.has(registry.id) && registry.attribution)
		.map((registry) => ({ name: registry.name, attribution: registry.attribution ?? "" }));
}

/** The UK registry of a site source: a branch surgery comes from the ODS GP practices' reports. */
const GB_REGISTRY_OF_SOURCE: Readonly<Record<string, string>> = { "gb-ods-branch": "gb-ods-gp" };

/**
 * The sources a UK practice's page is built from, with their Open Government Licence
 * attribution word for word: the practice's list (`gb-ods-gp`, `gb-phs-gp`…) and, when one of
 * its places is located by its postcode (Great Britain only: Northern Irish postcodes are not
 * in Code-Point Open), Ordnance Survey's Code-Point Open.
 */
export function ukSourcesOf(
	activities: readonly {
		source?: string;
		site?: { postcode: string | null; geoPrecision: string | null } | null;
	}[],
): { name: string; attribution: string }[] {
	const ids = new Set<string>();
	for (const activity of activities) {
		if (!activity.source) continue;
		ids.add(GB_REGISTRY_OF_SOURCE[activity.source] ?? activity.source);
		const site = activity.site;
		if (site?.postcode && !site.postcode.startsWith("BT") && site.geoPrecision === "street") {
			ids.add("gb-postcodes");
		}
	}
	return unitedKingdom.registries
		.filter((registry) => ids.has(registry.id) && registry.attribution)
		.map((registry) => ({ name: registry.name, attribution: registry.attribution ?? "" }));
}

/**
 * The sources a Czech facility's page is built from, with their CC BY 4.0 attribution word for
 * word: the NRPZS (its name, address, kind and fields of care) and RÚIAN (ČÚZK), whose regions,
 * districts and municipalities place it.
 */
export function czechSourcesOf(): { name: string; attribution: string }[] {
	return czechia.registries
		.filter((registry) => registry.attribution)
		.map((registry) => ({ name: registry.name, attribution: registry.attribution ?? "" }));
}

/**
 * The sources a Lithuanian institution's page is built from, with their CC BY 4.0 attribution
 * word for word: VASPVT's licence register (its name, address and licensed services) and the
 * Address Register (VĮ Registrų centras), whose counties, municipalities and settlements place and
 * locate it.
 */
export function lithuanianSourcesOf(): { name: string; attribution: string }[] {
	return lithuania.registries
		.filter((registry) => registry.attribution)
		.map((registry) => ({ name: registry.name, attribution: registry.attribution ?? "" }));
}

/** The REGCESS source of Spain's centres: its attribution takes the date of the data. */
export const REGCESS_SOURCE_ID = "es-regcess";

/**
 * Catalonia's register of social services (RESES, #374), the source of its care homes' pages (and
 * of their sites and activities, `es-cat-reses`): dated by its file.
 */
export const RESES_SOURCE_ID = "es-cat-reses";

/** The IGN's units and population centres: their line names the year of their data itself. */
const IGN_SOURCE_ID = "es-ign";

/** CartoCiudad's geocoder: its line is dated by the last lookups (the last Spanish import). */
export const CARTOCIUDAD_SOURCE_ID = "es-cartociudad";

/**
 * The sources of the Spanish centres' points (a site's `geo_source`, #329): the regional lists
 * and CartoCiudad.
 */
export const ES_POINT_SOURCE_IDS: readonly string[] = [
	"es-madrid-centros",
	"es-madrid-farmacias",
	"es-cyl-centros",
	"es-navarra-farmacias",
	"es-cat-farmacies",
	"es-cat-dentals",
	"es-cat-equipaments",
	CARTOCIUDAD_SOURCE_ID,
];

/** The Spanish sources dated by their own data: the point lists, CartoCiudad and RESES. */
export const ES_DATED_SOURCE_IDS: readonly string[] = [...ES_POINT_SOURCE_IDS, RESES_SOURCE_ID];

/**
 * The date of a Spanish source's data (`YYYY-MM-DD`): a point list's own (its catalogue's date,
 * else its file's `Last-Modified`), else the day of the last Spanish import (REGCESS, whose
 * extracts are monthly, and CartoCiudad, asked at each import); null before any import.
 */
export function spanishSourceDate(
	sourceId: string,
	status: {
		importedAt: string;
		files: Readonly<Record<string, string>>;
		listDates?: Readonly<Record<string, string>>;
	} | null,
): string | null {
	if (!status) return null;
	if (sourceId === REGCESS_SOURCE_ID || sourceId === CARTOCIUDAD_SOURCE_ID)
		return status.importedAt;
	return status.listDates?.[sourceId] ?? status.files[sourceId] ?? status.importedAt;
}

/**
 * The attribution of a Spanish source, word for word, written in Spanish whatever the interface:
 * the Ministry of Health's legal notice asks for the source and the date of its last update
 * ("Fuente: Ministerio de Sanidad, REGCESS, actualizado 1 de diciembre de 2026"), and so does the
 * Generalitat's open licence ("Generalitat de Catalunya. Departament de Salut, actualizado …"):
 * every list's line takes the date of its data. CartoCiudad's is the credit its terms ask for,
 * with the day of the lookups ("consultado …"); the IGN's names its year itself, and a rota of
 * pharmacies on duty none (its pages print when it was last read, every hour). Without a date
 * (no import recorded) the line is the source alone.
 */
export function spanishAttribution(sourceId: string, updatedAt: string | null): string {
	const registry = spain.registries.find((source) => source.id === sourceId);
	const attribution = registry?.attribution ?? "";
	// A rota of pharmacies on duty is read every hour: its pages print when it was last read.
	const duty = registry?.provides.includes("duty") ?? false;
	if (sourceId === IGN_SOURCE_ID || duty || !updatedAt || !attribution) return attribution;
	const date = new Intl.DateTimeFormat("es-ES", {
		dateStyle: "long",
		timeZone: "UTC",
	}).format(new Date(`${updatedAt.slice(0, 10)}T00:00:00Z`));
	return sourceId === CARTOCIUDAD_SOURCE_ID
		? `${attribution}, consultado ${date}`
		: `${attribution}, actualizado ${date}`;
}

/**
 * The sources a Spanish centre's page is built from, with the attribution each requires word for
 * word: REGCESS (Ministerio de Sanidad: its name, kind, care units and address), dated by
 * `updatedAt` (the last Spanish import, `YYYY-MM-DD`), or, for a Catalan care home (an activity of
 * `es-cat-reses` in `activitySources`), Catalonia's register of social services, dated by `dates`;
 * the IGN (CC BY 4.0), whose communities, provinces and municipalities place it; and the source of
 * its point when it has one (`pointSources`: a regional list or CartoCiudad), dated by `dates` (by
 * source id).
 */
export function spanishSourcesOf(
	updatedAt: string | null,
	pointSources: readonly string[] = [],
	dates: Readonly<Record<string, string>> = {},
	activitySources: readonly string[] = [],
): { name: string; attribution: string }[] {
	const careHome =
		activitySources.length > 0 && activitySources.every((id) => id === RESES_SOURCE_ID);
	const ids = new Set([
		careHome ? RESES_SOURCE_ID : REGCESS_SOURCE_ID,
		IGN_SOURCE_ID,
		...pointSources.filter((id) => ES_POINT_SOURCE_IDS.includes(id)),
	]);
	return spain.registries
		.filter((registry) => ids.has(registry.id) && registry.attribution)
		.map((registry) => ({
			name: registry.name,
			attribution: spanishAttribution(registry.id, dates[registry.id] ?? updatedAt),
		}));
}

/** The ISTAT boundaries that place Italy's sites (no date: they are a year's, named in the line). */
export const ISTAT_SOURCE_ID = "it-istat";

/**
 * The file key of an Italian list in `directory.etl_runs.files` (`farmacie`), by its source id
 * (`it-farmacie`, also its sites' source).
 */
export const IT_FILE_OF_SOURCE: Readonly<Record<string, string>> = {
	"it-farmacie": "farmacie",
	"it-parafarmacie": "parafarmacie",
	"it-posti-letto": "posti-letto",
	// The regional lists (#331): their sites' sources, and the lists credited on the ministry's
	// places they gave a phone or a point.
	"it-piemonte-strutture": "piemonte-strutture",
	"it-piemonte-residenze": "piemonte-residenze",
	"it-bolzano": "bolzano",
	"it-trento": "trento",
	"it-lombardia-ricoveri": "lombardia-ricoveri",
	"it-toscana-farmacie": "toscana-farmacie",
	"it-calabria": "calabria",
};

/**
 * The regional lists an Italian page credits beside its own (#331): the qualifications `fonte`,
 * whose code is the registry's id (`it-toscana-farmacie` gave the pharmacy its phone).
 */
export function italianCredits(
	qualifications: readonly { source: string; code: string | null }[],
): string[] {
	return [
		...new Set(
			qualifications
				.filter((item) => item.source === "fonte" && item.code)
				.map((item) => item.code as string),
		),
	];
}

/**
 * The date of an Italian list's data (`YYYY-MM-DD`): the publication date of the file the last
 * Italian import read (its `Last-Modified`), else the day of that import; null before any.
 */
export function italianSourceDate(
	sourceId: string | undefined,
	status: { importedAt: string; files: Readonly<Record<string, string>> } | null,
): string | null {
	if (!status) return null;
	const file = sourceId ? IT_FILE_OF_SOURCE[sourceId] : undefined;
	return (file ? status.files[file] : undefined) ?? status.importedAt;
}

/**
 * The attribution of an Italian source, word for word: the Italian Open Data Licence asks for
 * the source and the licensor, and the Ministry of Health's lists are cited with the date of
 * their data ("Fonte: Ministero della Salute, Farmacie, IODL 2.0, aggiornato al 26 novembre
 * 2026"), written in Italian whatever the interface. Without a date (no import recorded) the
 * line is the source alone; ISTAT's names the year of its boundaries itself, and a rota of
 * pharmacies on duty none (its pages print when it was last read, every hour).
 */
export function italianAttribution(sourceId: string, updatedAt: string | null): string {
	const registry = italy.registries.find((source) => source.id === sourceId);
	const attribution = registry?.attribution ?? "";
	// A rota of pharmacies on duty is read every hour: its pages print when it was last read.
	const duty = registry?.provides.includes("duty") ?? false;
	if (sourceId === ISTAT_SOURCE_ID || duty || !updatedAt || !attribution) return attribution;
	const date = new Intl.DateTimeFormat("it-IT", { dateStyle: "long", timeZone: "UTC" }).format(
		new Date(`${updatedAt.slice(0, 10)}T00:00:00Z`),
	);
	return `${attribution}, aggiornato al ${date}`;
}

/**
 * The sources an Italian page is built from, with the attribution each requires word for word:
 * the list of the place (the ministry's pharmacies, parapharmacies or hospital bed counts, or a
 * region's list), the regional lists credited on it (`fonte`: Tuscany's that gave a pharmacy its
 * phone, Bolzano's that gave one its point), each dated by its file (`files`, by file key) else by
 * `updatedAt` (`YYYY-MM-DD`, the import's day), and ISTAT's boundaries (CC BY 4.0), whose
 * municipalities place it.
 */
export function italianSourcesOf(
	activitySources: readonly (string | undefined)[],
	updatedAt: string | null,
	files: Readonly<Record<string, string>> = {},
): { name: string; attribution: string }[] {
	const ids = new Set([...activitySources.filter(Boolean), ISTAT_SOURCE_ID]);
	return italy.registries
		.filter((registry) => ids.has(registry.id) && registry.attribution)
		.map((registry) => ({
			name: registry.name,
			attribution: italianAttribution(
				registry.id,
				italianSourceDate(registry.id, updatedAt ? { importedAt: updatedAt, files } : null),
			),
		}));
}

/**
 * The German registry of a site source: a prevention or rehabilitation clinic comes from the
 * same directory as the hospitals (Destatis publishes both in one workbook).
 */
const DE_REGISTRY_OF_SOURCE: Readonly<Record<string, string>> = {
	"de-destatis-rhv": "de-destatis-khv",
};

/**
 * The registries a page's facts come from, by id: its activities' sources (a German clinic's
 * `de-destatis-rhv` is the hospital directory's other sheet) and the lists credited on it
 * (`quelle`: a Swiss canton's hospital list merged into a FOPH site).
 */
export function pageRegistryIds(
	activitySources: readonly (string | undefined)[],
	credited: readonly string[] = [],
): string[] {
	const ids = new Set<string>(credited);
	for (const source of activitySources) {
		if (source) ids.add(DE_REGISTRY_OF_SOURCE[source] ?? source);
	}
	return [...ids];
}

/** The Destatis municipalities' directory, which places every German facility. */
const DE_PLACES_REGISTRY = "de-destatis-gv";

/**
 * The sources a German facility's page is built from, with the attribution each requires word
 * for word: the facility's list (the Destatis directory, Thuringia's or Brandenburg's pharmacies)
 * and Destatis's municipalities' directory, which places it.
 */
export function germanSourcesOf(
	activitySources: readonly (string | undefined)[],
): { name: string; attribution: string }[] {
	const ids = new Set<string>();
	for (const source of activitySources) {
		if (source) ids.add(DE_REGISTRY_OF_SOURCE[source] ?? source);
	}
	if (ids.size === 0) return [];
	ids.add(DE_PLACES_REGISTRY);
	return germany.registries
		.filter((registry) => ids.has(registry.id) && registry.attribution)
		.map((registry) => ({ name: registry.name, attribution: registry.attribution ?? "" }));
}

/**
 * The Land and Spatial Development Board's sources that place and locate every Estonian page:
 * the administrative and settlement units (EHAK) and the address data system's points (ADS).
 */
export const EE_PLACE_SOURCE_IDS: readonly string[] = ["ee-ehak", "ee-ads"];

/**
 * The sources an Estonian page is built from, with the attribution each asks for word for word:
 * its register (the Health Board's providers, CC BY-NC-SA 3.0, or the State Agency of Medicines'
 * pharmacies) and the Land and Spatial Development Board's places and addresses.
 */
export function estonianSourcesOf(
	activitySources: readonly (string | undefined)[],
): { name: string; attribution: string }[] {
	const ids = new Set(activitySources.filter((source): source is string => Boolean(source)));
	if (ids.size === 0) return [];
	for (const id of EE_PLACE_SOURCE_IDS) ids.add(id);
	return estonia.registries
		.filter((registry) => ids.has(registry.id) && registry.attribution)
		.map((registry) => ({ name: registry.name, attribution: registry.attribution ?? "" }));
}

/**
 * Kartverket's sources that place and locate every Norwegian page: the cadastre's addresses
 * (Matrikkelen – Adresse) and the counties and municipalities (administrative divisions).
 */
export const NO_PLACE_SOURCE_IDS: readonly string[] = ["no-adresser", "no-kommuner"];

/**
 * The sources a Norwegian page is built from, with the attribution each asks for word for word:
 * the Central Coordinating Register for Legal Entities (NLOD 2.0, the change said, as its § 5
 * asks) and Kartverket's addresses, counties and municipalities (CC BY 4.0).
 */
export function norwegianSourcesOf(
	activitySources: readonly (string | undefined)[],
): { name: string; attribution: string }[] {
	const ids = new Set(activitySources.filter((source): source is string => Boolean(source)));
	if (ids.size === 0) return [];
	for (const id of NO_PLACE_SOURCE_IDS) ids.add(id);
	return norway.registries
		.filter((registry) => ids.has(registry.id) && registry.attribution)
		.map((registry) => ({ name: registry.name, attribution: registry.attribution ?? "" }));
}

/**
 * The sources a Finnish page is built from, with their credit: the Finnish Service Catalogue
 * (PTV, CC0 1.0: no attribution is required, Apercura names it anyway) and Statistics Finland's
 * municipalities, wellbeing services counties and regions (CC BY 4.0, "Lähde: Tilastokeskus").
 */
export function finnishSourcesOf(
	activitySources: readonly (string | undefined)[],
): { name: string; attribution: string }[] {
	if (!activitySources.some(Boolean)) return [];
	return finland.registries
		.filter((registry) => registry.attribution)
		.map((registry) => ({ name: registry.name, attribution: registry.attribution ?? "" }));
}

/**
 * The sources that place and locate every Cypriot page: Cyprus Post's table of postcodes by
 * municipality and community (their codes, centres and Latin names) and the Statistical
 * Service's 2021 census (the municipalities and communities it counted, their population).
 */
export const CY_PLACE_SOURCE_IDS: readonly string[] = ["cy-tk", "cy-apografi"];

/**
 * The sources a Cypriot page is built from, with the attribution each asks for word for word:
 * the Ministry of Health's list the facility comes from (private pharmacies, state hospitals or
 * state health centres, CC BY 4.0, the change said), then Cyprus Post's postcodes and CYSTAT's
 * census (CC BY 4.0).
 */
export function cypriotSourcesOf(
	activitySources: readonly (string | undefined)[],
): { name: string; attribution: string }[] {
	const ids = new Set(activitySources.filter((source): source is string => Boolean(source)));
	if (ids.size === 0) return [];
	for (const id of CY_PLACE_SOURCE_IDS) ids.add(id);
	return cyprus.registries
		.filter((registry) => ids.has(registry.id) && registry.attribution)
		.map((registry) => ({ name: registry.name, attribution: registry.attribution ?? "" }));
}

/**
 * The places of Switzerland's pages: the Federal Statistical Office's communes, districts and
 * cantons and swisstopo's localities, credited on every Swiss page.
 */
export const CH_PLACE_SOURCE_IDS: readonly string[] = ["ch-bfs-gemeinden", "ch-swisstopo-plz"];

/**
 * The attribution of a Swiss source, word for word, in the page's language when its publisher
 * words it in that language (the FOPH's in German, French and Italian), else as published. SITG's
 * (Geneva) asks for the day the data was downloaded: the day of the Swiss import the page is
 * built from, written in French like the rest of its line. Without a date (no import recorded),
 * the line says the import's day is unknown rather than printing the placeholder.
 */
export function swissAttribution(
	sourceId: string,
	language: string,
	importedAt: string | null,
	year = CH_HOSPITAL_FIGURES_YEAR,
): string {
	const registry = swissRegistriesForYear(year).find((source) => source.id === sourceId);
	const attribution = registry?.attributions?.[language] ?? registry?.attribution ?? "";
	if (!attribution.includes(CH_ATTRIBUTION_DATE)) return attribution;
	const date = importedAt
		? new Intl.DateTimeFormat("fr-CH", { dateStyle: "long", timeZone: "UTC" }).format(
				new Date(`${importedAt.slice(0, 10)}T00:00:00Z`),
			)
		: null;
	return date
		? attribution.replace(CH_ATTRIBUTION_DATE, date)
		: attribution.replace(/,? (?:téléchargé )?en date du \{date\}/, "");
}

/**
 * The sources a Swiss facility's page is built from, with the attribution each requires word for
 * word in the page's language (`language`: `de`, `fr`, `it`): the list of its activity (the
 * FOPH's hospital figures or a canton's list), the further lists it is completed from (`quelle`
 * qualifications: a FOPH site with the Bern list's coordinates), and the places of the Federal
 * Statistical Office and swisstopo. `importedAt` dates SITG's line (Geneva's lists).
 */
export function swissSourcesOf(
	sourceIds: readonly (string | undefined)[],
	language: string,
	importedAt: string | null,
	year = CH_HOSPITAL_FIGURES_YEAR,
): { name: string; attribution: string }[] {
	const ids = new Set([...sourceIds.filter(Boolean), ...CH_PLACE_SOURCE_IDS]);
	return swissRegistriesForYear(year)
		.filter((registry) => ids.has(registry.id) && registry.attribution)
		.map((registry) => ({
			name: registry.name,
			attribution: swissAttribution(registry.id, language, importedAt, year),
		}));
}

/** RPWDL, the register of Poland's establishments: its attribution states two dates. */
export const RPWDL_SOURCE_ID = "pl-rpwdl";

/**
 * The attribution of a Polish source, word for word: the reuse conditions of RPWDL on dane.gov.pl
 * ask for the source, the time the information was produced and the time it was obtained (art. 15
 * ust. 1 pkt 1 of the open data act), so its line takes the date of the register's report the
 * last Polish import read (`producedAt`) and the day of that import (`obtainedAt`, both
 * `YYYY-MM-DD`), written in Polish like the rest of the line. Without a date (no import
 * recorded) the line says the source and its licence only. TERYT's and PRG's lines name no date
 * to fill.
 */
export function polishAttribution(
	sourceId: string,
	producedAt: string | null,
	obtainedAt: string | null,
): string {
	const registry = poland.registries.find((source) => source.id === sourceId);
	const attribution = registry?.attribution ?? "";
	if (!attribution.includes(PL_PRODUCED_AT)) return attribution;
	const date = (value: string) =>
		new Intl.DateTimeFormat("pl-PL", { dateStyle: "long", timeZone: "UTC" }).format(
			new Date(`${value.slice(0, 10)}T00:00:00Z`),
		);
	if (!producedAt || !obtainedAt) {
		return attribution.replace(/ Czas wytworzenia: .*?; czas pozyskania: .*?\./, "");
	}
	return attribution
		.replace(PL_PRODUCED_AT, date(producedAt))
		.replace(PL_OBTAINED_AT, date(obtainedAt));
}

/**
 * The sources a Polish establishment's page is built from, with the attribution each requires
 * word for word: RPWDL (Centrum e-Zdrowia: its name, kind, cells and addresses), dated by the
 * register's report and the import (`polishAttribution`), TERYT (GUS), whose voivodeships,
 * powiats and gminas place it, and PRG (GUGiK), whose boundaries locate it.
 */
export function polishSourcesOf(
	producedAt: string | null,
	obtainedAt: string | null,
): { name: string; attribution: string }[] {
	return poland.registries
		.filter((registry) => registry.attribution)
		.map((registry) => ({
			name: registry.name,
			attribution: polishAttribution(registry.id, producedAt, obtainedAt),
		}));
}

/** The Register of Spatial Units (GURS), whose regions, municipalities and settlements place Slovenia's doctors. */
export const SI_PLACES_SOURCE_ID = "si-rpe";

/** ZZZS's workbook of the doctors' locations (no licence stated), which places them where they work. */
export const SI_LOCATIONS_SOURCE_ID = "si-zzzs-lok";

/** A date (`YYYY-MM-DD`) as Slovenia writes it (`26. 11. 2026`), whatever the interface. */
export function slovenianDate(date: string): string {
	return new Intl.DateTimeFormat("sl-SI", {
		day: "numeric",
		month: "numeric",
		year: "numeric",
		timeZone: "UTC",
	}).format(new Date(`${date.slice(0, 10)}T00:00:00Z`));
}

/**
 * The attribution of a Slovenian source, word for word, with the date of its data as its
 * publisher asks (CC BY 4.0; GURS: "the date of the state of the data"): the date of the ZZZS
 * list the last Slovenian import read, or of the places it located the doctors with, written in
 * Slovenian ("…, stanje 26. 11. 2026"). Without a date the line is the source alone.
 */
export function slovenianAttribution(sourceId: string, date: string | null | undefined): string {
	const attribution =
		slovenia.registries.find((source) => source.id === sourceId)?.attribution ?? "";
	return attribution && date ? `${attribution}, stanje ${slovenianDate(date)}` : attribution;
}

/**
 * The sources a Slovenian doctor's page is built from, with the attribution each requires: the
 * ZZZS list of each of its practices (`si-zzzs-sa`, `si-zzzs-gin`, `si-zzzs-zob`, one line for
 * the three, dated by the newest list of the page), ZZZS's workbook of the doctors' locations
 * when the last import read it (`si-zzzs-lok`, dated by the workbook: it gives the practices'
 * addresses and phones) and the GURS register that places it. `dates` holds the date of each
 * file's data (`directory.etl_runs.files`, by source id).
 */
export function slovenianSourcesOf(
	activitySources: readonly (string | undefined)[],
	dates: Readonly<Record<string, string>> = {},
): { name: string; attribution: string }[] {
	const lists = [...new Set(activitySources.filter((id): id is string => Boolean(id)))].filter(
		(id) => id.startsWith("si-zzzs-"),
	);
	if (lists.length === 0) return [];
	const newest = lists
		.map((id) => dates[id])
		.filter((date): date is string => Boolean(date))
		.sort()
		.at(-1);
	const names = slovenia.registries
		.filter((registry) => lists.includes(registry.id))
		.map((registry) => registry.name);
	const places = slovenia.registries.find((registry) => registry.id === SI_PLACES_SOURCE_ID);
	const locations = slovenia.registries.find((registry) => registry.id === SI_LOCATIONS_SOURCE_ID);
	const located = dates[SI_LOCATIONS_SOURCE_ID];
	return [
		{ name: names.join("; "), attribution: slovenianAttribution(lists[0] ?? "", newest) },
		...(locations && located
			? [
					{
						name: locations.name,
						attribution: slovenianAttribution(SI_LOCATIONS_SOURCE_ID, located),
					},
				]
			: []),
		...(places
			? [
					{
						name: places.name,
						attribution: slovenianAttribution(SI_PLACES_SOURCE_ID, dates[SI_PLACES_SOURCE_ID]),
					},
				]
			: []),
	];
}

/** GeoNames, whose counties, municipalities and settlements place Croatia's doctors. */
export const HR_PLACES_SOURCE_ID = "hr-geonames";

/** A date (`YYYY-MM-DD`) as Croatia writes it (`3. 11. 2026.`), whatever the interface. */
export function croatianDate(date: string): string {
	return new Intl.DateTimeFormat("hr-HR", {
		day: "numeric",
		month: "numeric",
		year: "numeric",
		timeZone: "UTC",
	}).format(new Date(`${date.slice(0, 10)}T00:00:00Z`));
}

/**
 * The attribution of a Croatian source, word for word. HZZO's open licence (Otvorena dozvola)
 * asks for its sentence, the date of the information and the address it was taken from:
 * "Sadrži informacije tijela javne vlasti u skladu s Otvorenom dozvolom" followed by the date of
 * the list (each list its own: the pharmacies' may be years older than the others'), written in
 * Croatian, and the HZZO page that links the lists, then the changes Apercura made, which the
 * licence asks the source statement to mark (`HZZO_CHANGES`). Without a date the line is the
 * sentence, the address and the changes. The State Geodetic Administration's addresses and the
 * City of Zagreb's districts, under the Government's Otvorena dozvola, carry the same sentence,
 * the day they were read and their own address. GeoNames' line is its credit alone.
 */
export function croatianAttribution(sourceId: string, date: string | null | undefined): string {
	const source = croatia.registries.find((item) => item.id === sourceId);
	const attribution = source?.attribution ?? "";
	if (!attribution) return attribution;
	const dated = (address: string) =>
		[attribution, date ? croatianDate(date) : null, address].filter(Boolean).join(", ");
	if (sourceId.startsWith("hr-hzzo-")) return `${dated(HZZO_LISTS_PAGE)} (${HZZO_CHANGES})`;
	if ((HR_STREET_SOURCE_IDS as readonly string[]).includes(sourceId) && source) {
		return dated(source.url);
	}
	return attribution;
}

/** The changes to HZZO's lists, marked in its source statement as the Otvorena dozvola asks. */
export const HZZO_CHANGES =
	"izmijenjeno: imena i adrese zapisani malim i velikim slovima, ordinacije smještene prema GeoNames, a zagrebačke ustanove prema adresama DGU-a i gradskim četvrtima Grada Zagreba";

/**
 * The sources a Croatian page is built from, with the attribution each requires: the HZZO list
 * of each of its practices (`hr-hzzo-opca`, `hr-hzzo-ped`, `hr-hzzo-gin`, `hr-hzzo-dent` for a
 * doctor, `hr-hzzo-skzz`, `hr-hzzo-njega`, `hr-hzzo-lab` for an institution; one line for all,
 * dated by the newest list of the page) and GeoNames, whose
 * counties, municipalities and settlements place it. `dates` holds the date of each list's data
 * (`directory.etl_runs.files`, by source id).
 */
export function croatianSourcesOf(
	activitySources: readonly (string | undefined)[],
	dates: Readonly<Record<string, string>> = {},
): { name: string; attribution: string }[] {
	const lists = [...new Set(activitySources.filter((id): id is string => Boolean(id)))].filter(
		(id) => id.startsWith("hr-hzzo-"),
	);
	if (lists.length === 0) return [];
	const newest = lists
		.map((id) => dates[id])
		.filter((date): date is string => Boolean(date))
		.sort()
		.at(-1);
	const names = croatia.registries
		.filter((registry) => lists.includes(registry.id))
		.map((registry) => registry.name);
	const places = croatia.registries.find((registry) => registry.id === HR_PLACES_SOURCE_ID);
	return [
		{ name: names.join("; "), attribution: croatianAttribution(lists[0] ?? "", newest) },
		...(places ? [{ name: places.name, attribution: places.attribution ?? "" }] : []),
	];
}

/** The State Land Service's address register, which places every Latvian page. */
const LV_PLACES_REGISTRY = "lv-var";

/**
 * The sources a Latvian page is built from, with their credit word for word: the list of its
 * activity (the National Health Service's GPs with the Ministry of the Interior's addresses for a
 * GP practice, the Ministry's list for a hospital, the State Agency of Medicines' register for a
 * pharmacy) and the State Land Service's address register (CC BY 4.0), which places it. The CC0
 * lists ask for no credit; they are credited anyway.
 */
export function latvianSourcesOf(
	activitySources: readonly (string | undefined)[],
): { name: string; attribution: string }[] {
	const ids = new Set<string>();
	for (const source of activitySources) {
		if (!source) continue;
		ids.add(source);
		// A GP practice's address is the Ministry of the Interior's.
		if (source === "lv-nvd-gp") ids.add("lv-vkcp");
	}
	if (ids.size === 0) return [];
	ids.add(LV_PLACES_REGISTRY);
	return latvia.registries
		.filter((registry) => ids.has(registry.id) && registry.attribution)
		.map((registry) => ({ name: registry.name, attribution: registry.attribution ?? "" }));
}

/**
 * The places of Ireland's pages: Tailte Éireann's counties and the CSO's towns (Census Built Up
 * Areas), credited on every Irish page (CC BY 4.0).
 */
export const IE_PLACE_SOURCE_IDS: readonly string[] = ["ie-counties", "ie-towns"];

/**
 * The sources an Irish facility's page is built from, with the attribution each publisher asks
 * for word for word: the facility's list (the PSI's register of pharmacies, HIQA's register of
 * designated centres for older people, or the HSE's Health Atlas layer of hospitals or of health
 * centres: the site's source is the registry's id) and the places of Tailte Éireann and the CSO.
 */
export function irishSourcesOf(
	activitySources: readonly (string | undefined)[],
): { name: string; attribution: string }[] {
	const listed = activitySources.filter((source): source is string => Boolean(source));
	if (listed.length === 0) return [];
	const ids = new Set([...listed, ...IE_PLACE_SOURCE_IDS]);
	return ireland.registries
		.filter((registry) => ids.has(registry.id) && registry.attribution)
		.map((registry) => ({ name: registry.name, attribution: registry.attribution ?? "" }));
}

/** Statistics Sweden's counties and municipalities, which place every Swedish page (CC0 1.0). */
export const SE_PLACE_SOURCE_IDS: readonly string[] = ["se-scb-granser"];

/**
 * The sources a Swedish facility's page is built from, with the credit each asks for: the
 * facility's list (Läkemedelsverket's register of licensed pharmacies under CC BY 4.0, the change
 * said, or Västra Götalandsregionen's health centres under CC0 1.0: the site's source is the
 * registry's id) and Statistics Sweden's counties and municipalities.
 */
export function swedishSourcesOf(
	activitySources: readonly (string | undefined)[],
): { name: string; attribution: string }[] {
	const listed = activitySources.filter((source): source is string => Boolean(source));
	if (listed.length === 0) return [];
	const ids = new Set([...listed, ...SE_PLACE_SOURCE_IDS]);
	return sweden.registries
		.filter((registry) => ids.has(registry.id) && registry.attribution)
		.map((registry) => ({ name: registry.name, attribution: registry.attribution ?? "" }));
}

/**
 * The sources a Maltese pharmacy's page is built from, with the CC BY 4.0 attribution each
 * publisher asks for word for word: the Medicines Authority's register of licensed pharmacies,
 * and the places of the Planning Authority (the localities' boundaries), the NSO and the Address
 * Registrar (the districts and the localities' names). Every page carries all three.
 */
export function malteseSourcesOf(
	activitySources: readonly (string | undefined)[],
): { name: string; attribution: string }[] {
	if (!activitySources.some(Boolean)) return [];
	return malta.registries
		.filter(
			(registry) =>
				registry.attribution &&
				(registry.id === "mt-osm"
					? activitySources.includes("mt-osm")
					: registry.id === "mt-pharmacies"
						? activitySources.includes("mt-ma")
						: true),
		)
		.map((registry) => ({ name: registry.name, attribution: registry.attribution ?? "" }));
}

/**
 * The places' and addresses' sources of every Dutch page: CBS's municipalities (CC BY 4.0) and
 * the BAG through PDOK's location server (CC0 1.0).
 */
export const NL_PLACE_SOURCE_IDS: readonly string[] = ["nl-cbs-gebieden", "nl-pdok-bag"];

/**
 * The sources a Dutch page is built from, with the credit each asks for: its list (the IGJ
 * register of established pharmacists under CC0 1.0, or RIVM's hospital locations with "Bron:
 * VZinfo.nl, RIVM": the site's source is the registry's id), CBS's municipalities and the BAG.
 */
export function dutchSourcesOf(
	activitySources: readonly (string | undefined)[],
): { name: string; attribution: string }[] {
	const listed = activitySources.filter((source): source is string => Boolean(source));
	if (listed.length === 0) return [];
	const ids = new Set([...listed, ...NL_PLACE_SOURCE_IDS]);
	return netherlands.registries
		.filter((registry) => ids.has(registry.id) && registry.attribution)
		.map((registry) => ({ name: registry.name, attribution: registry.attribution ?? "" }));
}

/** The places' source of every Belgian page: GeoNames' provinces, municipalities and postcodes. */
export const BE_PLACE_SOURCE_IDS: readonly string[] = ["be-geonames"];

/**
 * The sources a Belgian page is built from, with the credit each asks for, in the page's language
 * where its publisher words it in that language (`attributions`): its list (Flanders' care
 * facilities, "Bron: VAZG", or AViQ's establishments for older people, CC BY 4.0) and GeoNames'
 * places.
 */
export function belgianSourcesOf(
	activitySources: readonly (string | undefined)[],
	language: string,
): { name: string; attribution: string }[] {
	const listed = activitySources.filter((source): source is string => Boolean(source));
	if (listed.length === 0) return [];
	const ids = new Set([...listed, ...BE_PLACE_SOURCE_IDS]);
	return belgium.registries
		.filter((registry) => ids.has(registry.id) && registry.attribution)
		.map((registry) => ({
			name: registry.name,
			attribution: registry.attributions?.[language] ?? registry.attribution ?? "",
		}));
}

/**
 * The sources a Danish page is built from, with the credit each asks for: the Medicines Agency's
 * list of the units that dispense prescriptions ("Kilde: Lægemiddelstyrelsen", as its permission
 * to use and quote its content asks) and GeoNames' places and postcodes (CC BY 4.0). Every page
 * carries both.
 */
export function danishSourcesOf(
	activitySources: readonly (string | undefined)[],
): { name: string; attribution: string }[] {
	if (!activitySources.some(Boolean)) return [];
	return denmark.registries
		.filter((registry) => registry.id !== "geonames" && registry.attribution)
		.map((registry) => ({ name: registry.name, attribution: registry.attribution ?? "" }));
}

/** GeoNames' places, which place every Slovak page. */
export const SK_PLACE_SOURCE_IDS: readonly string[] = ["sk-geonames"];

/**
 * The sources a Slovak page is built from, with the credit each asks for: the region's eVÚC layer
 * its facility comes from (the Banská Bystrica region's under CC BY, the Trnava region's under CC
 * BY 4.0), and GeoNames' places (CC BY 4.0), which place every page.
 */
export function slovakSourcesOf(
	activitySources: readonly (string | undefined)[],
): { name: string; attribution: string }[] {
	const listed = activitySources.filter((source): source is string => Boolean(source));
	if (listed.length === 0) return [];
	const ids = new Set([...listed, ...SK_PLACE_SOURCE_IDS]);
	return slovakia.registries
		.filter((registry) => ids.has(registry.id) && registry.attribution)
		.map((registry) => ({ name: registry.name, attribution: registry.attribution ?? "" }));
}

/**
 * The sources an Icelandic page is built from, with the credit each asks for: the Medicines
 * Agency's list its page comes from, cited by its subpage ("Heimild: Lyfjastofnun,
 * island.is/s/lyfjastofnun/apotek", as the agency's legal disclaimer asks), and GeoNames' places
 * and postcodes (CC BY 4.0).
 */
export function icelandicSourcesOf(
	activitySources: readonly (string | undefined)[],
): { name: string; attribution: string }[] {
	const sources = new Set(activitySources.filter(Boolean));
	if (sources.size === 0) return [];
	return iceland.registries
		.filter(
			(registry) =>
				registry.attribution &&
				registry.id !== "geonames" &&
				(registry.id === "is-geonames" || sources.has(registry.id)),
		)
		.map((registry) => ({ name: registry.name, attribution: registry.attribution ?? "" }));
}

/** The sources of the HSE's Health Atlas, a March 2020 snapshot (`IE_HSE_ATLAS_DATE`). */
export const IE_HSE_SOURCES: ReadonlySet<string> = new Set([
	"ie-hse-hospitals",
	"ie-hse-health-centres",
]);

/**
 * The open-data sources of a page in a market whose licences require their attribution
 * (Austria's and Czechia's CC BY 4.0, the UK's OGL, Spain's Ministry of Health and IGN, Italy's
 * IODL 2.0 and CC BY 4.0, Germany's Destatis, CC BY 4.0 and dl-de/by-2-0 sources, Slovenia's
 * CC BY 4.0 lists and places); empty for
 * IODL 2.0 and CC BY 4.0, Germany's Destatis, CC BY 4.0 and dl-de/by-2-0 sources, Switzerland's,
 * Estonia's CC BY-NC-SA 3.0, CC0 and Land Board sources, Ireland's re-use conditions and CC BY 4.0, Lithuania's CC BY 4.0,
 * Sweden's CC BY 4.0 and CC0 lists, Malta's CC BY 4.0, the Netherlands' CC0, RIVM and CC BY 4.0
 * sources, Belgium's free-reuse and CC BY 4.0 lists, Slovakia's regional CC BY layers and GeoNames, Denmark's Medicines Agency list and GeoNames, Iceland's Medicines Agency lists and GeoNames); empty for
 * France, whose provenance line is the catalog's. `sourceDate` dates Spain's REGCESS line,
 * Italy's list and the obtaining of Poland's register, `producedAt` the production of Poland's.
 */
export function openDataSourcesOf(
	country: string,
	activities: Parameters<typeof ukSourcesOf>[0],
	sourceDate: string | null = null,
	{
		language = "de",
		sources = [],
		producedAt = null,
		dates = {},
		swissYear = CH_HOSPITAL_FIGURES_YEAR,
	}: {
		language?: string;
		swissYear?: number;
		sources?: readonly string[];
		producedAt?: string | null;
		/** Slovenia, Croatia and Spain: the date of each list's data, by source id. */
		dates?: Readonly<Record<string, string>>;
	} = {},
): { name: string; attribution: string }[] {
	if (country === "AT") return austrianSourcesOf(activities.map((activity) => activity.source));
	if (country === "GB") return ukSourcesOf(activities);
	if (country === "CZ") return activities.length > 0 ? czechSourcesOf() : [];
	if (country === "LT") return activities.length > 0 ? lithuanianSourcesOf() : [];
	if (country === "ES") {
		// `sources`: the sources of the page's points; `dates`: the date of each source's data.
		return activities.length > 0
			? spanishSourcesOf(
					sourceDate,
					sources,
					dates,
					activities.flatMap((activity) => (activity.source ? [activity.source] : [])),
				)
			: [];
	}
	if (country === "IT") {
		// `sourceDate` is the import's day, `dates` the date of each list's file; `sources` the
		// regional lists credited on the page.
		return activities.length > 0
			? italianSourcesOf(
					[...activities.map((activity) => activity.source), ...sources],
					sourceDate,
					dates,
				)
			: [];
	}
	if (country === "DE") return germanSourcesOf(activities.map((activity) => activity.source));
	if (country === "EE") return estonianSourcesOf(activities.map((activity) => activity.source));
	if (country === "FI") return finnishSourcesOf(activities.map((activity) => activity.source));
	if (country === "PL") {
		// `sourceDate` is the import's day (the time of obtaining), `producedAt` the register's report's.
		return activities.length > 0 ? polishSourcesOf(producedAt, sourceDate) : [];
	}
	if (country === "NO") return norwegianSourcesOf(activities.map((activity) => activity.source));
	if (country === "IE") return irishSourcesOf(activities.map((activity) => activity.source));
	if (country === "SI") {
		return slovenianSourcesOf(
			activities.map((activity) => activity.source),
			dates,
		);
	}
	if (country === "HR") {
		return croatianSourcesOf(
			activities.map((activity) => activity.source),
			dates,
		);
	}
	if (country === "CY") return cypriotSourcesOf(activities.map((activity) => activity.source));
	if (country === "LV") return latvianSourcesOf(activities.map((activity) => activity.source));
	if (country === "SE") return swedishSourcesOf(activities.map((activity) => activity.source));
	if (country === "MT") return malteseSourcesOf(activities.map((activity) => activity.source));
	if (country === "NL") return dutchSourcesOf(activities.map((activity) => activity.source));
	if (country === "DK") return danishSourcesOf(activities.map((activity) => activity.source));
	if (country === "SK") return slovakSourcesOf(activities.map((activity) => activity.source));
	if (country === "IS") return icelandicSourcesOf(activities.map((activity) => activity.source));
	if (country === "BE") {
		return belgianSourcesOf(
			activities.map((activity) => activity.source),
			language,
		);
	}
	if (country === "CH") {
		return activities.length > 0
			? swissSourcesOf(
					[...activities.map((activity) => activity.source), ...sources],
					language,
					sourceDate,
					swissYear,
				)
			: [];
	}
	return [];
}

/**
 * True when a listing is Latvia's GP practices: only the practices whose address the Ministry of
 * the Interior's list gives are listed (about a quarter of the National Health Service's), which
 * its pages say under the title.
 */
export function gpCoverageNoteOf(locale: Locale, listingSlug: string): boolean {
	return marketOf(locale) === "LV" && listingSlug === LV_PROFESSIONS[LV_GP_PRACTICE]?.slug;
}

/** The `Listing` key of each German listing whose lists are regional, and their Länder. */
const DE_REGIONAL_LISTINGS: readonly {
	profession: string;
	key: "pharmacyCoverage" | "careHomeCoverage" | "hospiceCoverage";
	states: readonly string[];
}[] = [
	{ profession: DE_PHARMACY, key: "pharmacyCoverage", states: DE_PHARMACY_STATES },
	{ profession: DE_CARE_HOME, key: "careHomeCoverage", states: DE_CARE_HOME_STATES },
	{ profession: DE_HOSPICE, key: "hospiceCoverage", states: DE_HOSPICE_STATES },
];

/**
 * The Länder a German listing covers and its `Listing` key, the Länder in the locale's words
 * ("Thüringen, Brandenburg und Berlin"), when the listing's lists are the Länder's own: the
 * pharmacies (Thuringia, Brandenburg, Berlin), the care homes (Berlin, Brandenburg, Hamburg,
 * North Rhine-Westphalia, Thuringia) and the hospices (Berlin, Thuringia), whose authorities
 * publish their lists as open data. Null for any other listing.
 */
export function germanCoverageOf(
	locale: Locale,
	listingSlug: string,
): { key: "pharmacyCoverage" | "careHomeCoverage" | "hospiceCoverage"; places: string } | null {
	if (marketOf(locale) !== "DE") return null;
	const regional = DE_REGIONAL_LISTINGS.find(
		(entry) => DE_PROFESSIONS[entry.profession]?.slug === listingSlug,
	);
	if (!regional) return null;
	return {
		key: regional.key,
		places: new Intl.ListFormat(locale, { type: "conjunction" }).format(
			regional.states.map((code) => DE_STATES[code] ?? code),
		),
	};
}

/**
 * What a listing of a locale's market covers when it does not cover the whole country, as a
 * catalog key of `Listing` and the places in the locale's words: Germany's pharmacies, care homes
 * and hospices, listed for the Länder that publish an open list (`pharmacyCoverage`,
 * `careHomeCoverage`, `hospiceCoverage`), and Sweden's health centres, listed for the regions
 * that publish theirs under an open licence (`healthCentreCoverage`, "Västra Götalands län").
 * Null for a listing that covers its whole market.
 */
export function listingCoverageOf(
	locale: Locale,
	listingSlug: string,
): {
	key: "pharmacyCoverage" | "careHomeCoverage" | "hospiceCoverage" | "healthCentreCoverage";
	places: string;
} | null {
	const german = germanCoverageOf(locale, listingSlug);
	if (german) return german;
	if (marketOf(locale) !== "SE" || listingSlug !== SE_PROFESSIONS[SE_HEALTH_CENTRE]?.slug) {
		return null;
	}
	return {
		key: "healthCentreCoverage",
		places: new Intl.ListFormat(locale, { type: "conjunction" }).format(
			SE_HEALTH_CENTRE_COUNTIES.map((code) => SE_COUNTIES[code] ?? code),
		),
	};
}
