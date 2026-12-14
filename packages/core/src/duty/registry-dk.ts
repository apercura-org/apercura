import { type DesignatedPharmacy, type DutyMarketInfo, source } from "./channels";

/*
 * Denmark. The Danish Medicines Agency (Lægemiddelstyrelsen) designates the duty pharmacies
 * (vagtapoteker) on the regions' recommendation, for five years, on lists of hours: A (06–24
 * every day), B and C (shorter evening and weekend hours), the exceptions AX and CX, and Steno
 * Apotek in Copenhagen, open around the clock. Between midnight and 06:00 every other pharmacy is
 * closed and the regions' out-of-hours doctors give the medicine needed. A region is its code
 * (the places' department): `1081` Nordjylland, `1082` Midtjylland, `1083` Syddanmark, `1086`
 * Østdanmark (the Capital Region and Region Zealand, merged in the places from 1 January 2027:
 * both former regions' lists and numbers apply there). The list applies from 1 January 2023 to
 * the end of 2027 and the regional numbers may change with the merger: checked on 2026-12-13.
 */

const LMST = source(
	"https://laegemiddelstyrelsen.dk/da/apoteker/apoteker/vagttjeneste/",
	"Lægemiddelstyrelsen",
);
const BEK_1561 = source("https://www.retsinformation.dk/api/pdf/247009", "Retsinformation");
const APOTEKET = source(
	"https://www.apoteket.dk/raadgivning/love-og-regler/vagtapoteker",
	"Danmarks Apotekerforening (apoteket.dk)",
);
const SYDDANMARK = source(
	"https://www.regionsyddanmark.dk/patienter-og-parorende/akuthjaelp/vagtapotek-og-medicin",
	"Region Syddanmark",
);
const MIDTJYLLAND = source(
	"https://www.sundhed.rm.dk/akuthjalp/vagtapoteker/",
	"Region Midtjylland",
);
const NORDJYLLAND = source("https://rn.dk/sundhed/akut-sygdom", "Region Nordjylland");
const NORDJYLLAND_LIST = source(
	"https://rn.dk/sundhed/akut-sygdom/vagtapoteker",
	"Region Nordjylland",
);
const OESTDANMARK = source(
	"https://www.regionoest.dk/om-region-oestdanmark/akutberedskab-og-akuttelefon",
	"Region Østdanmark",
);
const SJAELLAND = source(
	"https://www.regionsjaelland.dk/sundhed/akuthjaelp/laegevagten-ring-1818/abningstider-og-adresser",
	"Region Sjælland",
);

/** The agency's lists of hours (`DutyMarkets.DK.designated.<list>`). */
type DutyList = "national24h" | "listA" | "listAX" | "listB" | "listC" | "listCX";

/** A pharmacy the agency designates for duty on `hours`. */
const vagtapotek = (name: string, town: string, hours: DutyList): DesignatedPharmacy => ({
	name,
	town,
	hours,
	sources: [LMST],
});

