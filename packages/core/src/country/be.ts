import { BE_POSTCODE, formatPhoneBe, toE164Be } from "../phone-be";
import { BE_ID_SCHEMES, type BeIdScheme, isValidBeSourceId } from "../slugs";
import {
	BE_DEFAULT_PROFESSIONS,
	BE_PROFESSIONS,
	beListingSlugFor,
	isBeListingSlug,
} from "../taxonomy/be";
import { BE_PROVINCES } from "./be-places";
import { geonamesSource } from "./geonames";
import type { CountryAdapter, IdentifierScheme } from "./types";

/** The Flemish licence of free reuse, which Flanders' care facilities are published under. */
const FREE_REUSE = "Modellicentie voor gratis hergebruik (Vlaamse overheid, v1.0)";
const FREE_REUSE_URL =
	"https://www.vlaanderen.be/digitaal-vlaanderen/onze-oplossingen/open-data/voorwaarden-voor-het-hergebruik-van-overheidsinformatie/modellicentie-gratis-hergebruik";
const CC_BY_4 = "Creative Commons Attribution 4.0 International (CC BY 4.0)";
const CC_BY_4_URL = "https://creativecommons.org/licenses/by/4.0/";
/**
 * INAMI/RIZIV's terms of re-use of its website's information (its disclaimer): "Sauf mention
 * contraire, les informations que vous trouvez sur le site web de l'INAMI sont libres de droit.
 * Les informations peuvent être utilisées gratuitement mais moyennant mention de la source."
 */
const INAMI_REUSE = "INAMI/RIZIV: libres de droit, moyennant mention de la source";
const INAMI_REUSE_URL = "https://www.inami.fgov.be/fr/disclaimer";

export {
	BE_BRUSSELS_MUNICIPALITIES,
	BE_GERMAN_MUNICIPALITIES,
	BE_PROVINCE_NAMES,
	BE_PROVINCES,
	beMunicipalityName,
	beProvinceOfGeonames,
} from "./be-places";

/**
 * Belgium has one time zone. A region code is a province's NIS code (`10000`, `04000`) or a
 * municipality's five-digit NIS code (`44021`); anything else is an error, never a guess.
 */
function timeZoneOfRegion(code: string): string {
	if (!(BE_PROVINCES[code] || /^[1-9]\d{4}$/.test(code))) {
		throw new RangeError(`Unknown Belgian region "${code}"`);
	}
	return "Europe/Brussels";
}

const SCHEME_NAMES: Readonly<Record<BeIdScheme, { name: string; issuer: string }>> = {
	"BE-VAZG": {
		name: "Number of the care facility in CoBRHA (Departement Zorg), with a site key where it has several sites",
		issuer:
			"Departement Zorg (Vlaamse overheid), as its list of recognised care facilities prints it",
	},
	"BE-AVIQ": {
		name: "Number of the care home at the Public Service of Wallonia (SPW)",
		issuer: "AViQ, Direction des Aînés, as its list of establishments for older people prints it",
	},
	"BE-RIZIV": {
		name: "INAMI/RIZIV number of the community health centre (an institution's, never a person's)",
		issuer: "INAMI/RIZIV, as its list of the maisons médicales paid by the forfait prints it",
	},
};

const practitionerIds: IdentifierScheme[] = (Object.keys(BE_ID_SCHEMES) as BeIdScheme[]).map(
	(id) => ({ id, ...SCHEME_NAMES[id], isValid: (value) => isValidBeSourceId(id, value) }),
);

/**
 * Belgium, opened from the two open lists of places of care its regions publish:
 * - Flanders' care facilities recognised by the Department of Care ("Zorgvoorzieningen erkend door
 *   het Departement Zorg (gezondheidszorg en woonzorg)", OGC API of Digitaal Vlaanderen, monthly,
 *   Modellicentie voor gratis hergebruik, credit "Bron: VAZG"): its general and psychiatric
 *   hospitals, care homes, psychiatric care homes, mental-health centres and home nursing
 *   services, each at its point;
 * - Wallonia's establishments for older people (AViQ's Direction des Aînés, published by the
 *   Public Service of Wallonia on Géoportail de la Wallonie, CC BY 4.0): its care homes (maisons de
 *   repos), each at its point. Directors' and representatives' names are never read;
 * - INAMI/RIZIV's list of the maisons médicales paid by the forfait (a workbook on INAMI's site,
 *   "libres de droit … moyennant mention de la source"): the community health centres of the
 *   three regions, each at its municipality's centre (the list gives no point). A centre a
 *   regional list already gives (the same name and address) keeps that one page.
 * Placed in GeoNames' provinces and municipalities (CC BY 4.0), whose codes are Statbel's.
 *
 * Places only, never people: the Data Protection Authority's decision 149/2023 found that listing
 * practitioners who had not signed up exceeded their reasonable expectations, so practitioners
 * stay opt-in (claimed pages only); a public list of places of care is not that processing.
 * Brussels' and Wallonia's hospitals and the national list of pharmacies have no open source:
 * they are not covered yet (docs/data-requests/be-afmps.md). No booking and no e-identity claim:
 * a place claims its page with documents checked by an administrator.
 */
