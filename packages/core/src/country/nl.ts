import { formatPhoneNl, NL_POSTCODE, toE164Nl } from "../phone-nl";
import { isValidNlSourceId, NL_ID_SCHEMES, type NlIdScheme } from "../slugs";
import {
	isNlListingSlug,
	NL_DEFAULT_PROFESSIONS,
	NL_PROFESSIONS,
	nlListingSlugFor,
} from "../taxonomy/nl";
import { geonamesSource } from "./geonames";
import type { CountryAdapter, IdentifierScheme } from "./types";

const CC0_1 = "Creative Commons Zero 1.0 Universeel (CC0 1.0)";
const CC0_1_URL = "https://creativecommons.org/publicdomain/zero/1.0/deed.nl";
const CC_BY_4 = "Creative Commons Naamsvermelding 4.0 Internationaal (CC BY 4.0)";
const CC_BY_4_URL = "https://creativecommons.org/licenses/by/4.0/deed.nl";

/**
 * The month RIVM's list of hospital locations describes ("Peildatum: maart 2026"), printed beside
 * the import date: the list is published once a year, as a new file.
 */
export const NL_HOSPITALS_AS_OF = "2026-03";

/**
 * The month RIVM's map of GP out-of-hours posts describes ("Peildatum december 2025"), printed
 * beside the import date: the map is redrawn once a year.
 */
export const NL_OUT_OF_HOURS_AS_OF = "2025-12";

/** The year of CBS's "Gebieden in Nederland" table the places come from (its municipalities). */
export const NL_PLACES_YEAR = 2026;

/**
 * The twelve provinces, by CBS's province code without its `PV` prefix (`27` for `PV27`), named
 * as a page names them. Fryslân keeps its official Frisian name.
 */
export const NL_PROVINCES: Readonly<Record<string, string>> = {
	"20": "Groningen",
	"21": "Fryslân",
	"22": "Drenthe",
	"23": "Overijssel",
	"24": "Flevoland",
	"25": "Gelderland",
	"26": "Utrecht",
	"27": "Noord-Holland",
	"28": "Zuid-Holland",
	"29": "Zeeland",
	"30": "Noord-Brabant",
	"31": "Limburg",
};

/** A province's code from CBS's (`PV27` → `27`), or null when it is not one of the twelve. */
export function nlProvinceOfCode(code: string | null | undefined): string | null {
	const digits = /^(?:PV)?(\d{2})$/i.exec((code ?? "").trim())?.[1];
	return digits && NL_PROVINCES[digits] ? digits : null;
}

/**
 * The European Netherlands have one time zone. A region code is a province's code (`20` to `31`)
 * or a municipality's four-digit CBS code (`0363`); anything else is an error, never a guess. The
 * Caribbean Netherlands (Bonaire, Sint Eustatius, Saba) are not part of the market.
 */
function timeZoneOfRegion(code: string): string {
	if (!(/^\d{4}$/.test(code) || NL_PROVINCES[code])) {
		throw new RangeError(`Unknown Dutch region "${code}"`);
	}
	return "Europe/Amsterdam";
}

const scheme = (id: NlIdScheme, name: string, issuer: string): IdentifierScheme => ({
	id,
	name,
	issuer,
	isValid: (value) => isValidNlSourceId(id, value),
});

/**
 * The Netherlands, opened from the Health and Youth Care Inspectorate's register of established
 * pharmacists (IGJ, "Register van gevestigde apothekers", CC0 1.0, updated weekly) and RIVM's
 * list of hospital locations (VZinfo.nl, "Ziekenhuislocaties 2026", free to reuse with the credit
 * "Bron: VZinfo.nl, RIVM") and map of GP out-of-hours posts (VZinfo.nl, "Locaties
 * huisartsenspoedposten 2025", on the same terms), placed in CBS's provinces and municipalities ("Gebieden in Nederland",
 * CC BY 4.0) and located at their address in the Key Register of Addresses and Buildings (BAG,
 * through PDOK's location server, CC0 1.0). Places only, never people: the register lists each
 * pharmacy once per pharmacist established there, with the pharmacist's name and BIG number,
 * which are never read; a page is a pharmacy site. The European Netherlands only: the register's
 * pharmacies on Bonaire, Sint Eustatius and Saba are left out. There is no open list of the
 * health professionals (docs/data-requests/nl-big-register.md). Pages are factual and name no
 * medicine, as the Medicines Act's rules on advertising (Geneesmiddelenwet, chapter 9) ask. No
 * booking and no e-identity claim: a place claims its page with documents checked by an
 * administrator.
 */
