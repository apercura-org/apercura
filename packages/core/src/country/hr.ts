import { formatPhoneHr, HR_POSTCODE, toE164Hr } from "../phone-hr";
import {
	HR_FACILITY_ID_SCHEMES,
	HR_ID_SCHEME,
	type HrFacilityIdScheme,
	isValidHrSchemeId,
	isValidHrSourceId,
} from "../slugs";
import {
	HR_DEFAULT_PROFESSIONS,
	HR_PROFESSIONS,
	hrListingSlugFor,
	isHrListingSlug,
} from "../taxonomy/hr";
import type { CountryAdapter } from "./types";

/**
 * The page of the health insurer (HZZO) that links its lists of contracted providers
 * ("Ugovoreni subjekti"), one workbook per activity, at addresses that change with every edition.
 */
export const HZZO_LISTS_PAGE =
	"https://hzzo.hr/zdravstvena-zastita/zdravstvena-zastita-pokrivena-obveznim-zdravstvenim-osiguranjem/ugovoreni";

/** HZZO's open licence, which covers its website and every dataset it authors. */
const OTVORENA_DOZVOLA =
	"Otvorena dozvola za ponovnu uporabu informacija Hrvatskog zavoda za zdravstveno osiguranje";
const OTVORENA_DOZVOLA_URL =
	"https://hzzo.hr/pravo-na-pristup-informacijama/otvorena-dozvola-za-ponovnu-uporabu-informacija-hrvatskog-zavoda";

/**
 * The credit the Otvorena dozvola asks for, word for word. The pages add the date of the list and
 * its address, and say the information was changed (put in a directory, names and addresses
 * written in small letters, practices placed on a map), as the licence asks.
 */
const HZZO_ATTRIBUTION = "Sadrži informacije tijela javne vlasti u skladu s Otvorenom dozvolom";

const HZZO = "Hrvatski zavod za zdravstveno osiguranje (HZZO)";

/** The Government's open licence (Otvorena dozvola), under which the City and the DGU publish. */
const OTVORENA_DOZVOLA_GOV = "Otvorena dozvola";
const OTVORENA_DOZVOLA_GOV_URL = "https://data.gov.hr/otvorena-dozvola";

/**
 * The two sources that place a Zagreb institution whose list writes only "Zagreb" in the city
 * district of its street (`etl:places --country hr`): the State Geodetic Administration's
 * addresses and the City of Zagreb's districts, both under the Otvorena dozvola. An import that
 * placed its pages with them records the day they were read under these ids.
 */
export const HR_STREET_SOURCE_IDS = ["hr-dgu-adrese", "hr-zagreb-cetvrti"] as const;

/**
 * The twenty counties (županije) and the City of Zagreb, by their official code (1–21): the
 * departments of Croatia's places, each holding its towns and municipalities (the City of Zagreb
 * its seventeen city districts, gradske četvrti).
 */
export const HR_COUNTIES: Readonly<Record<string, string>> = {
	"1": "Zagrebačka",
	"2": "Krapinsko-zagorska",
	"3": "Sisačko-moslavačka",
	"4": "Karlovačka",
	"5": "Varaždinska",
	"6": "Koprivničko-križevačka",
	"7": "Bjelovarsko-bilogorska",
	"8": "Primorsko-goranska",
	"9": "Ličko-senjska",
	"10": "Virovitičko-podravska",
	"11": "Požeško-slavonska",
	"12": "Brodsko-posavska",
	"13": "Zadarska",
	"14": "Osječko-baranjska",
	"15": "Šibensko-kninska",
	"16": "Vukovarsko-srijemska",
	"17": "Splitsko-dalmatinska",
	"18": "Istarska",
	"19": "Dubrovačko-neretvanska",
	"20": "Međimurska",
	"21": "Grad Zagreb",
};

/**
 * The four lists of HZZO's "Popis doktora ugovorenih u djelatnosti …", one registry each (a list
 * that cannot be read is left out and keeps its pages): family medicine, pre-school children,
 * women's health, dentistry.
 */
export const HR_DOCTOR_LIST_IDS = [
	"hr-hzzo-opca",
	"hr-hzzo-ped",
	"hr-hzzo-gin",
	"hr-hzzo-dent",
] as const;

/**
 * HZZO's lists of contracted institutions and private practices, one registry each: outpatient
 * specialist care with addresses (with its sheets of diagnostics and of home physiotherapy), home
 * nursing, primary-care laboratories, and the two published as legacy Excel files (`.xls`): the
 * contracted pharmacies and the directory of hospitals.
 */
