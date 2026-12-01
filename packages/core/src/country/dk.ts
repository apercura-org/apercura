import { DK_POSTCODE, formatPhoneDk, toE164Dk } from "../phone-dk";
import { DK_ID_SCHEMES, type DkIdScheme, isValidDkSourceId } from "../slugs";
import {
	DK_DEFAULT_PROFESSIONS,
	DK_PROFESSIONS,
	dkListingSlugFor,
	isDkListingSlug,
} from "../taxonomy/dk";
import { geonamesSource } from "./geonames";
import type { CountryAdapter, IdentifierScheme } from "./types";

const CC_BY_4 = "Creative Commons Navngivelse 4.0 International (CC BY 4.0)";
const CC_BY_4_URL = "https://creativecommons.org/licenses/by/4.0/deed.da";

/** The Medicines Agency's page that links its list of pharmacies. */
export const DK_PHARMACIES_PAGE = "https://laegemiddelstyrelsen.dk/da/apoteker/apoteker/";

/** The Medicines Agency's copyright page, whose permission the list is reused under. */
export const DK_COPYRIGHT_PAGE = "https://laegemiddelstyrelsen.dk/da/om/ophavsret-og-logo/";

/**
 * The permission the Medicines Agency's copyright page gives ("Ophavsret til vores materialer",
 * updated 21 August 2025), word for word: content of its website and publications may be used and
 * quoted when the agency is named as the source.
 */
export const DK_PERMISSION =
	"Du må gerne anvende og citere indhold fra vores hjemmeside og publikationer m.m., hvis du udtrykkeligt angiver Lægemiddelstyrelsen som kilde.";

/**
 * Denmark's regions from 1 January 2027, by their code in the authorities' register (CPR's
 * myndighedskode), with the slug of their page and the code GeoNames gives the regions their
 * municipalities lie in (its first-level divisions, `17`–`21`). The health reform of 2024 merges
 * the Capital Region (Region Hovedstaden, 1084) and Region Zealand (Region Sjælland, 1085) into
 * Region Østdanmark (1086) on that day, so their municipalities are placed in it already: the
 * market opens a month before, and its pages keep their addresses.
 */
export const DK_REGIONS: Readonly<
	Record<string, { name: string; slug: string; geonames: readonly string[] }>
> = {
	"1081": { name: "Region Nordjylland", slug: "nordjylland", geonames: ["19"] },
	"1082": { name: "Region Midtjylland", slug: "midtjylland", geonames: ["18"] },
	"1083": { name: "Region Syddanmark", slug: "syddanmark", geonames: ["21"] },
	"1086": { name: "Region Østdanmark", slug: "oestdanmark", geonames: ["17", "20"] },
};

/** The region of a GeoNames first-level code (`17` → `1086`), or null when it is not Danish. */
export function dkRegionOfGeonames(code: string | null | undefined): string | null {
	const value = (code ?? "").trim();
	for (const [region, entry] of Object.entries(DK_REGIONS)) {
		if (entry.geonames.includes(value)) return region;
	}
	return null;
}

/**
 * The 98 municipalities (kommuner), by their three-digit municipality code (kommunekode, the
 * code GeoNames gives them as second-level divisions), named as a page names them: without
 * "Kommune" and its genitive (`Københavns Kommune` → `København`, `Nordfyns Kommune` →
 * `Nordfyn`), Bornholm's regional municipality as `Bornholm`. Christiansø (411), which the state
 * runs and no municipality covers, is not one of them.
 */
