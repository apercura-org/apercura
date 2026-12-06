import { formatPhoneIs, IS_POSTCODE, toE164Is } from "../phone-is";
import { IS_ID_SCHEMES, type IsIdScheme, isValidIsSourceId } from "../slugs";
import {
	IS_DEFAULT_PROFESSIONS,
	IS_PROFESSIONS,
	icelandListingSlugFor,
	isIsListingSlug,
} from "../taxonomy/is";
import { geonamesSource } from "./geonames";
import type { CountryAdapter, IdentifierScheme } from "./types";

const CC_BY_4 = "Creative Commons Nafngreining 4.0 Alþjóðlegt (CC BY 4.0)";
const CC_BY_4_URL = "https://creativecommons.org/licenses/by/4.0/deed.is";

/** Lyfjastofnun's page listing every pharmacy and pharmacy branch ("Öll apótek og lyfsölur"). */
export const IS_PHARMACIES_PAGE = "https://island.is/s/lyfjastofnun/apotek";

/** Lyfjastofnun's page listing the medical centres it supervises ("Læknastöðvar"). */
export const IS_MEDICAL_CENTRES_PAGE = "https://island.is/s/lyfjastofnun/laeknastodvar";

/** The agency's legal disclaimer ("Lagalegur fyrirvari"), whose permission the lists are reused under. */
export const IS_DISCLAIMER_PAGE = "https://island.is/s/lyfjastofnun/lagalegur-fyrirvari";

/**
 * The public API both pages read their lists from: the pharmacies with their branches
 * (`lyfjabudir`) and the medical centres (`laeknastodvar`), JSON arrays.
 */
export const IS_API_URLS = {
	pharmacies: "https://api.serlyfjaskra.is/api/v1/Eftirlit/lyfjabudir",
	medicalCentres: "https://api.serlyfjaskra.is/api/v1/Eftirlit/laeknastodvar",
} as const;

/**
 * The permission the agency's legal disclaimer gives ("Lagalegur fyrirvari", last updated 9
 * January 2023), word for word: the information on its website may be reused as long as the
 * sources are cited, by reference to the relevant subpages.
 */
export const IS_PERMISSION =
	"Heimilt er að endurnýta upplýsingar sem koma fram á vefsvæði Lyfjastofnunar svo framarlega sem vísað er í heimildir á viðeigandi undirsíður.";

/**
 * Iceland's eight regions (landshlutar), by their ISO 3166-2 code (`IS-1` … `IS-8`, written
 * without the country), with the slug of their page. A municipality's region is the first digit
 * of its code in the National Registry's numbering (Þjóðskrá's sveitarfélagsnúmer: `1000`
 * Kópavogur in region 1, `6000` Akureyri in region 6), Reykjavík's `0000` in the capital region.
 */
export const IS_REGIONS: Readonly<Record<string, { name: string; slug: string }>> = {
	"1": { name: "Höfuðborgarsvæðið", slug: "hofudborgarsvaedid" },
	"2": { name: "Suðurnes", slug: "sudurnes" },
	"3": { name: "Vesturland", slug: "vesturland" },
	"4": { name: "Vestfirðir", slug: "vestfirdir" },
	"5": { name: "Norðurland vestra", slug: "nordurland-vestra" },
	"6": { name: "Norðurland eystra", slug: "nordurland-eystra" },
	"7": { name: "Austurland", slug: "austurland" },
	"8": { name: "Suðurland", slug: "sudurland" },
};

/**
 * The 62 municipalities (sveitarfélög), by their four-digit code in the National Registry (the
 * code GeoNames gives them as second-level divisions), named as a page names them: the town a
 * municipality is called after rather than its formal style (`Reykjavíkurborg` → `Reykjavík`,
 * `Kópavogsbær` → `Kópavogur`, `Sveitarfélagið Árborg` → `Árborg`), a rural one by its own name
 * (`Hvalfjarðarsveit`, `Flóahreppur`).
 */
