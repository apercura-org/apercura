import { formatPhoneSk, SK_POSTCODE, toE164Sk } from "../phone-sk";
import { isValidSkSourceId, SK_ID_SCHEMES, type SkIdScheme } from "../slugs";
import {
	isSkListingSlug,
	SK_DEFAULT_PROFESSIONS,
	SK_PROFESSIONS,
	skListingSlugFor,
} from "../taxonomy/sk";
import { geonamesSource } from "./geonames";
import { SK_REGIONS } from "./sk-places";
import type { CountryAdapter, IdentifierScheme } from "./types";

export {
	SK_COVERED_REGIONS,
	SK_LIST_REGIONS,
	SK_REGIONS,
	skRegionOfDistrict,
} from "./sk-places";

const CC_BY_4 = "Creative Commons Attribution 4.0 International (CC BY 4.0)";
const CC_BY_4_URL = "https://creativecommons.org/licenses/by/4.0/";

/**
 * How old the Trnava region's extract is: every facility row carries the same update date
 * (`F_Dátum_aktualizácie_`, 3 August 2023), though the layer was last edited on 7 July 2025.
 */
export const SK_TTSK_FACILITIES_AS_OF = "2023-08";

/** The Trnava region's pharmacy layer was last edited on 16 December 2024. */
export const SK_TTSK_PHARMACIES_AS_OF = "2024-12";

/** The open-data portal of the Banská Bystrica region, which lists its two layers. */
export const SK_BBSK_PORTAL = "https://opendata.bbsk.sk";

/** The open-data portal of the Trnava region. */
export const SK_TTSK_PORTAL = "https://hub-opendata-ttsk.hub.arcgis.com";

/**
 * Slovakia has one time zone. A region code is a region's NUTS 3 code (`SK032`), a district's
 * three-digit code (`604`) or a municipality's six-digit code (`518263`); anything else is an
 * error, never a guess.
 */
function timeZoneOfRegion(code: string): string {
	if (!(SK_REGIONS[code] || /^[1-8]\d{2}$/.test(code) || /^\d{6}$/.test(code))) {
		throw new RangeError(`Unknown Slovak region "${code}"`);
	}
	return "Europe/Bratislava";
}

const SCHEME_NAMES: Readonly<Record<SkIdScheme, { name: string; issuer: string }>> = {
	"SK-BBSK": {
		name: "Key of a health facility of the Banská Bystrica region, derived from its provider's number, its kind, its name and its address",
		issuer: "Apercura, from the Banská Bystrica region's register of health facilities (eVÚC)",
	},
	"SK-BBSK-LEK": {
		name: "Number of the pharmacy in the Banská Bystrica region's register of human pharmacy (eVÚC)",
		issuer: "Banskobystrický samosprávny kraj",
	},
	"SK-TTSK": {
		name: "Number of the health facility in the Trnava region's register of health facilities (eVÚC)",
		issuer: "Trnavský samosprávny kraj",
	},
	"SK-TTSK-LEK": {
		name: "Number of the pharmacy in the Trnava region's register of human pharmacy (eVÚC)",
		issuer: "Trnavský samosprávny kraj",
	},
};

const practitionerIds: IdentifierScheme[] = (Object.keys(SK_ID_SCHEMES) as SkIdScheme[]).map(
	(id) => ({ id, ...SCHEME_NAMES[id], isValid: (value) => isValidSkSourceId(id, value) }),
);

/**
 * Slovakia, opened in part (docs/adr/0002-multi-country.md, "Slovakia"): no national open list of
 * health facilities exists, and two of the eight self-governing regions publish their eVÚC
 * registers under an open licence, on ArcGIS Online:
 * - the Banská Bystrica region (Banskobystrický samosprávny kraj, BBSK): its health facilities
 *   ("Zdravotnícke zariadenia") and its pharmacies and medical-device outlets ("Lekárne"),
 *   refreshed every night. The items' `licenseInfo` reads "CC BY", with no version; the region's
 *   open-data portal (opendata.bbsk.sk) gives both as "Attribution 4.0 International (CC BY 4.0)";
 * - the Trnava region (Trnavský samosprávny kraj, TTSK): its health facilities ("Zdravotnícke
 *   zariadenia v TTSK") and its pharmacies ("EVUC Lekárne TTSK (aktualizované)"), under
 *   "Creative Commons Attribution 4.0 International (CC BY 4.0), eVUC", an older extract
 *   (`SK_TTSK_FACILITIES_AS_OF`, `SK_TTSK_PHARMACIES_AS_OF`).
 * Placed in GeoNames' regions, districts and municipalities (CC BY 4.0), whose codes are the
 * Statistical Office's.
 *
 * A page is a facility, never a person. Many facilities are named after the doctor who runs them,
 * and a sole trader's facility after its operator: the page keeps that name as the register
 * gives it, under the facility's kind, on the basis of a legitimate-interest assessment
 * (docs/legal/lia-slovakia-facilities.md). The professional representative (odborný zástupca),
 * mobile numbers and e-mail addresses the registers publish are never read. No booking and no
 * e-identity claim: a facility claims its page with documents checked by an administrator.
 */