export const netherlands: CountryAdapter = {
	code: "NL",
	segment: "nl",
	defaultLocale: "nl",
	defaultTimeZone: "Europe/Amsterdam",
	timeZones: ["Europe/Amsterdam"],
	timeZoneOf: timeZoneOfRegion,
	registries: [
		{
			id: "nl-igj-apotheken",
			name: "Register van gevestigde apothekers",
			publisher: "Inspectie Gezondheidszorg en Jeugd (IGJ)",
			url: "https://www.igj.nl/documenten/2017/08/17/register-van-gevestigde-apothekers",
			licence: CC0_1,
			licenceUrl: CC0_1_URL,
			attribution:
				"Register van gevestigde apothekers: Inspectie Gezondheidszorg en Jeugd (IGJ), CC0 1.0; bewerkt door Apercura",
			provides: ["practitioners", "activities"],
		},
		{
			id: "nl-rivm-ziekenhuizen",
			name: "Ziekenhuislocaties 2026",
			publisher: "RIVM, VZinfo.nl",
			url: "https://www.vzinfo.nl/documenten/ziekenhuislocaties-2026",
			// The workbook's own terms: "Informatie uit VZinfo.nl is vrij te gebruiken mits duidelijk
			// wordt verwezen naar VZinfo.nl."
			licence: "Vrij te gebruiken met duidelijke verwijzing naar VZinfo.nl",
			attribution: "Bron: VZinfo.nl, RIVM",
			asOf: NL_HOSPITALS_AS_OF,
			provides: ["practitioners", "activities"],
		},
		{
			id: "nl-rivm-huisartsenposten",
			name: "Locaties huisartsenspoedposten 2025",
			publisher: "RIVM, VZinfo.nl",
			url: "https://www.vzinfo.nl/eerstelijnszorg/regionaal/hap",
			// VZinfo.nl's terms (https://www.vzinfo.nl/over): "Informatie uit VZinfo.nl is vrij te
			// gebruiken mits duidelijk wordt verwezen naar deze site." The map credits "Gebaseerd op
			// Benchmark huisartsenspoedposten 2024 (InEen, 2025); bewerkt door het RIVM".
			licence: "Vrij te gebruiken met duidelijke verwijzing naar VZinfo.nl",
			attribution:
				"Bron: VZinfo.nl, RIVM (gebaseerd op de Benchmark huisartsenspoedposten van InEen)",
			asOf: NL_OUT_OF_HOURS_AS_OF,
			provides: ["practitioners", "activities"],
		},
		{
			id: "nl-cbs-gebieden",
			name: "Gebieden in Nederland 2026",
			publisher: "Centraal Bureau voor de Statistiek (CBS)",
			url: "https://opendata.cbs.nl/statline/#/CBS/nl/dataset/86247NED/table",
			licence: CC_BY_4,
			licenceUrl: CC_BY_4_URL,
			attribution: "Provincies en gemeenten: Bron: CBS, CC BY 4.0",
			provides: ["places"],
		},
		{
			id: "nl-pdok-bag",
			name: "Basisregistratie Adressen en Gebouwen (BAG), via PDOK Locatieserver",
			publisher: "Kadaster (PDOK)",
			url: "https://www.pdok.nl/introductie/-/article/pdok-locatieserver-1",
			licence: CC0_1,
			licenceUrl: CC0_1_URL,
			attribution: "Adressen en ligging: BAG, Kadaster, via PDOK Locatieserver, CC0 1.0",
			provides: ["places", "activities"],
		},
		// The other names of its places, which the search finds them by (`etl:place-names`).
		geonamesSource(CC_BY_4, CC_BY_4_URL),
	],
	practitionerIds: [
		scheme(
			"NL-KVK",
			"KvK establishment number (vestigingsnummer) of the pharmacy",
			"Kamer van Koophandel, as the IGJ register prints it",
		),
		scheme("NL-IGJ", "Pharmacy key", "Apercura, from the IGJ register's address and name"),
		scheme("NL-RIVM", "Hospital location number (Locnr)", "RIVM (VZinfo.nl)"),
		scheme("NL-HAP", "GP out-of-hours post number on RIVM's map", "RIVM (VZinfo.nl)"),
	],
	taxonomy: {
		professions: NL_PROFESSIONS,
		defaultProfessions: NL_DEFAULT_PROFESSIONS,
		listingSlugFor: nlListingSlugFor,
		isListingSlug: isNlListingSlug,
	},
	phone: { callingCodes: ["31"], toE164: (raw) => toE164Nl(raw), format: formatPhoneNl },
	address: {
		postcode: NL_POSTCODE,
		// A Dutch address: the street and number, then the postcode and the town (`1431 LA Aalsmeer`).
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
				"Burgerlijk Wetboek, Book 3, article 15d (the e-Commerce Directive's article 5): the service provider's name, address of establishment, e-mail address, trade register and number and VAT number; a provider established in another EU state follows its own state's rules",
		},
		{
			id: "privacy",
			pathname: "/confidentialite",
			basis:
				"GDPR articles 13, 14 and 21; Uitvoeringswet Algemene verordening gegevensbescherming (UAVG); supervisory authority: the Autoriteit Persoonsgegevens",
		},
		{ id: "terms", pathname: "/conditions", basis: "Gebruiksvoorwaarden van de dienst" },
		{
			id: "accessibility",
			pathname: "/accessibilite",
			basis:
				"Voluntary statement: the Besluit digitale toegankelijkheid overheid binds public sector bodies, and the Implementatiewet toegankelijkheidsvoorschriften producten en diensten (Directive (EU) 2019/882) covers e-commerce and the other services it lists, not a free directory",
		},
	],
	healthDataHosting: {
		regime: "GDPR and UAVG",
		basis:
			"No hosting certification for a directory: the GDPR and its implementing act (UAVG); NEN 7510 and the Wet aanvullende bepalingen verwerking persoonsgegevens in de zorg bind care providers' records, which a directory without booking does not keep",
		url: "https://www.autoriteitpersoonsgegevens.nl",
	},
	features: { directory: true, booking: false, eIdentityClaim: false },
};

/** The identifier schemes of the Dutch market, as stored in `directory.practitioners.id_scheme`. */
export const NL_SCHEME_IDS = Object.keys(NL_ID_SCHEMES) as NlIdScheme[];