export const IS_MUNICIPALITIES: Readonly<Record<string, string>> = {
	"0000": "Reykjavík",
	"1000": "Kópavogur",
	"1100": "Seltjarnarnes",
	"1300": "Garðabær",
	"1400": "Hafnarfjörður",
	"1604": "Mosfellsbær",
	"1606": "Kjósarhreppur",
	"2000": "Reykjanesbær",
	"2300": "Grindavík",
	"2506": "Vogar",
	"2507": "Suðurnesjabær",
	"3000": "Akranes",
	"3506": "Skorradalshreppur",
	"3511": "Hvalfjarðarsveit",
	"3609": "Borgarbyggð",
	"3709": "Grundarfjörður",
	"3713": "Eyja- og Miklaholtshreppur",
	"3714": "Snæfellsbær",
	"3716": "Stykkishólmur",
	"3811": "Dalabyggð",
	"4100": "Bolungarvík",
	"4200": "Ísafjarðarbær",
	"4502": "Reykhólahreppur",
	"4607": "Vesturbyggð",
	"4803": "Súðavíkurhreppur",
	"4901": "Árneshreppur",
	"4902": "Kaldrananeshreppur",
	"4911": "Strandabyggð",
	"5200": "Skagafjörður",
	"5508": "Húnaþing vestra",
	"5609": "Skagaströnd",
	"5613": "Húnabyggð",
	"6000": "Akureyri",
	"6100": "Norðurþing",
	"6250": "Fjallabyggð",
	"6400": "Dalvíkurbyggð",
	"6513": "Eyjafjarðarsveit",
	"6515": "Hörgársveit",
	"6601": "Svalbarðsstrandarhreppur",
	"6602": "Grýtubakkahreppur",
	"6611": "Tjörneshreppur",
	"6612": "Þingeyjarsveit",
	"6709": "Langanesbyggð",
	"7300": "Fjarðabyggð",
	"7400": "Múlaþing",
	"7502": "Vopnafjarðarhreppur",
	"7505": "Fljótsdalshreppur",
	"7708": "Hornafjörður",
	"8000": "Vestmannaeyjar",
	"8200": "Árborg",
	"8508": "Mýrdalshreppur",
	"8509": "Skaftárhreppur",
	"8610": "Ásahreppur",
	"8613": "Rangárþing eystra",
	"8614": "Rangárþing ytra",
	"8710": "Hrunamannahreppur",
	"8716": "Hveragerði",
	"8717": "Ölfus",
	"8719": "Grímsnes- og Grafningshreppur",
	"8720": "Skeiða- og Gnúpverjahreppur",
	"8721": "Bláskógabyggð",
	"8722": "Flóahreppur",
};

/**
 * Municipalities merged into another since GeoNames last drew them, by their former code: the
 * municipality that took them over. Tálknafjarðarhreppur joined Vesturbyggð and Skagabyggð
 * Húnabyggð in 2024; their places are read as the survivor's.
 */
export const IS_MERGED_MUNICIPALITIES: Readonly<Record<string, string>> = {
	"4604": "4607",
	"5611": "5613",
};

/** A municipality's code as it stands today (`4604` → `4607`), or null when it is none. */
export function isMunicipalityOf(code: string | null | undefined): string | null {
	const value = (code ?? "").trim();
	const current = IS_MERGED_MUNICIPALITIES[value] ?? value;
	return IS_MUNICIPALITIES[current] ? current : null;
}

/** The region of a municipality's code (`1000` → `1`, `0000` → `1`), or null when it is none. */
export function isRegionOfMunicipality(code: string | null | undefined): string | null {
	const current = isMunicipalityOf(code);
	if (!current) return null;
	const digit = current[0] === "0" ? "1" : (current[0] ?? "");
	return IS_REGIONS[digit] ? digit : null;
}

/**
 * The nominative of the post towns the agency's lists sometimes write in the dative, the case
 * an address takes after "í" or "á" (`203 Kópavogi` → `Kópavogur`, `800 Selfossi` → `Selfoss`).
 * A page prints the town as Pósturinn names it, in the nominative.
 */
