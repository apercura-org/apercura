import { formatPhoneIt, IT_POSTCODE, toE164It } from "../phone-it";
import { IT_ID_SCHEMES, type ItIdScheme, isValidItSourceId } from "../slugs";
import {
	IT_DEFAULT_PROFESSIONS,
	IT_PROFESSIONS,
	isItListingSlug,
	itListingSlugFor,
} from "../taxonomy/it";
import { geonamesSource } from "./geonames";
import type { CountryAdapter, IdentifierScheme } from "./types";

const IODL = "Italian Open Data Licence v2.0 (IODL 2.0)";
const IODL_URL = "https://www.dati.gov.it/iodl/2.0/";
const CC_BY = "CC BY 4.0";
const CC_BY_URL = "https://creativecommons.org/licenses/by/4.0/deed.it";
const CC0 = "CC0 1.0";
const CC0_URL = "https://creativecommons.org/publicdomain/zero/1.0/deed.it";

/**
 * The reference date of ISTAT's boundaries in use (1 January of the year), as their name gives
 * it ("Confini delle unità amministrative a fini statistici al 1° gennaio 2026").
 */
export const ISTAT_BOUNDARIES_YEAR = 2026;

/**
 * The year of the latest hospital bed counts the ministry publishes (a dataset per year, on 1
 * January of it: "Posti letto per struttura ospedaliera 2023"); the import looks for newer ones
 * first.
 */
export const IT_HOSPITAL_BEDS_YEAR = 2023;

/**
 * The twenty regions by ISTAT code (`COD_REG`, two digits). The Ministry of Health's lists
 * write a region as ten times its ISTAT code (`010` Piemonte, `120` Lazio), with Trentino-Alto
 * Adige's two autonomous provinces apart (`041` Bolzano, `042` Trento): `itRegionOfMinistryCode`.
 */
export const IT_REGIONS: Readonly<Record<string, string>> = {
	"01": "Piemonte",
	"02": "Valle d'Aosta/Vallée d'Aoste",
	"03": "Lombardia",
	"04": "Trentino-Alto Adige/Südtirol",
	"05": "Veneto",
	"06": "Friuli-Venezia Giulia",
	"07": "Liguria",
	"08": "Emilia-Romagna",
	"09": "Toscana",
	"10": "Umbria",
	"11": "Marche",
	"12": "Lazio",
	"13": "Abruzzo",
	"14": "Molise",
	"15": "Campania",
	"16": "Puglia",
	"17": "Basilicata",
	"18": "Calabria",
	"19": "Sicilia",
	"20": "Sardegna",
};

/**
 * The ISTAT region (`12`) of a region code of the Ministry of Health's lists (`120`, or `041`
 * and `042` for the autonomous provinces of Bolzano and Trento), or null when it names none.
 */
export function itRegionOfMinistryCode(code: string): string | null {
	const value = code.trim();
	if (!/^\d{3}$/.test(value)) return null;
	if (value === "041" || value === "042") return "04";
	if (!value.endsWith("0")) return null;
	const region = value.slice(0, 2);
	return IT_REGIONS[region] ? region : null;
}

/**
 * Italy has one time zone. A region code is an ISTAT region (`12`), province or metropolitan
 * city (`058`, `258`) or municipality (`058091`) code; any other one is an error, never a guess.
 */
function timeZoneOfRegion(code: string): string {
	if (/^\d{2}$/.test(code) ? !IT_REGIONS[code] : !/^\d{3}(?:\d{3})?$/.test(code)) {
		throw new RangeError(`Unknown Italian region code "${code}"`);
	}
	return "Europe/Rome";
}