export const belgium: CountryAdapter = {
	code: "BE",
	segment: "be",
	defaultLocale: "nl",
	defaultTimeZone: "Europe/Brussels",
	timeZones: ["Europe/Brussels"],
	timeZoneOf: timeZoneOfRegion,
	registries: [
		{
			id: "be-vazg-zorg",
			name: "Zorgvoorzieningen erkend door het Departement Zorg (gezondheidszorg en woonzorg)",
			publisher: "Departement Zorg (Vlaamse overheid), via Digitaal Vlaanderen",
			url: "https://metadata.vlaanderen.be/srv/api/records/9531f406-ca7c-4987-9e8b-37de471a57b3",
			licence: FREE_REUSE,
			licenceUrl: FREE_REUSE_URL,
			// The credit the metadata asks for ("Bronvermeldingsvoorschrift"), word for word.
			attribution: "Bron: VAZG",
			provides: ["practitioners", "activities"],
		},
		{
			id: "be-aviq-aines",
			name: "Établissements pour aînés (hors territoire de la Communauté germanophone)",
			publisher:
				"AViQ, Direction des Aînés, via the Public Service of Wallonia (Géoportail de la Wallonie)",
			url: "https://geoportail.wallonie.be/catalogue/6bb4a41f-8477-4a0c-95f9-7d2807ee0589.html",
			licence: CC_BY_4,
			licenceUrl: CC_BY_4_URL,
			// The credit its metadata record asks for ("Source : …"), with the licence and the change.
			attribution:
				"Source : Agence pour une Vie de Qualité (AViQ) - Etablissements pour ainés (hors territoire de la Communauté germanophone), CC BY 4.0 ; modifié par Apercura",
			attributions: {
				fr: "Source : Agence pour une Vie de Qualité (AViQ) - Etablissements pour ainés (hors territoire de la Communauté germanophone), CC BY 4.0 ; modifié par Apercura",
				nl: "Bron: Agence pour une Vie de Qualité (AViQ) - Etablissements pour ainés (hors territoire de la Communauté germanophone), CC BY 4.0; bewerkt door Apercura",
			},
			provides: ["practitioners", "activities"],
		},
		{
			id: "be-inami-mm",
			name: "Liste des maisons médicales (paiement forfaitaire) / Lijst van de medische huizen (forfaitaire betaling)",
			publisher: "INAMI/RIZIV, Service des soins de santé (section maisons médicales)",
			url: "https://www.inami.fgov.be/fr/themes/soins-de-sante-cout-et-remboursement/les-prestations-de-sante-que-vous-rembourse-votre-mutualite/soins-dans-les-maisons-medicales",
			licence: INAMI_REUSE,
			licenceUrl: INAMI_REUSE_URL,
			// The disclaimer asks for the source to be named, in no set words: the publisher and its
			// list, in the page's language.
			attribution: "Source : INAMI, liste des maisons médicales (paiement forfaitaire)",
			attributions: {
				fr: "Source : INAMI, liste des maisons médicales (paiement forfaitaire)",
				nl: "Bron: RIZIV, lijst van de medische huizen (forfaitaire betaling)",
			},
			provides: ["practitioners", "activities"],
		},
		{
			id: "be-geonames",
			name: "GeoNames: provinces, municipalities, localities and postcodes of Belgium",
			publisher: "GeoNames (geonames.org)",
			url: "https://www.geonames.org/",
			licence: CC_BY_4,
			licenceUrl: CC_BY_4_URL,
			attribution: "GeoNames, geonames.org (CC BY 4.0)",
			provides: ["places"],
		},
		// The other names of its places, which the search finds them by (`etl:place-names`).
		geonamesSource(CC_BY_4, CC_BY_4_URL),
	],
	practitionerIds,
	taxonomy: {
		professions: BE_PROFESSIONS,
		defaultProfessions: BE_DEFAULT_PROFESSIONS,
		listingSlugFor: beListingSlugFor,
		isListingSlug: isBeListingSlug,
	},
	phone: { callingCodes: ["32"], toE164: (raw) => toE164Be(raw), format: formatPhoneBe },
	address: {
		postcode: BE_POSTCODE,
		// A Belgian address: the street and number, then the postcode and the municipality
		// (`Groenebriel 1`, `9000 Gent`).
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
				"Code of Economic Law, Book XII, article XII.6 (the e-Commerce Directive's article 5): the service provider's name, address, e-mail address, company number (KBO/BCE) and VAT number; a provider established in another EU state follows its own state's rules",
		},
		{
			id: "privacy",
			pathname: "/confidentialite",
			basis:
				"GDPR articles 13, 14 and 21; the Act of 30 July 2018 on the protection of natural persons with regard to the processing of personal data; supervisory authority: the Data Protection Authority (Gegevensbeschermingsautoriteit / Autorité de protection des données)",
		},
		{ id: "terms", pathname: "/conditions", basis: "Terms of use of the service" },
		{
			id: "accessibility",
			pathname: "/accessibilite",
			basis:
				"Voluntary statement: the Act of 19 July 2018 and the regional decrees bind public sector bodies, and the Act of 3 April 2024 transposing Directive (EU) 2019/882 covers e-commerce and the other services it lists, not a free directory",
		},
	],
	healthDataHosting: {
		regime: "GDPR and the Act of 30 July 2018",
		basis:
			"No hosting certification for a directory: the GDPR and the Belgian Act of 30 July 2018; the Data Protection Authority treats booking data as health data, which a directory without booking does not keep",
		url: "https://www.dataprotectionauthority.be",
	},
	features: { directory: true, booking: false, eIdentityClaim: false },
};

/** The identifier schemes of the Belgian market, as stored in `directory.practitioners.id_scheme`. */
export const BE_SCHEME_IDS = Object.keys(BE_ID_SCHEMES) as BeIdScheme[];
