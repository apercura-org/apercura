import { DE_POSTCODE, formatPhoneDe, toE164De } from "../phone-de";
import { DE_ID_SCHEMES, type DeIdScheme, isValidDeSourceId } from "../slugs";
import {
	DE_DEFAULT_PROFESSIONS,
	DE_PROFESSIONS,
	deListingSlugFor,
	isDeListingSlug,
} from "../taxonomy/de";
import type { CountryAdapter, IdentifierScheme } from "./types";

const CC_BY_4 = "Creative Commons Namensnennung 4.0 International (CC BY 4.0)";
const CC_BY_4_URL = "https://creativecommons.org/licenses/by/4.0/deed.de";
const DL_DE_BY_2 = "Datenlizenz Deutschland – Namensnennung – Version 2.0 (dl-de/by-2-0)";
const DL_DE_BY_2_URL = "https://www.govdata.de/dl-de/by-2-0";
const DL_DE_ZERO_2 = "Datenlizenz Deutschland – Zero – Version 2.0 (dl-de/zero-2-0)";
const DL_DE_ZERO_2_URL = "https://www.govdata.de/dl-de/zero-2-0";
const ODBL = "Open Data Commons Open Database License (ODbL) 1.0";
const ODBL_URL = "https://opendatacommons.org/licenses/odbl/1-0/";
/** Destatis's terms, printed on every edition: reproduction and distribution with the source. */
const DESTATIS_TERMS =
	"Vervielfältigung und Verbreitung, auch auszugsweise, mit Quellenangabe gestattet";

/**
 * The edition year the source notes name (`© Statistisches Bundesamt (Destatis), 2026`): the
 * year the directory of hospitals (reporting year 2024) and the municipalities' directory
 * (31 December 2025) were published. Raised with the editions the import reads.
 */
export const DESTATIS_YEAR = 2026;

/**
 * The reporting year of the directory of hospitals the import reads: the edition of 2026
 * describes the hospitals and clinics as they were on the 31st of December 2024 (its `KHV_2024`
 * sheet). The pages print that day as the data's own date, beside the import's (#287). An import
 * that reads a newer edition says so (`stats.sources.khv.editionAhead`): raise this with it, and
 * review the closures (`sources/de/closures.ts` in @apercura/etl). Until then the pages give the
 * older day, never a newer one than the data's.
 */
export const DESTATIS_REPORTING_YEAR = 2024;

/** The day the directory describes, `YYYY-MM-DD`. */
export const DESTATIS_AS_OF = `${DESTATIS_REPORTING_YEAR}-12-31`;

/**
 * The sixteen Länder by their official code (Amtlicher Gemeindeschlüssel, AGS: the first two
 * digits of every Kreis and Gemeinde code).
 */
export const DE_STATES: Readonly<Record<string, string>> = {
	"01": "Schleswig-Holstein",
	"02": "Hamburg",
	"03": "Niedersachsen",
	"04": "Bremen",
	"05": "Nordrhein-Westfalen",
	"06": "Hessen",
	"07": "Rheinland-Pfalz",
	"08": "Baden-Württemberg",
	"09": "Bayern",
	"10": "Saarland",
	"11": "Berlin",
	"12": "Brandenburg",
	"13": "Mecklenburg-Vorpommern",
	"14": "Sachsen",
	"15": "Sachsen-Anhalt",
	"16": "Thüringen",
};

/**
 * The Länder whose pharmacies are listed: Thuringia, Brandenburg and Berlin, whose authorities
 * publish their lists of pharmacies as open data (Berlin's describes the 3rd of July 2024: its
 * date is printed). Every other Land's list is not open, or not current (Saarland's open list was
 * captured in March 2021), so the pharmacies' pages name these Länder.
 */
export const DE_PHARMACY_STATES: readonly string[] = ["16", "12", "11"];

/**
 * The Länder whose care homes are listed (#327): North Rhine-Westphalia (the Heimfinder NRW),
 * Berlin, Brandenburg, Hamburg and Thuringia, whose ministries publish their lists of care homes
 * as open data. The care homes' pages name these Länder.
 */
export const DE_CARE_HOME_STATES: readonly string[] = ["11", "12", "02", "05", "16"];

/** The Länder whose hospices are listed: Berlin and Thuringia. */
export const DE_HOSPICE_STATES: readonly string[] = ["11", "16"];

/** The day Berlin's list of pharmacies describes ("Stand 03.07.2024", LAGeSo). */
export const DE_BERLIN_PHARMACIES_AS_OF = "2024-07-03";