const SCHEME_NAMES: Readonly<Record<ItIdScheme, { name: string; issuer: string }>> = {
	"IT-FARM": {
		name: "Ministerial pharmacy code (codice identificativo della farmacia)",
		issuer: "Ministero della Salute, Farmacie",
	},
	"IT-PFARM": {
		name: "Parapharmacy logistic-site code (codice identificativo del sito logistico)",
		issuer: "Ministero della Salute, Parafarmacie",
	},
	"IT-HSP": {
		name: "Hospital facility code of the HSP.11 model (codice struttura)",
		issuer: "Ministero della Salute, Posti letto per struttura ospedaliera",
	},
	"IT-PIE-STS": {
		name: "Structure code of the STS.11 model (codice struttura)",
		issuer: "Regione Piemonte, Strutture sanitarie pubbliche",
	},
	"IT-PIE-UP": {
		name: "Structure code of a private non-hospital structure (codice struttura)",
		issuer: "Regione Piemonte, Unità Produttive sanitarie private - Strutture non ospedaliere",
	},
	"IT-TN": {
		name: "Structure code of the STS.11 model (codice struttura)",
		issuer: "Azienda Provinciale per i Servizi Sanitari (Trento)",
	},
	"IT-BZ": {
		name: "Key of a place in the province's health layers (layer letter and code)",
		issuer: "Provincia autonoma di Bolzano, p_bz-Health",
	},
	"IT-CAL": {
		name: "Key derived from a facility's type, name and address (no code published)",
		issuer: "Regione Calabria, Registro delle strutture sanitarie private accreditate",
	},
};

const practitionerIds: IdentifierScheme[] = (Object.keys(IT_ID_SCHEMES) as ItIdScheme[]).map(
	(id) => ({ id, ...SCHEME_NAMES[id], isValid: (value) => isValidItSourceId(id, value) }),
);

/**
 * Italy, opened from the open data of the Ministry of Health (docs/adr/0002-multi-country.md,
 * "Italy"), under the Italian Open Data Licence 2.0: the pharmacies open to the public with
 * their branches and dispensaries, the parapharmacies (both lists daily), and the hospitals
 * and accredited private clinics of the yearly hospital bed counts, placed in ISTAT's regions,
 * provinces and municipalities by their ISTAT codes and located at their municipality's centre
 * (ISTAT boundaries, CC BY 4.0). Where a region or an autonomous province publishes an open list
 * (#331: Piemonte, Bolzano, Trento, Calabria under CC BY 4.0 or CC0), its outpatient clinics,
 * labs, nursing homes, consultori and other places have pages too, Bolzano's and Trento's at
 * their own point; Lombardy's, Tuscany's and those lists give the ministry's places phones and
 * points on a strict match. A page is a place, under the name its list publishes (a company name
 * can name its pharmacists or doctors: what follows a title or a company form is left out, and an
 * objection removes the page); the owner's VAT number is never stored. No
 * individual health worker is listed. No booking and no e-identity claim: a place claims its
 * page with documents checked by an administrator.
 */