export const IS_POST_TOWN_NOMINATIVES: Readonly<Record<string, string>> = {
	Kópavogi: "Kópavogur",
	Garðabæ: "Garðabær",
	Hafnarfirði: "Hafnarfjörður",
	Mosfellsbæ: "Mosfellsbær",
	Seltjarnarnesi: "Seltjarnarnes",
	Álftanesi: "Álftanes",
	Reykjanesbæ: "Reykjanesbær",
	Vogum: "Vogar",
	Akranesi: "Akranes",
	Borgarnesi: "Borgarnes",
	Stykkishólmi: "Stykkishólmur",
	Grundarfirði: "Grundarfjörður",
	Búðardal: "Búðardalur",
	Ísafirði: "Ísafjörður",
	Patreksfirði: "Patreksfjörður",
	Tálknafirði: "Tálknafjörður",
	Bíldudal: "Bíldudalur",
	Hvammstanga: "Hvammstangi",
	Blönduósi: "Blönduós",
	Sauðárkróki: "Sauðárkrókur",
	Siglufirði: "Siglufjörður",
	Ólafsfirði: "Ólafsfjörður",
	Egilsstöðum: "Egilsstaðir",
	Seyðisfirði: "Seyðisfjörður",
	Reyðarfirði: "Reyðarfjörður",
	Eskifirði: "Eskifjörður",
	Neskaupstað: "Neskaupstaður",
	Fáskrúðsfirði: "Fáskrúðsfjörður",
	Vopnafirði: "Vopnafjörður",
	Djúpavogi: "Djúpivogur",
	Selfossi: "Selfoss",
	Eyrarbakka: "Eyrarbakki",
	Laugarvatni: "Laugarvatn",
	Flúðum: "Flúðir",
	Hellu: "Hella",
	Hvolsvelli: "Hvolsvöllur",
	Kirkjubæjarklaustri: "Kirkjubæjarklaustur",
	Vestmannaeyjum: "Vestmannaeyjar",
};

/** A post town in the nominative (`Kópavogi` → `Kópavogur`); a town already in it is returned as is. */
export function isPostTownNominative(town: string): string {
	const text = town.replace(/\s+/g, " ").trim();
	return IS_POST_TOWN_NOMINATIVES[text] ?? text;
}

/**
 * Iceland has one time zone (Atlantic/Reykjavik, UTC all year). A region code is a region's
 * (`1`–`8`) or a municipality's four-digit code (`6000`); anything else is an error, never a
 * guess.
 */
function timeZoneOfRegion(code: string): string {
	if (!(IS_REGIONS[code] || IS_MUNICIPALITIES[code])) {
		throw new RangeError(`Unknown Icelandic region "${code}"`);
	}
	return "Atlantic/Reykjavik";
}

const scheme = (id: IsIdScheme, name: string, issuer: string): IdentifierScheme => ({
	id,
	name,
	issuer,
	isValid: (value) => isValidIsSourceId(id, value),
});

/**
 * Iceland, opened from the lists the Icelandic Medicines Agency (Lyfjastofnun) publishes of the
 * places it supervises: every pharmacy and pharmacy branch ("Öll apótek og lyfsölur") and the
 * medical centres ("Læknastöðvar"), read from the public API its pages are built from, reused
 * under the permission of its legal disclaimer (`IS_PERMISSION`) with the sources cited by their
 * subpages ("Heimild: Lyfjastofnun"). Placed in GeoNames' municipalities (CC BY 4.0), in the eight
 * regions, at their postcode: the lists give no coordinates.
 *
 * Places only, never people: the lists name the pharmacist who holds a pharmacy's licence
 * (lyfsöluleyfishafi), which is never read, nor are the fax numbers, the e-mail addresses (often
 * a named person's) or the company ID numbers (kennitala). Iceland publishes no open list of its
 * health professionals, hospitals or health centres (docs/adr/0002-multi-country.md, "Iceland").
 * Pages are factual and name no medicine. No booking and no e-identity claim: a place claims its
 * page with documents checked by an administrator.
 */