/**
 * The OpenStreetMap object a practice's key names (`DE-OSM`, #376: `n123456`), with the address of
 * its page and of its editor, so an error is fixed where the data comes from; null for any other
 * key.
 */
export function deOsmObject(
	nationalId: string,
): { type: "node" | "way" | "relation"; id: string; url: string; editUrl: string } | null {
	const match = /^([nwr])([1-9]\d{0,11})$/.exec(nationalId);
	if (!match?.[1] || !match[2]) return null;
	const type = ({ n: "node", w: "way", r: "relation" } as const)[match[1] as "n" | "w" | "r"];
	const id = match[2];
	return {
		type,
		id,
		url: `https://www.openstreetmap.org/${type}/${id}`,
		editUrl: `https://www.openstreetmap.org/edit?${type}=${id}`,
	};
}

/**
 * The Land whose list each regional source is, by registry id (the activities' sources): what
 * the search says a regional gap's covered Länder are (#287), from the lists, never from where
 * their facilities were placed. The directory of hospitals is national and absent here.
 */
export const DE_LIST_STATES: Readonly<Record<string, string>> = {
	"de-apo-th": "16",
	"de-apo-bb": "12",
	"de-apo-be": "11",
	"de-pfl-nw": "05",
	"de-pfl-be": "11",
	"de-hos-be": "11",
	"de-pfl-bb": "12",
	"de-pfl-hh": "02",
	"de-pfl-th": "16",
	"de-hos-th": "16",
};

/**
 * Germany has one time zone. A region code is a Land (`09`), a Kreis (`09162`) or a Gemeinde
 * (`09162000`) of a known Land; anything else is an error, never a guess.
 */
function timeZoneOfRegion(code: string): string {
	if (!/^\d{2}(?:\d{3}(?:\d{3})?)?$/.test(code) || !DE_STATES[code.slice(0, 2)]) {
		throw new RangeError(`Unknown German region "${code}"`);
	}
	return "Europe/Berlin";
}

const scheme = (id: DeIdScheme, name: string, issuer: string): IdentifierScheme => ({
	id,
	name,
	issuer,
	isValid: (value) => isValidDeSourceId(id, value),
});

/**
 * Germany, opened from the directory of hospitals and of prevention and rehabilitation clinics
 * that the statistical offices publish every year (Statistisches Bundesamt, "Verzeichnis der
 * Krankenhäuser und Vorsorge- oder Rehabilitationseinrichtungen"; reproduction allowed with the
 * source), the pharmacy lists of the Länder that publish one as open data (Thuringia under CC
 * BY 4.0, Brandenburg under dl-de/by-2-0, Berlin's of July 2024 under dl-de/zero-2-0) and the
 * care homes' and hospices' lists of North Rhine-Westphalia, Berlin, Brandenburg, Hamburg and
 * Thuringia (#327: dl-de/by-2-0, dl-de/zero-2-0, CC BY 4.0), placed in the Länder, Kreise and Gemeinden
 * of Destatis's municipalities' directory (GV-ISys) by their official code. The hospital
 * directory publishes no coordinates: a site is located at its Gemeinde's geographic centre, at
 * city precision. Germany's registers of doctors and dentists are not open
 * (docs/adr/0002-multi-country.md, "Germany"): the doctors', dentists', psychotherapists' and
 * physiotherapists' practices are OpenStreetMap's (#376, ODbL 1.0, "© OpenStreetMap
 * contributors"), each a practice under the name OpenStreetMap gives it, never a person, at its
 * mapped point, linking back to its object. The hospital directory's e-mail and web
 * addresses, operators' names, beds and pseudonymous ids are never stored, nor the care lists'
 * contact persons, e-mail addresses, operators and free places. No booking and no
 * e-identity claim: a facility claims its page with documents checked by an administrator.
 */