export const HR_FACILITY_LIST_IDS = [
	"hr-hzzo-skzz",
	"hr-hzzo-njega",
	"hr-hzzo-lab",
	"hr-hzzo-ljekarne",
	"hr-hzzo-bolnice",
] as const;

/** Every list of HZZO the import reads. */
export const HR_LIST_IDS = [...HR_DOCTOR_LIST_IDS, ...HR_FACILITY_LIST_IDS] as const;

export type HrListId = (typeof HR_LIST_IDS)[number];

const LIST_NAMES: Readonly<Record<HrListId, string>> = {
	"hr-hzzo-opca": "Popis doktora ugovorenih u djelatnosti opće obiteljske medicine",
	"hr-hzzo-ped": "Popis doktora ugovorenih u djelatnosti zdravstvene zaštite predškolske djece",
	"hr-hzzo-gin": "Popis doktora ugovorenih u djelatnosti zdravstvene zaštite žena",
	"hr-hzzo-dent":
		"Popis doktora ugovorenih u djelatnosti dentalne zdravstvene zaštite (polivalentne)",
	"hr-hzzo-skzz":
		"Ugovoreni sadržaji izvanbolničke specijalističko-konzilijarne zdravstvene zaštite s adresama",
	"hr-hzzo-njega": "Popis ugovorenih zdravstvenih njega u RH",
	"hr-hzzo-lab":
		"Popis ugovorene laboratorijske dijagnostike na primarnoj razini zdravstvene zaštite",
	"hr-hzzo-ljekarne": "Popis ugovorenih ljekarni u RH",
	"hr-hzzo-bolnice": "Adresar bolnica",
};

/** The name of each establishment's code, as its list heads it. */
const FACILITY_SCHEME_NAMES: Readonly<Record<HrFacilityIdScheme, string>> = {
	"HR-HZZO-SKZZ": "Šifra ustanove/privatne prakse (HZZO, specijalističko-konzilijarna zaštita)",
	"HR-HZZO-FIZIO": "Šifra ustanove/privatne prakse (HZZO, fizikalna terapija u kući)",
	"HR-HZZO-NJEGA": "Šifra ustanove/privatne prakse (HZZO, zdravstvena njega u kući)",
	"HR-HZZO-LAB": "Šifra ustanove/laboratorija privatne prakse (HZZO, laboratorijska dijagnostika)",
	"HR-HZZO-LJEK": "Ključ ljekarne (Apercura, iz naziva i adrese u HZZO-ovu popisu ljekarni)",
	"HR-HZZO-BOL": "Ključ bolnice (Apercura, iz naziva u HZZO-ovu adresaru bolnica)",
};

/**
 * Croatia has one time zone. A region code is a county (`1`–`21`) or a GeoNames code of a town,
 * municipality or city district (digits); any other one is an error, never a guess.
 */
function timeZoneOfRegion(code: string): string {
	if (!/^(?:[1-9]|1\d|2[01]|\d{5,9})$/.test(code)) {
		throw new RangeError(`Unknown Croatian region code "${code}"`);
	}
	return "Europe/Zagreb";
}

/**
 * Croatia, opened from the health insurer's lists of the doctors it contracts in primary care
 * (Hrvatski zavod za zdravstveno osiguranje, "Ugovoreni subjekti", under HZZO's Otvorena dozvola,
 * docs/adr/0002-multi-country.md, "Croatia"): family doctors, paediatricians, gynaecologists and
 * dentists, each at the practice the list names, placed in the counties, towns and
 * municipalities of GeoNames (CC BY 4.0). A page is a doctor, named as the insurer publishes
 * them, or an institution or private practice of its other lists (outpatient specialist care, home
 * physiotherapy, home nursing, primary-care laboratories, pharmacies, hospitals), often named
 * after the person who runs it: a legitimate-interest assessment, an article 14 notice and
 * removal on objection cover both.
 * No booking and no e-identity claim: a page is claimed with documents checked by an
 * administrator.
 */