export const DK_MUNICIPALITIES: Readonly<Record<string, string>> = {
	"101": "København",
	"147": "Frederiksberg",
	"151": "Ballerup",
	"153": "Brøndby",
	"155": "Dragør",
	"157": "Gentofte",
	"159": "Gladsaxe",
	"161": "Glostrup",
	"163": "Herlev",
	"165": "Albertslund",
	"167": "Hvidovre",
	"169": "Høje-Taastrup",
	"173": "Lyngby-Taarbæk",
	"175": "Rødovre",
	"183": "Ishøj",
	"185": "Tårnby",
	"187": "Vallensbæk",
	"190": "Furesø",
	"201": "Allerød",
	"210": "Fredensborg",
	"217": "Helsingør",
	"219": "Hillerød",
	"223": "Hørsholm",
	"230": "Rudersdal",
	"240": "Egedal",
	"250": "Frederikssund",
	"253": "Greve",
	"259": "Køge",
	"260": "Halsnæs",
	"265": "Roskilde",
	"269": "Solrød",
	"270": "Gribskov",
	"306": "Odsherred",
	"316": "Holbæk",
	"320": "Faxe",
	"326": "Kalundborg",
	"329": "Ringsted",
	"330": "Slagelse",
	"336": "Stevns",
	"340": "Sorø",
	"350": "Lejre",
	"360": "Lolland",
	"370": "Næstved",
	"376": "Guldborgsund",
	"390": "Vordingborg",
	"400": "Bornholm",
	"410": "Middelfart",
	"420": "Assens",
	"430": "Faaborg-Midtfyn",
	"440": "Kerteminde",
	"450": "Nyborg",
	"461": "Odense",
	"479": "Svendborg",
	"480": "Nordfyn",
	"482": "Langeland",
	"492": "Ærø",
	"510": "Haderslev",
	"530": "Billund",
	"540": "Sønderborg",
	"550": "Tønder",
	"561": "Esbjerg",
	"563": "Fanø",
	"573": "Varde",
	"575": "Vejen",
	"580": "Aabenraa",
	"607": "Fredericia",
	"615": "Horsens",
	"621": "Kolding",
	"630": "Vejle",
	"657": "Herning",
	"661": "Holstebro",
	"665": "Lemvig",
	"671": "Struer",
	"706": "Syddjurs",
	"707": "Norddjurs",
	"710": "Favrskov",
	"727": "Odder",
	"730": "Randers",
	"740": "Silkeborg",
	"741": "Samsø",
	"746": "Skanderborg",
	"751": "Aarhus",
	"756": "Ikast-Brande",
	"760": "Ringkøbing-Skjern",
	"766": "Hedensted",
	"773": "Morsø",
	"779": "Skive",
	"787": "Thisted",
	"791": "Viborg",
	"810": "Brønderslev",
	"813": "Frederikshavn",
	"820": "Vesthimmerland",
	"825": "Læsø",
	"840": "Rebild",
	"846": "Mariagerfjord",
	"849": "Jammerbugt",
	"851": "Aalborg",
	"860": "Hjørring",
};

/**
 * Denmark proper has one time zone (the Faroe Islands and Greenland are not part of the market).
 * A region code is a region's (`1081`–`1086`) or a municipality's three-digit code (`751`);
 * anything else is an error, never a guess.
 */
function timeZoneOfRegion(code: string): string {
	if (!(DK_REGIONS[code] || DK_MUNICIPALITIES[code])) {
		throw new RangeError(`Unknown Danish region "${code}"`);
	}
	return "Europe/Copenhagen";
}

const scheme = (id: DkIdScheme, name: string, issuer: string): IdentifierScheme => ({
	id,
	name,
	issuer,
	isValid: (value) => isValidDkSourceId(id, value),
});

/**
 * Denmark, opened from the Danish Medicines Agency's list of the units that dispense
 * prescriptions ("Liste over receptekspederende enheder", Lægemiddelstyrelsen, a dated workbook
 * linked from its page on pharmacies), reused under the agency's permission to use and quote its
 * content with the agency named as the source ("Kilde: Lægemiddelstyrelsen", `DK_PERMISSION`):
 * the pharmacies and their branches, each a counter people walk into; its online-only pharmacies
 * are left out. Placed in GeoNames' municipalities and postcodes (CC BY 4.0), in the regions of
 * 2027 (`DK_REGIONS`), at their postcode: the list gives no coordinates.
 *
 * Places only, never people: a pharmacy is run by a pharmacist under a licence, and the list names
 * the pharmacy, never the pharmacist. The national register of health-care units (SOR), which
 * would bring the other places of care, has no licence yet (docs/data-requests/dk-sor.md). Pages
 * are factual and name no medicine, as the Medicines Act's rules on advertising ask. No booking
 * and no e-identity claim: a pharmacy claims its page with documents checked by an
 * administrator.
 */