export const iceland: CountryAdapter = {
	code: "IS",
	segment: "is",
	defaultLocale: "is",
	defaultTimeZone: "Atlantic/Reykjavik",
	timeZones: ["Atlantic/Reykjavik"],
	timeZoneOf: timeZoneOfRegion,
	registries: [
		{
			id: "is-lyfjastofnun-apotek",
			name: "Öll apótek og lyfsölur",
			publisher: "Lyfjastofnun",
			url: IS_PHARMACIES_PAGE,
			licence: "Heimild Lyfjastofnunar til endurnýtingar upplýsinga, með tilvísun í heimildir",
			licenceUrl: IS_DISCLAIMER_PAGE,
			// The credit the permission asks for: the source cited by its subpage.
			attribution: "Heimild: Lyfjastofnun, island.is/s/lyfjastofnun/apotek",
			provides: ["practitioners", "activities"],
		},
		{
			id: "is-lyfjastofnun-laeknastodvar",
			name: "Læknastöðvar",
			publisher: "Lyfjastofnun",
			url: IS_MEDICAL_CENTRES_PAGE,
			licence: "Heimild Lyfjastofnunar til endurnýtingar upplýsinga, með tilvísun í heimildir",
			licenceUrl: IS_DISCLAIMER_PAGE,
			attribution: "Heimild: Lyfjastofnun, island.is/s/lyfjastofnun/laeknastodvar",
			provides: ["practitioners", "activities"],
		},
		{
			id: "is-osm",
			name: "OpenStreetMap",
			publisher: "OpenStreetMap contributors",
			url: "https://www.openstreetmap.org/copyright",
			licence: "ODbL 1.0",
			licenceUrl: "https://opendatacommons.org/licenses/odbl/1-0/",
			attribution: "© OpenStreetMap contributors (ODbL 1.0)",
			provides: ["practitioners", "activities"],
			asOf: "2026-12-06",
		},
		{
			id: "is-geonames",
			name: "GeoNames: landshlutar, sveitarfélög, þéttbýlisstaðir og póstnúmer á Íslandi",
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
			"IS-APOTEK",
			"Key of a pharmacy (apótek), derived from its name in Lyfjastofnun's list",
			"Apercura, from Lyfjastofnun's list of pharmacies, which numbers none",
		),
		scheme(
			"IS-UTIBU",
			"Key of a pharmacy branch (lyfjaútibú), derived from its name in Lyfjastofnun's list",
			"Apercura, from Lyfjastofnun's list of pharmacies, which numbers none",
		),
		scheme(
			"IS-LAEKNASTOD",
			"Key of a medical centre (læknastöð), derived from its name in Lyfjastofnun's list",
			"Apercura, from Lyfjastofnun's list of medical centres, which numbers none",
		),
		scheme("IS-OSM", "OpenStreetMap node identifier", "OpenStreetMap"),
	],
	taxonomy: {
		professions: IS_PROFESSIONS,
		defaultProfessions: IS_DEFAULT_PROFESSIONS,
		listingSlugFor: icelandListingSlugFor,
		isListingSlug: isIsListingSlug,
	},
	phone: { callingCodes: ["354"], toE164: (raw) => toE164Is(raw), format: formatPhoneIs },
	address: {
		postcode: IS_POSTCODE,
		// An Icelandic address: the street and number, then the postcode and the post town
		// (`Hafnarstræti 97`, `600 Akureyri`).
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
				"Lög nr. 30/2002 um rafræn viðskipti og aðra rafræna þjónustu (the e-Commerce Directive, incorporated into the EEA Agreement): the service provider's name, geographical address, e-mail address, business register number and VAT number; a provider established in another EEA state follows its own state's rules",
		},
		{
			id: "privacy",
			pathname: "/confidentialite",
			basis:
				"GDPR articles 13, 14 and 21 (incorporated into the EEA Agreement); lög nr. 90/2018 um persónuvernd og vinnslu persónuupplýsinga; supervisory authority: Persónuvernd",
		},
		{ id: "terms", pathname: "/conditions", basis: "Skilmálar um notkun þjónustunnar" },
		{
			id: "accessibility",
			pathname: "/accessibilite",
			basis:
				"Voluntary statement: the Web Accessibility Directive (Directive (EU) 2016/2102) binds public sector bodies, and the European Accessibility Act (Directive (EU) 2019/882) covers e-commerce and the other services it lists, not a free directory",
		},
	],
	healthDataHosting: {
		regime: "GDPR and lög nr. 90/2018",
		basis:
			"No hosting certification for a directory: the GDPR and the Icelandic Data Protection Act (lög nr. 90/2018); the Medical Records Act (lög nr. 55/2009 um sjúkraskrár) governs the records care providers keep, which a directory without booking does not keep",
		url: "https://www.personuvernd.is",
	},
	features: { directory: true, booking: false, eIdentityClaim: false },
};

/** The identifier schemes of the Icelandic market, as stored in `directory.practitioners.id_scheme`. */
export const IS_SCHEME_IDS = Object.keys(IS_ID_SCHEMES) as IsIdScheme[];