export const slovakia: CountryAdapter = {
	code: "SK",
	segment: "sk",
	defaultLocale: "sk",
	defaultTimeZone: "Europe/Bratislava",
	timeZones: ["Europe/Bratislava"],
	timeZoneOf: timeZoneOfRegion,
	registries: [
		{
			id: "sk-bbsk-zariadenia",
			name: "Zdravotnícke zariadenia (Register zdravotníctva, eVÚC)",
			publisher: "Banskobystrický samosprávny kraj",
			url: `${SK_BBSK_PORTAL}/datasets/d15b09a04fb74996bfb0dcd9d9a64e3e_0`,
			licence: CC_BY_4,
			licenceUrl: CC_BY_4_URL,
			attribution: "Zdroj: Banskobystrický samosprávny kraj, eVÚC – Register zdravotníctva (CC BY)",
			provides: ["practitioners", "activities"],
		},
		{
			id: "sk-bbsk-lekarne",
			name: "Lekárne (Register humánnej farmácie, eVÚC)",
			publisher: "Banskobystrický samosprávny kraj",
			url: `${SK_BBSK_PORTAL}/datasets/a82de9e420844bab862dcf968a0abc57_0`,
			licence: CC_BY_4,
			licenceUrl: CC_BY_4_URL,
			attribution:
				"Zdroj: Banskobystrický samosprávny kraj, eVÚC – Register humánnej farmácie (CC BY)",
			provides: ["practitioners", "activities"],
		},
		{
			id: "sk-ttsk-zariadenia",
			name: "Zdravotnícke zariadenia v TTSK",
			publisher: "Trnavský samosprávny kraj",
			url: "https://www.arcgis.com/home/item.html?id=217f47baebc64d4398db32cd4a281cca",
			licence: CC_BY_4,
			licenceUrl: CC_BY_4_URL,
			attribution: "Zdroj: Trnavský samosprávny kraj, eVÚC (CC BY 4.0)",
			asOf: SK_TTSK_FACILITIES_AS_OF,
			provides: ["practitioners", "activities"],
		},
		{
			id: "sk-ttsk-lekarne",
			name: "EVUC Lekárne TTSK (aktualizované)",
			publisher: "Trnavský samosprávny kraj",
			url: "https://www.arcgis.com/home/item.html?id=7b5f88d39eb94da292f6e957d8245845",
			licence: CC_BY_4,
			licenceUrl: CC_BY_4_URL,
			attribution: "Zdroj: Trnavský samosprávny kraj, eVÚC (CC BY 4.0)",
			asOf: SK_TTSK_PHARMACIES_AS_OF,
			provides: ["practitioners", "activities"],
		},
		{
			id: "sk-geonames",
			name: "GeoNames: kraje, okresy, obce a PSČ Slovenska",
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
		professions: SK_PROFESSIONS,
		defaultProfessions: SK_DEFAULT_PROFESSIONS,
		listingSlugFor: skListingSlugFor,
		isListingSlug: isSkListingSlug,
	},
	phone: { callingCodes: ["421"], toE164: (raw) => toE164Sk(raw), format: formatPhoneSk },
	address: {
		postcode: SK_POSTCODE,
		// A Slovak address: the street and number, then the postcode and the town
		// (`Kpt. Nálepku 643/10`, `962 12 Detva`).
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
				"Act No. 22/2004 Coll. on electronic commerce, § 4 (the e-Commerce Directive's article 5): the service provider's name, address, e-mail address and registration; a provider established in another EU state follows its own state's rules",
		},
		{
			id: "privacy",
			pathname: "/confidentialite",
			basis:
				"GDPR articles 13, 14 and 21; Act No. 18/2018 Coll. on the protection of personal data; supervisory authority: Úrad na ochranu osobných údajov Slovenskej republiky (ÚOOÚ)",
		},
		{ id: "terms", pathname: "/conditions", basis: "Terms of use of the service" },
		{
			id: "accessibility",
			pathname: "/accessibilite",
			basis:
				"Voluntary statement: Act No. 95/2019 Coll. on information technologies in public administration binds public sector bodies, and Act No. 351/2022 Coll. transposing Directive (EU) 2019/882 covers the services it lists, not a free directory",
		},
	],
	healthDataHosting: {
		regime: "GDPR and Act No. 18/2018 Coll.",
		basis:
			"No hosting certification for a directory: the GDPR and Act No. 18/2018 Coll. on the protection of personal data; booking data would be health data, which a directory without booking does not keep",
		url: "https://dataprotection.gov.sk",
	},
	features: { directory: true, booking: false, eIdentityClaim: false },
};

/** The identifier schemes of the Slovak market, as stored in `directory.practitioners.id_scheme`. */
export const SK_SCHEME_IDS = Object.keys(SK_ID_SCHEMES) as SkIdScheme[];