export const denmark: CountryAdapter = {
	code: "DK",
	segment: "dk",
	defaultLocale: "da",
	defaultTimeZone: "Europe/Copenhagen",
	timeZones: ["Europe/Copenhagen"],
	timeZoneOf: timeZoneOfRegion,
	registries: [
		{
			id: "dk-lmst-apoteker",
			name: "Liste over receptekspederende enheder",
			publisher: "Lægemiddelstyrelsen",
			url: DK_PHARMACIES_PAGE,
			licence:
				"Lægemiddelstyrelsens tilladelse til at anvende og citere indhold med kildeangivelse",
			licenceUrl: DK_COPYRIGHT_PAGE,
			// The credit the permission asks for: the agency named, expressly, as the source.
			attribution: "Kilde: Lægemiddelstyrelsen",
			provides: ["practitioners", "activities"],
		},
		{
			id: "dk-geonames",
			name: "GeoNames: regioner, kommuner, byer og postnumre i Danmark",
			publisher: "GeoNames (geonames.org)",
			url: "https://www.geonames.org/",
			licence: CC_BY_4,
			licenceUrl: CC_BY_4_URL,
			attribution: "GeoNames, geonames.org (CC BY 4.0)",
			provides: ["places", "activities"],
		},
		// The other names of its places, which the search finds them by (`etl:place-names`).
		geonamesSource(CC_BY_4, CC_BY_4_URL),
	],
	practitionerIds: [
		scheme(
			"DK-LMST",
			"Pharmacy number (apoteksnummer), with the branch number (filialnummer) of a branch",
			"Lægemiddelstyrelsen, as its list of the units that dispense prescriptions prints them",
		),
	],
	taxonomy: {
		professions: DK_PROFESSIONS,
		defaultProfessions: DK_DEFAULT_PROFESSIONS,
		listingSlugFor: dkListingSlugFor,
		isListingSlug: isDkListingSlug,
	},
	phone: { callingCodes: ["45"], toE164: (raw) => toE164Dk(raw), format: formatPhoneDk },
	address: {
		postcode: DK_POSTCODE,
		// A Danish address: the street and number, then the postcode and the postal district
		// (`Lille Sct. Pedersstræde 10`, `8800 Viborg`).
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
				"Lov om tjenester i informationssamfundet, herunder visse aspekter af elektronisk handel (e-handelsloven), § 7 (the e-Commerce Directive's article 5): the service provider's name, geographical address, e-mail address, business register number (CVR) and VAT number; a provider established in another EU state follows its own state's rules",
		},
		{
			id: "privacy",
			pathname: "/confidentialite",
			basis:
				"GDPR articles 13, 14 and 21; databeskyttelsesloven (lov nr. 502 af 23. maj 2018); supervisory authority: Datatilsynet",
		},
		{ id: "terms", pathname: "/conditions", basis: "Vilkår for brug af tjenesten" },
		{
			id: "accessibility",
			pathname: "/accessibilite",
			basis:
				"Voluntary statement: the webtilgængelighedslov (lov nr. 692 af 8. juni 2018) binds public sector bodies, and the act implementing the European Accessibility Act (Directive (EU) 2019/882) covers e-commerce and the other services it lists, not a free directory",
		},
	],
	healthDataHosting: {
		regime: "GDPR and databeskyttelsesloven",
		basis:
			"No hosting certification for a directory: the GDPR and the Danish Data Protection Act (databeskyttelsesloven); the Health Act (sundhedsloven) governs the patient records care providers keep, which a directory without booking does not keep",
		url: "https://www.datatilsynet.dk",
	},
	features: { directory: true, booking: false, eIdentityClaim: false },
};

/** The identifier schemes of the Danish market, as stored in `directory.practitioners.id_scheme`. */
export const DK_SCHEME_IDS = Object.keys(DK_ID_SCHEMES) as DkIdScheme[];
