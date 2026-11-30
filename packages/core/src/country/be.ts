import { BE_POSTCODE, formatPhoneBe, toE164Be } from "../phone-be";
import { BE_ID_SCHEMES, type BeIdScheme, isValidBeSourceId } from "../slugs";
import {
	BE_DEFAULT_PROFESSIONS,
	BE_PROFESSIONS,
	beListingSlugFor,
	isBeListingSlug,
} from "../taxonomy/be";
import { geonamesSource } from "./geonames";
import type { CountryAdapter, IdentifierScheme } from "./types";

/** The Flemish licence of free reuse, which Flanders' care facilities are published under. */
const FREE_REUSE = "Modellicentie voor gratis hergebruik (Vlaamse overheid, v1.0)";
const FREE_REUSE_URL =
	"https://www.vlaanderen.be/digitaal-vlaanderen/onze-oplossingen/open-data/voorwaarden-voor-het-hergebruik-van-overheidsinformatie/modellicentie-gratis-hergebruik";
const CC_BY_4 = "Creative Commons Attribution 4.0 International (CC BY 4.0)";
const CC_BY_4_URL = "https://creativecommons.org/licenses/by/4.0/";

/**
 * The provinces of Belgium and the Brussels-Capital Region, the market's departments, by their
 * code in Statbel's register of territorial units (NIS, `10000` Antwerpen … `90000` Namur, `04000`
 * the Brussels-Capital Region) and named as their province names itself, in its own language;
 * the Brussels-Capital Region in both of its. `geonames` is GeoNames' code of the same unit (its
 * ISO 3166-2 subdivision without `BE-`), which its places carry.
 */
export const BE_PROVINCES: Readonly<
	Record<string, { name: string; slug: string; geonames: string; language: "nl" | "fr" | "both" }>
> = {
	"10000": { name: "Antwerpen", slug: "antwerpen", geonames: "VAN", language: "nl" },
	"20001": { name: "Vlaams-Brabant", slug: "vlaams-brabant", geonames: "VBR", language: "nl" },
	"20002": { name: "Brabant wallon", slug: "brabant-wallon", geonames: "WBR", language: "fr" },
	"30000": { name: "West-Vlaanderen", slug: "west-vlaanderen", geonames: "VWV", language: "nl" },
	"40000": { name: "Oost-Vlaanderen", slug: "oost-vlaanderen", geonames: "VOV", language: "nl" },
	"50000": { name: "Hainaut", slug: "hainaut", geonames: "WHT", language: "fr" },
	"60000": { name: "Liège", slug: "liege", geonames: "WLG", language: "fr" },
	"70000": { name: "Limburg", slug: "limburg", geonames: "VLI", language: "nl" },
	"80000": { name: "Luxembourg", slug: "luxembourg", geonames: "WLX", language: "fr" },
	"90000": { name: "Namur", slug: "namur", geonames: "WNA", language: "fr" },
	"04000": {
		name: "Bruxelles-Capitale / Brussel-Hoofdstad",
		slug: "bruxelles-capitale-brussel-hoofdstad",
		geonames: "BRU",
		language: "both",
	},
};

/** A province's NIS code from GeoNames' code of it (`VAN` → `10000`), or null. */
export function beProvinceOfGeonames(code: string | null | undefined): string | null {
	const wanted = (code ?? "").trim().toUpperCase();
	return (
		Object.entries(BE_PROVINCES).find(([, province]) => province.geonames === wanted)?.[0] ?? null
	);
}

/**
 * The nineteen municipalities of the Brussels-Capital Region by their NIS code, under their two
 * official names, French first as most of their people speak it (`Ixelles / Elsene`); every other
 * Belgian municipality carries the name of its language area (GeoNames' name).
 */
export const BE_BRUSSELS_MUNICIPALITIES: Readonly<Record<string, string>> = {
	"21001": "Anderlecht",
	"21002": "Auderghem / Oudergem",
	"21003": "Berchem-Sainte-Agathe / Sint-Agatha-Berchem",
	"21004": "Bruxelles / Brussel",
	"21005": "Etterbeek",
	"21006": "Evere",
	"21007": "Forest / Vorst",
	"21008": "Ganshoren",
	"21009": "Ixelles / Elsene",
	"21010": "Jette",
	"21011": "Koekelberg",
	"21012": "Molenbeek-Saint-Jean / Sint-Jans-Molenbeek",
	"21013": "Saint-Gilles / Sint-Gillis",
	"21014": "Saint-Josse-ten-Noode / Sint-Joost-ten-Node",
	"21015": "Schaerbeek / Schaarbeek",
	"21016": "Uccle / Ukkel",
	"21017": "Watermael-Boitsfort / Watermaal-Bosvoorde",
	"21018": "Woluwe-Saint-Lambert / Sint-Lambrechts-Woluwe",
	"21019": "Woluwe-Saint-Pierre / Sint-Pieters-Woluwe",
};

/**
 * The nine municipalities of the German-speaking Community by their NIS code, under their German
 * name, the official one (GeoNames writes their French exonyms: `Amblève`, `La Calamine`).
 */
export const BE_GERMAN_MUNICIPALITIES: Readonly<Record<string, string>> = {
	"63001": "Amel",
	"63012": "Büllingen",
	"63013": "Bütgenbach",
	"63023": "Eupen",
	"63040": "Kelmis",
	"63048": "Lontzen",
	"63061": "Raeren",
	"63067": "Sankt Vith",
	"63087": "Burg-Reuland",
};

/**
 * The name a Belgian municipality's page carries: both official names in Brussels, the German one
 * in the German-speaking Community, else the name of its language area (`fallback`, GeoNames').
 */
export function beMunicipalityName(code: string, fallback: string): string {
	return BE_BRUSSELS_MUNICIPALITIES[code] ?? BE_GERMAN_MUNICIPALITIES[code] ?? fallback;
}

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
 * - Wallonia's establishments for older people (AViQ's Direction des Aînés, republished by the
 *   Walloon open-data portal ODWB, CC BY 4.0): its care homes (maisons de repos), each at its
 *   point. Directors' and representatives' names are never read.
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
			publisher: "AViQ, Direction des Aînés, via Open Data Wallonie-Bruxelles (ODWB)",
			url: "https://www.odwb.be/explore/dataset/etab-aines-31370/",
			licence: CC_BY_4,
			licenceUrl: CC_BY_4_URL,
			attribution:
				"Établissements pour aînés : AViQ, Direction des Aînés (Service public de Wallonie), via ODWB, CC BY 4.0 ; modifié par Apercura",
			attributions: {
				fr: "Établissements pour aînés : AViQ, Direction des Aînés (Service public de Wallonie), via ODWB, CC BY 4.0 ; modifié par Apercura",
				nl: "Établissements pour aînés: AViQ, Direction des Aînés (Waalse Overheidsdienst), via ODWB, CC BY 4.0; bewerkt door Apercura",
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