export const DK_DUTY_INFO: DutyMarketInfo = {
	country: "DK",
	systemSources: [LMST, BEK_1561],
	channels: [
		{
			id: "dk-laegemiddelstyrelsen",
			kind: "web",
			key: "agencyList",
			url: LMST.url,
			sources: [LMST],
		},
		{ id: "dk-apoteket", kind: "web", key: "apoteket", url: APOTEKET.url, sources: [APOTEKET] },
		{
			id: "dk-pharmacy-advice",
			kind: "phone",
			key: "pharmacyAdvice",
			number: "91 91 83 83",
			dial: "+4591918383",
			sources: [SYDDANMARK],
		},
		{ id: "dk-notice", kind: "notice", key: "notice", sources: [BEK_1561] },
	],
	areas: [
		{
			id: "dk-region-1081",
			departments: ["1081"],
			channels: [
				{
					id: "dk-list-1081",
					kind: "web",
					key: "regionList",
					name: "Region Nordjylland",
					url: NORDJYLLAND_LIST.url,
					sources: [NORDJYLLAND_LIST],
				},
			],
			designated: [
				vagtapotek("Aalborg Budolfi Apotek", "Aalborg", "listA"),
				vagtapotek("Hjørring Hjorte Apotek", "Hjørring", "listB"),
				vagtapotek("Thisted Løve Apotek", "Thisted", "listC"),
				vagtapotek("Apoteket Fyrkat", "Hobro", "listC"),
				vagtapotek("Rådhus Apoteket Frederikshavn", "Frederikshavn", "listC"),
				vagtapotek("Nykøbing Sct. Clemens Apotek", "Nykøbing Mors", "listC"),
				vagtapotek("Skagen Apotek", "Skagen", "listCX"),
			],
			emergency: [
				{
					number: "70 150 300",
					dial: "+4570150300",
					label: "outOfHours",
					detail: "nordjylland",
					sources: [NORDJYLLAND],
				},
			],
		},
		{
			id: "dk-region-1082",
			departments: ["1082"],
			channels: [
				{
					id: "dk-list-1082",
					kind: "web",
					key: "regionList",
					name: "Region Midtjylland",
					url: MIDTJYLLAND.url,
					sources: [MIDTJYLLAND],
				},
			],
			designated: [
				vagtapotek("Aarhus Løve Apotek", "Aarhus", "listA"),
				vagtapotek("Herning Løve Apotek", "Herning", "listB"),
				vagtapotek("Horsens Svane Apotek", "Horsens", "listB"),
				vagtapotek("Viborg Svane Apotek", "Viborg", "listB"),
				vagtapotek("Holstebro Koala Apotek", "Holstebro", "listB"),
				vagtapotek("Randers Sønderbro Apotek", "Randers", "listB"),
				vagtapotek("Silkeborg Svane Apotek", "Silkeborg", "listB"),
				vagtapotek("Grenaa Apotek", "Grenaa", "listC"),
				vagtapotek("Skive Løve Apotek City Vest", "Skive", "listC"),
				vagtapotek("Søndervig Løve Apotek", "Ringkøbing", "listC"),
			],
			emergency: [
				{
					number: "70 11 31 31",
					dial: "+4570113131",
					label: "outOfHours",
					detail: "midtjylland",
					sources: [MIDTJYLLAND],
				},
			],
		},
		{
			id: "dk-region-1083",
			departments: ["1083"],
			channels: [
				{
					id: "dk-list-1083",
					kind: "web",
					key: "regionList",
					name: "Region Syddanmark",
					url: SYDDANMARK.url,
					sources: [SYDDANMARK],
				},
			],
			designated: [
				vagtapotek("Odense Apotek Ørnen", "Odense", "listA"),
				vagtapotek("Esbjerg Neptun Apotek", "Esbjerg", "listAX"),
				vagtapotek("Apoteket Borgen", "Sønderborg", "listB"),
				vagtapotek("Ulve Apoteket – Kolding Sønderbro", "Kolding", "listB"),
				vagtapotek("Vejle Løve Apotek", "Vejle", "listB"),
				vagtapotek("Tønder Løve Apotek", "Tønder", "listC"),
				vagtapotek("Aabenraa Løve Apotek", "Aabenraa", "listC"),
				vagtapotek("Grindsted Apotek", "Grindsted", "listC"),
				vagtapotek("Vejen Trolde Apotek", "Vejen", "listC"),
				vagtapotek("Rudkøbing Apotek", "Rudkøbing", "listC"),
				vagtapotek("Fredericia Krone Apotek", "Fredericia", "listC"),
				vagtapotek("Svendborg Løve Apotek", "Svendborg", "listC"),
			],
			emergency: [
				{
					number: "70 11 07 07",
					dial: "+4570110707",
					label: "outOfHours",
					sources: [SYDDANMARK],
				},
			],
		},
		{
			id: "dk-region-1086",
			departments: ["1086"],
			designated: [
				// The former Capital Region (Region Hovedstaden).
				vagtapotek("Glostrup Apotek", "Glostrup", "listA"),
				vagtapotek("Sønderbro Apotek", "København S", "listA"),
				vagtapotek("Lyngby Svane Apotek", "Kgs. Lyngby", "listA"),
				vagtapotek("Rønne Apotek", "Rønne", "listB"),
				vagtapotek("Hillerød Frederiksborg Apotek", "Hillerød", "listB"),
				vagtapotek("Rådhusapoteket Helsinge", "Helsinge", "listC"),
				vagtapotek("Helsingør Bycenter Apotek", "Helsingør", "listC"),
				// The former Region Zealand (Region Sjælland).
				vagtapotek("Roskilde Dom Apotek", "Roskilde", "listA"),
				vagtapotek("Holbæk Løve Apotek", "Holbæk", "listB"),
				vagtapotek("Næstved Svane Apotek", "Næstved", "listB"),
				vagtapotek("Nakskov Krone Apotek", "Nakskov", "listC"),
				vagtapotek("Vordingborg Apotek", "Vordingborg", "listC"),
				vagtapotek("Kalundborg Svane Apotek", "Kalundborg", "listC"),
				vagtapotek("Slagelse Rådhusapoteket", "Slagelse", "listC"),
				vagtapotek("Køge Stations Apotek", "Køge", "listC"),
				vagtapotek("Nykøbing Falster Svane Apotek", "Nykøbing Falster", "listC"),
				vagtapotek("Elefant Apoteket Nykøbing", "Nykøbing Sj.", "listC"),
				vagtapotek("Ringsted Apotek", "Ringsted", "listC"),
			],
			emergency: [
				{
					number: "1813",
					dial: "1813",
					label: "outOfHours",
					detail: "hovedstaden",
					sources: [OESTDANMARK],
				},
				{
					number: "1818",
					dial: "1818",
					label: "outOfHours",
					detail: "sjaelland",
					sources: [OESTDANMARK, SJAELLAND],
				},
			],
		},
	],
	notes: [
		{ key: "night", sources: [LMST, NORDJYLLAND_LIST] },
		{ key: "delivery", sources: [BEK_1561] },
		{ key: "nightFee", sources: [APOTEKET] },
	],
	designated: [
		{
			name: "Steno Apotek",
			town: "København V",
			hours: "national24h",
			sources: [LMST],
		},
	],
	emergency: [{ number: "112", dial: "112", label: "emergency", sources: [NORDJYLLAND] }],
};