export const croatia: CountryAdapter = {
	code: "HR",
	segment: "hr",
	defaultLocale: "hr",
	defaultTimeZone: "Europe/Zagreb",
	timeZones: ["Europe/Zagreb"],
	timeZoneOf: timeZoneOfRegion,
	registries: [
		...HR_LIST_IDS.map((id) => ({
			id,
			name: LIST_NAMES[id],
			publisher: HZZO,
			url: HZZO_LISTS_PAGE,
			licence: OTVORENA_DOZVOLA,
			licenceUrl: OTVORENA_DOZVOLA_URL,
			attribution: HZZO_ATTRIBUTION,
			provides: (HR_FACILITY_LIST_IDS as readonly string[]).includes(id)
				? (["establishments", "activities"] as const)
				: (["practitioners", "activities"] as const),
		})),
		{
			id: "hr-geonames",
			name: "GeoNames: županije, gradovi, općine, gradske četvrti, naselja i poštanski brojevi",
			publisher: "GeoNames (geonames.org)",
			url: "https://www.geonames.org/",
			licence: "Creative Commons Imenovanje 4.0 međunarodna (CC BY 4.0)",
			licenceUrl: "https://creativecommons.org/licenses/by/4.0/deed.hr",
			attribution: "GeoNames, geonames.org (CC BY 4.0)",
			provides: ["places"],
		},
		{
			id: "hr-dgu-adrese",
			name: "Adrese (INSPIRE): kućni brojevi, ulice i naselja",
			publisher: "Državna geodetska uprava (DGU)",
			url: "https://geoportal.dgu.hr/services/atom/ad/xml",
			licence: OTVORENA_DOZVOLA_GOV,
			licenceUrl: OTVORENA_DOZVOLA_GOV_URL,
			attribution: HZZO_ATTRIBUTION,
			provides: ["places"],
		},
		{
			id: "hr-zagreb-cetvrti",
			name: "Gradske četvrti – prostorna jedinica mjesne samouprave za područje Grada Zagreba",
			publisher: "Grad Zagreb",
			url: "https://data.zagreb.hr/dataset/9c52e229-09bf-4569-8e01-37f338070d02",
			licence: OTVORENA_DOZVOLA_GOV,
			licenceUrl: OTVORENA_DOZVOLA_GOV_URL,
			attribution: HZZO_ATTRIBUTION,
			provides: ["places"],
		},
	],
	practitionerIds: [
		{
			id: HR_ID_SCHEME,
			name: "Šifra doktora (HZZO)",
			issuer: "Hrvatski zavod za zdravstveno osiguranje",
			isValid: isValidHrSourceId,
		},
		...HR_FACILITY_ID_SCHEMES.map((id) => ({
			id,
			name: FACILITY_SCHEME_NAMES[id],
			issuer: "Hrvatski zavod za zdravstveno osiguranje",
			isValid: (value: string) => isValidHrSchemeId(id, value),
		})),
	],
	taxonomy: {
		professions: HR_PROFESSIONS,
		defaultProfessions: HR_DEFAULT_PROFESSIONS,
		listingSlugFor: hrListingSlugFor,
		isListingSlug: isHrListingSlug,
	},
	phone: { callingCodes: ["385"], toE164: (raw) => toE164Hr(raw), format: formatPhoneHr },
	address: {
		postcode: HR_POSTCODE,
		// A Croatian address: the street and number, then the postcode and the settlement
		// (`Antuna Mihanovića 8`, `43000 Bjelovar`); the lists give no postcode for some settlements.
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
				"Zakon o elektroničkoj trgovini (NN 173/03, 67/08, 36/09, 130/11, 30/14, 32/19), article 6: the information a service provider gives",
		},
		{
			id: "privacy",
			pathname: "/confidentialite",
			basis:
				"GDPR articles 13, 14 and 21; Zakon o provedbi Opće uredbe o zaštiti podataka (NN 42/18)",
		},
		{ id: "terms", pathname: "/conditions", basis: "Terms of use of the service" },
		{
			id: "accessibility",
			pathname: "/accessibilite",
			basis:
				"Voluntary statement: the Zakon o pristupačnosti mrežnih stranica i programskih rješenja za pokretne uređaje tijela javnog sektora (NN 17/19) binds public sector bodies",
		},
	],
	healthDataHosting: {
		regime: "GDPR and NN 42/18",
		basis:
			"No hosting certification: GDPR and the Zakon o provedbi Opće uredbe o zaštiti podataka (NN 42/18); the Zakon o podacima i informacijama u zdravstvu (NN 14/19) governs the records providers keep",
		url: "https://narodne-novine.nn.hr/clanci/sluzbeni/2018_05_42_805.html",
	},
	features: { directory: true, booking: false, eIdentityClaim: false },
};