export const italy: CountryAdapter = {
	code: "IT",
	segment: "it",
	defaultLocale: "it",
	defaultTimeZone: "Europe/Rome",
	timeZones: ["Europe/Rome"],
	timeZoneOf: timeZoneOfRegion,
	registries: [
		{
			id: "it-farmacie",
			name: "Farmacie",
			publisher: "Ministero della Salute",
			url: "https://www.dati.salute.gov.it/it/dataset/farmacie/",
			licence: IODL,
			licenceUrl: IODL_URL,
			attribution: "Fonte: Ministero della Salute, Farmacie, IODL 2.0",
			provides: ["practitioners", "activities"],
		},
		{
			id: "it-parafarmacie",
			name: "Parafarmacie",
			publisher: "Ministero della Salute",
			url: "https://www.dati.salute.gov.it/it/dataset/parafarmacie/",
			licence: IODL,
			licenceUrl: IODL_URL,
			attribution: "Fonte: Ministero della Salute, Parafarmacie, IODL 2.0",
			provides: ["practitioners", "activities"],
		},
		{
			id: "it-posti-letto",
			name: "Posti letto per struttura ospedaliera",
			publisher: "Ministero della Salute",
			url: `https://www.dati.salute.gov.it/it/dataset/posti-letto-struttura-ospedaliera-${IT_HOSPITAL_BEDS_YEAR}/`,
			licence: IODL,
			licenceUrl: IODL_URL,
			attribution: "Fonte: Ministero della Salute, Posti letto per struttura ospedaliera, IODL 2.0",
			provides: ["practitioners", "activities"],
		},
		// The regional lists (#331): places the ministry does not list, phones and points.
		{
			id: "it-piemonte-strutture",
			name: "Strutture sanitarie pubbliche",
			publisher: "Regione Piemonte",
			url: "https://www.dati.gov.it/view-dataset/dataset?id=70d75dbd-c84f-4704-bb3a-e67e2dbfed67",
			licence: CC_BY,
			licenceUrl: CC_BY_URL,
			attribution: "Fonte: Regione Piemonte, Strutture sanitarie pubbliche, CC BY 4.0",
			provides: ["practitioners", "activities"],
		},
		{
			id: "it-piemonte-residenze",
			name: "Unità Produttive sanitarie private - Strutture non ospedaliere",
			publisher: "Regione Piemonte",
			url: "https://www.dati.gov.it/view-dataset/dataset?id=e3feb658-0fde-4ee2-a15d-234235f6b6bd",
			licence: CC_BY,
			licenceUrl: CC_BY_URL,
			attribution:
				"Fonte: Regione Piemonte, Unità Produttive sanitarie private - Strutture non ospedaliere, CC BY 4.0",
			provides: ["practitioners", "activities"],
		},
		{
			id: "it-bolzano",
			name: "Case di cura e riposo, Consultori familiari, Sedi distretti sanitari, Farmacie, Ospedali",
			publisher: "Provincia autonoma di Bolzano",
			url: "https://data.civis.bz.it/it/dataset/case-di-cura-e-riposo",
			licence: CC0,
			licenceUrl: CC0_URL,
			attribution: "Fonte: Provincia autonoma di Bolzano, servizi geografici p_bz-Health, CC0 1.0",
			provides: ["practitioners", "activities"],
		},
		{
			id: "it-trento",
			name: "Strutture sanitarie pubbliche e accreditate",
			publisher: "Azienda Provinciale per i Servizi Sanitari (APSS)",
			url: "https://dati.trentino.it/dataset/strutture-sanitarie-dell-azienda-sanitaria-e-convenzionate",
			licence: CC_BY,
			licenceUrl: CC_BY_URL,
			attribution:
				"Fonte: Azienda Provinciale per i Servizi Sanitari, Strutture sanitarie pubbliche e accreditate, CC BY 4.0",
			provides: ["practitioners", "activities"],
		},
		{
			id: "it-lombardia-ricoveri",
			name: "Elenco Strutture di Ricovero (RIC)",
			publisher: "Regione Lombardia",
			url: "https://www.dati.lombardia.it/d/bxt2-8ckt",
			licence: CC0,
			licenceUrl: CC0_URL,
			attribution: "Fonte: Regione Lombardia, Elenco Strutture di Ricovero (RIC), CC0 1.0",
			provides: ["activities"],
		},
		{
			id: "it-toscana-farmacie",
			name: "Farmacie",
			publisher: "Regione Toscana",
			url: "https://dati.toscana.it/dataset/farmacie",
			licence: CC_BY,
			licenceUrl: CC_BY_URL,
			attribution: "Fonte: Regione Toscana, Farmacie, CC BY 4.0",
			provides: ["activities"],
		},
		{
			id: "it-calabria",
			name: "Registro delle strutture sanitarie private accreditate",
			publisher: "Regione Calabria",
			url: "https://dati.regione.calabria.it/opendata/dataset/registro-delle-strutture-sanitarie-private-accreditate",
			licence: CC_BY,
			licenceUrl: CC_BY_URL,
			attribution:
				"Fonte: Regione Calabria, Registro delle strutture sanitarie private accreditate, CC BY 4.0",
			provides: ["practitioners", "activities"],
		},
		// The rotas of pharmacies on duty (`etl:duty`, every hour): no page of their own, the slots
		// of `directory.pharmacy_duty`, each with the hours it gives. Kept current: no `asOf`.
		{
			id: "it-fvg-farmacie-turno",
			name: "Farmacie",
			publisher:
				"Regione Autonoma Friuli Venezia Giulia, Direzione Centrale Salute, Politiche Sociali e Disabilità",
			url: "https://www.dati.friuliveneziagiulia.it/Salute/Farmacie/jbxd-m6xe",
			licence: IODL,
			licenceUrl: IODL_URL,
			attribution:
				"Fonte: Regione Autonoma Friuli Venezia Giulia, Direzione Centrale Salute, Politiche Sociali e Disabilità, Farmacie, IODL 2.0",
			provides: ["duty"],
		},
		{
			id: "it-firenze-turni-farmacie",
			name: "Turni Farmacie",
			publisher: "Comune di Firenze, Direzione Servizi Sociali",
			url: "https://dati.toscana.it/dataset/cac33ab9-7331-4ecc-a365-712e6913da08",
			licence: CC_BY,
			licenceUrl: CC_BY_URL,
			attribution:
				"Fonte: Comune di Firenze, Direzione Servizi Sociali, Turni Farmacie, CC BY 4.0; con modifiche di Apercura",
			provides: ["duty"],
		},
		{
			id: "it-istat",
			name: `Confini delle unità amministrative a fini statistici al 1° gennaio ${ISTAT_BOUNDARIES_YEAR}`,
			publisher: "Istituto Nazionale di Statistica (Istat)",
			url: "https://www.istat.it/notizia/confini-delle-unita-amministrative-a-fini-statistici-al-1-gennaio-2018-2/",
			licence: "CC BY 4.0",
			licenceUrl: "https://creativecommons.org/licenses/by/4.0/deed.it",
			attribution: `Fonte: Istat, Confini delle unità amministrative a fini statistici al 1° gennaio ${ISTAT_BOUNDARIES_YEAR}, CC BY 4.0 (centroidi dei comuni calcolati da Apercura)`,
			provides: ["places"],
		},
		// The other names of its places, which the search finds them by (`etl:place-names`): the
		// frazioni and main localities of a comune named otherwise (Lampedusa, #347).
		geonamesSource("CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/deed.it"),
	],
	practitionerIds,
	taxonomy: {
		professions: IT_PROFESSIONS,
		defaultProfessions: IT_DEFAULT_PROFESSIONS,
		listingSlugFor: itListingSlugFor,
		isListingSlug: isItListingSlug,
	},
	phone: { callingCodes: ["39"], toE164: (raw) => toE164It(raw), format: formatPhoneIt },
	address: {
		postcode: IT_POSTCODE,
		// An Italian address: the street and number, then the CAP and the municipality
		// (`00184 Roma`).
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
				"D.Lgs. 70/2003 (information society services and electronic commerce), article 7; D.P.R. 633/1972, article 35 (VAT number on the website)",
		},
		{
			id: "privacy",
			pathname: "/confidentialite",
			basis:
				"GDPR articles 13, 14 and 21; Codice in materia di protezione dei dati personali (D.Lgs. 196/2003, as amended by D.Lgs. 101/2018)",
		},
		{ id: "terms", pathname: "/conditions", basis: "Terms of use of the service" },
		{
			id: "accessibility",
			pathname: "/accessibilite",
			basis:
				"Voluntary statement: Legge 4/2004 (Legge Stanca) binds public administrations and the largest private companies",
		},
	],
	healthDataHosting: {
		regime: "GDPR and Codice privacy",
		basis:
			"No hosting certification: GDPR and D.Lgs. 196/2003 as amended by D.Lgs. 101/2018 (Codice privacy); the Garante's rules on health data bind the controllers of care records",
		url: "https://www.garanteprivacy.it/",
	},
	features: { directory: true, booking: false, eIdentityClaim: false },
};