export const germany: CountryAdapter = {
	code: "DE",
	segment: "de",
	defaultLocale: "de",
	defaultTimeZone: "Europe/Berlin",
	timeZones: ["Europe/Berlin"],
	timeZoneOf: timeZoneOfRegion,
	registries: [
		{
			id: "de-destatis-khv",
			name: "Verzeichnis der Krankenhäuser und Vorsorge- oder Rehabilitationseinrichtungen",
			publisher:
				"Statistisches Bundesamt (Destatis), im Auftrag der Statistischen Ämter des Bundes und der Länder",
			url: "https://www.destatis.de/DE/Themen/Gesellschaft-Umwelt/Gesundheit/Krankenhaeuser/Publikationen/_publikationen-innen-krankenhausverzeichnis.html",
			licence: DESTATIS_TERMS,
			licenceUrl: "https://www.destatis.de/DE/Service/Impressum/_inhalt.html",
			attribution: `© Statistisches Bundesamt (Destatis), ${DESTATIS_YEAR}`,
			// The directory describes the 31st of December of its reporting year, not the import's day.
			asOf: DESTATIS_AS_OF,
			provides: ["practitioners", "activities"],
		},
		{
			id: "de-destatis-gv",
			name: "Gemeindeverzeichnis-Informationssystem (GV-ISys): alle politisch selbständigen Gemeinden",
			publisher:
				"Statistisches Bundesamt (Destatis), im Auftrag der Statistischen Ämter des Bundes und der Länder",
			url: "https://www.destatis.de/DE/Themen/Laender-Regionen/Regionales/Gemeindeverzeichnis/_inhalt.html",
			licence: DESTATIS_TERMS,
			licenceUrl: "https://www.destatis.de/DE/Service/Impressum/_inhalt.html",
			attribution: `© Statistisches Bundesamt (Destatis), ${DESTATIS_YEAR}`,
			provides: ["places"],
		},
		{
			id: "de-apo-th",
			name: "Apotheken in Thüringen",
			publisher:
				"Thüringer Landesamt für Verbraucherschutz (TLV), über die Geodateninfrastruktur Thüringen (GDI-Th)",
			url: "https://registry.gdi-de.org/id/de.th.csw/259ef2fc-1c82-40cc-99c6-f5b9b1d3dbeb",
			licence: CC_BY_4,
			licenceUrl: CC_BY_4_URL,
			attribution: "© GDI-Th",
			provides: ["practitioners", "activities"],
		},
		{
			id: "de-apo-bb",
			name: "Standorte der Apotheken im Land Brandenburg",
			publisher:
				"Landesamt für Arbeitsschutz, Verbraucherschutz und Gesundheit Brandenburg (LAVG), über die Landesvermessung und Geobasisinformation Brandenburg (LGB)",
			url: "https://registry.gdi-de.org/id/de.bb.metadata/62474539-faa4-4d28-a7ab-74375cf826b4",
			licence: DL_DE_BY_2,
			licenceUrl: DL_DE_BY_2_URL,
			attribution:
				"© Landesamt für Arbeitsschutz, Verbraucherschutz und Gesundheit Brandenburg, dl-de/by-2-0 (Daten geändert)",
			provides: ["practitioners", "activities"],
		},
		{
			id: "de-apo-be",
			name: "Apothekenstandorte Berlin",
			publisher:
				"Senatsverwaltung für Wissenschaft, Gesundheit und Pflege Berlin, Datenbestand des Landesamtes für Gesundheit und Soziales (LAGeSo), über die GDI Berlin",
			url: "https://gdi.berlin.de/geonetwork/srv/ger/catalog.search#/metadata/b1377689-ce9c-4f1b-8bc4-5b37ed421dab",
			licence: DL_DE_ZERO_2,
			licenceUrl: DL_DE_ZERO_2_URL,
			// dl-de/zero asks for no attribution; the source is named all the same.
			attribution: "Senatsverwaltung für Wissenschaft, Gesundheit und Pflege Berlin / LAGeSo",
			// "Datenbestand des Landesamtes für Gesundheit und Soziales Berlin (LAGeSo), Stand
			// 03.07.2024": the list has not been updated since, whatever day it is read.
			asOf: DE_BERLIN_PHARMACIES_AS_OF,
			provides: ["practitioners", "activities"],
		},
		{
			id: "de-pfl-nw",
			name: "Heimfinder NRW",
			publisher:
				"Ministerium für Arbeit, Gesundheit und Soziales des Landes Nordrhein-Westfalen (MAGS), über den Kreis Viersen",
			url: "https://open.nrw/dataset/heimfinder_nrw_1616492841",
			licence: DL_DE_BY_2,
			licenceUrl: DL_DE_BY_2_URL,
			attribution:
				"© Ministerium für Arbeit, Gesundheit und Soziales des Landes Nordrhein-Westfalen (Heimfinder NRW), dl-de/by-2-0 (Daten geändert)",
			// Updated every day from the WTG notifications: the import's day is the data's.
			provides: ["practitioners", "activities"],
		},
		{
			id: "de-pfl-be",
			name: "Ausgewählte Pflege- und pflegeflankierende Angebote in Berlin",
			publisher:
				"Senatsverwaltung für Wissenschaft, Gesundheit und Pflege Berlin (Landespflegestrukturplanung), über die GDI Berlin",
			url: "https://gdi.berlin.de/geonetwork/srv/ger/catalog.search#/metadata/b0122abe-5bdc-4f1a-bfdf-7f544d99d81a",
			licence: DL_DE_ZERO_2,
			licenceUrl: DL_DE_ZERO_2_URL,
			attribution: "Senatsverwaltung für Wissenschaft, Gesundheit und Pflege Berlin",
			// The lineage: "Fachverfahren TOPqw - 15.01.2026".
			asOf: "2026-01-15",
			provides: ["practitioners", "activities"],
		},
		{
			id: "de-hos-be",
			name: "Ausgewählte Pflege- und pflegeflankierende Angebote in Berlin",
			publisher:
				"Senatsverwaltung für Wissenschaft, Gesundheit und Pflege Berlin (Landespflegestrukturplanung), über die GDI Berlin",
			url: "https://gdi.berlin.de/geonetwork/srv/ger/catalog.search#/metadata/b0122abe-5bdc-4f1a-bfdf-7f544d99d81a",
			licence: DL_DE_ZERO_2,
			licenceUrl: DL_DE_ZERO_2_URL,
			attribution: "Senatsverwaltung für Wissenschaft, Gesundheit und Pflege Berlin",
			asOf: "2026-01-15",
			provides: ["practitioners", "activities"],
		},
		{
			id: "de-pfl-bb",
			name: "Einrichtungs- und Pflegeschulverzeichnis – Pflegefonds Brandenburg",
			publisher: "Landesamt für Soziales und Versorgung des Landes Brandenburg (LASV)",
			url: "https://www.govdata.de/suche/daten/einrichtungs-und-pflegeschulverzeichnis-pflegefonds-brandenburg2bd2f",
			licence: DL_DE_ZERO_2,
			licenceUrl: DL_DE_ZERO_2_URL,
			attribution: "Landesamt für Soziales und Versorgung des Landes Brandenburg (LASV)",
			// "Stand: 31.12.2025", the dataset's own description.
			asOf: "2025-12-31",
			provides: ["practitioners", "activities"],
		},
		{
			id: "de-pfl-hh",
			name: "Vollstationäre Pflegeeinrichtungen Hamburg",
			publisher:
				"Freie und Hansestadt Hamburg, Behörde für Arbeit, Gesundheit, Soziales, Familie und Integration",
			url: "https://geodienste.hamburg.de/HH_WFS_Vollstationaere_Pflegeeinrichtungen?service=WFS&request=GetCapabilities",
			licence: DL_DE_BY_2,
			licenceUrl: DL_DE_BY_2_URL,
			// The capabilities' own Quellenvermerk.
			attribution:
				"Freie und Hansestadt Hamburg, Behörde für Arbeit, Gesundheit, Soziales, Familie und Integration, dl-de/by-2-0 (Daten geändert)",
			// Updated every month: the import's day is the data's.
			provides: ["practitioners", "activities"],
		},
		{
			id: "de-pfl-th",
			name: "Alten- und Pflegeheime in Thüringen",
			publisher:
				"Thüringer Ministerium für Soziales, Gesundheit, Arbeit und Familie (TMSGAF), über die Geodateninfrastruktur Thüringen (GDI-Th)",
			url: "https://registry.gdi-de.org/id/de.th.csw/e127d42c-3a44-40d7-9739-9efab7ea6f5d",
			licence: CC_BY_4,
			licenceUrl: CC_BY_4_URL,
			attribution: "© GDI-Th",
			// The files of December 2023 (record created 2023-12-01, files written 2023-12-05).
			asOf: "2023-12",
			provides: ["practitioners", "activities"],
		},
		{
			id: "de-hos-th",
			name: "Hospizstandorte und Hilfsangebote in Thüringen",
			publisher:
				"Thüringer Hospiz- und Palliativverband, über die Geodateninfrastruktur Thüringen (GDI-Th)",
			url: "https://registry.gdi-de.org/id/de.th.csw/ef22d885-56c7-439e-9787-50e1d70f91cb",
			licence: CC_BY_4,
			licenceUrl: CC_BY_4_URL,
			attribution: "© GDI-Th",
			// The record's revision of the 1st of April 2026.
			asOf: "2026-04-01",
			provides: ["practitioners", "activities"],
		},
		{
			// #376: the practices, read from an Overpass API server at every run (`sources/de/osm.ts`
			// in @apercura/etl). A derivative database of OpenStreetMap's, offered under the same
			// licence: the data page links its export (`/exports/de-openstreetmap.csv`).
			id: "de-osm",
			name: "OpenStreetMap",
			publisher: "OpenStreetMap-Mitwirkende (OpenStreetMap Foundation)",
			url: "https://www.openstreetmap.org/copyright",
			licence: ODBL,
			licenceUrl: ODBL_URL,
			// The credit the OpenStreetMap Foundation asks for, the licence named.
			attribution: "© OpenStreetMap contributors, ODbL",
			// Read at every run: the import's day is the data's.
			provides: ["practitioners", "activities"],
		},
	],
	practitionerIds: [
		scheme("DE-KHV", "Hospital site key (derived)", "Apercura, from the Destatis directory"),
		scheme(
			"DE-RHV",
			"Prevention or rehabilitation clinic key (derived)",
			"Apercura, from the Destatis directory",
		),
		scheme("DE-APO-TH", "Pharmacy file number", "Freistaat Thüringen"),
		scheme("DE-APO-BB", "Pharmacy key (derived)", "Apercura, from Brandenburg's list"),
		scheme("DE-APO-BE", "Pharmacy key (derived)", "Apercura, from Berlin's list"),
		scheme("DE-PFL-NW", "Care home key (derived)", "Apercura, from the Heimfinder NRW"),
		scheme(
			"DE-PFL-BE",
			"Institutionskennzeichen (IK)",
			"Arbeitsgemeinschaft Institutionskennzeichen",
		),
		scheme(
			"DE-HOS-BE",
			"Institutionskennzeichen (IK)",
			"Arbeitsgemeinschaft Institutionskennzeichen",
		),
		scheme("DE-PFL-BB", "Care home key (derived)", "Apercura, from Brandenburg's Pflegefonds list"),
		scheme("DE-PFL-HH", "Care home key (derived)", "Apercura, from Hamburg's list"),
		scheme("DE-PFL-TH", "Care home key (derived)", "Apercura, from Thuringia's list"),
		scheme("DE-HOS-TH", "Hospice key (derived)", "Apercura, from Thuringia's list"),
		scheme("DE-OSM", "OpenStreetMap object (type and id)", "OpenStreetMap contributors"),
	],
	taxonomy: {
		professions: DE_PROFESSIONS,
		defaultProfessions: DE_DEFAULT_PROFESSIONS,
		listingSlugFor: deListingSlugFor,
		isListingSlug: isDeListingSlug,
	},
	phone: { callingCodes: ["49"], toE164: (raw) => toE164De(raw), format: formatPhoneDe },
	address: {
		postcode: DE_POSTCODE,
		// A German address: the street and number, then the postcode and the town (`24939 Flensburg`).
		lines: ({ street, postcode, city }) =>
			[street, [postcode, city].filter(Boolean).join(" ")].filter((line): line is string =>
				Boolean(line),
			),
	},
	legalPages: [
		{
			id: "legal-notice",
			pathname: "/mentions-legales",
			basis:
				"Digitale-Dienste-Gesetz (DDG) § 5; Medienstaatsvertrag (MStV) § 18 Abs. 2 for journalistic and editorial content",
		},
		{
			id: "privacy",
			pathname: "/confidentialite",
			basis: "DSGVO Art. 13, 14 und 21; Bundesdatenschutzgesetz (BDSG)",
		},
		{ id: "terms", pathname: "/conditions", basis: "Nutzungsbedingungen des Dienstes" },
		{
			id: "accessibility",
			pathname: "/accessibilite",
			basis:
				"Voluntary statement: the Barrierefreiheitsstärkungsgesetz (BFSG) does not cover a free directory; BITV 2.0 binds federal public bodies",
		},
	],
	healthDataHosting: {
		regime: "DSGVO and BDSG",
		basis:
			"No hosting certification for a directory: DSGVO and BDSG; § 393 SGB V (cloud processing of social and health data, BSI C5) binds statutory health insurance providers and their processors, which a directory without booking is not",
		url: "https://www.gesetze-im-internet.de/sgb_5/__393.html",
	},
	features: { directory: true, booking: false, eIdentityClaim: false },
};

/** The identifier schemes of the German market, as stored in `directory.practitioners.id_scheme`. */
export const DE_SCHEME_IDS = Object.keys(DE_ID_SCHEMES) as DeIdScheme[];
