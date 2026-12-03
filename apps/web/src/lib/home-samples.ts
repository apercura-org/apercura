import { type Locale, type MarketCountry, marketOf } from "~/i18n/locales";

/*
 * The fictitious pages a market's home shows: the specimen page and the sample stamps of the
 * opening. Each market shows what its directory lists, in its own language: practitioners in
 * France, Austria, Slovenia and Croatia (their doctors) and Czechia (practices under a doctor's name, a
 * pharmacy); practices, facilities, pharmacies or hospitals in the UK, Spain, Italy, Germany,
 * Switzerland, Estonia, Poland, Ireland, Finland, Cyprus, Sweden, Malta, the Netherlands, Denmark, Slovakia and Iceland, licensed institutions in Lithuania. The names
 * and addresses say plainly that they are examples ("Exemple", "Muster", "Example", "Ejemplo",
 * "Esempio", "Příklad", "Näidis", "Przykład", "Esimerkki", "Pavyzdys", "Primer", "Zgled", "Primjer", "Παράδειγμα", "Exempel", "Voorbeeld", "Príklad", "Vzor", "Eksempel", "Dæmi"), never a
 * real person, practice or place of care; the identifiers are shaped like the market's but
 * synthetic.
 *
 * One sample per state of a page, as the stamp prints it (DESIGN.md, "Stamp"): unclaimed
 * (outlined), verified (solid) and claimed, a claim being checked (dashed over a hatch). Every
 * market can reach the three: a page is claimed with a document an administrator reviews
 * wherever no e-identity is open (`claimPolicyOf` in `@apercura/core`), and France adds Pro
 * Santé Connect and the registry's email.
 */

/** The state of a page, as `Practitioner.status` words it. */
export type SampleStatus = "unclaimed" | "verified" | "claimed";

export type HomeSample = {
	name: string;
	/** The listing slug its kind is read from (`labels.occupation`). */
	listing: string;
	/** Grammatical gender of the kind's label, where the language has one. */
	gender: "female" | "other";
	address: string;
	/** The identifier as the market's pages print it (an RPPS, an ODS code, a page key). */
	identifier: string;
	status: SampleStatus;
};

/** Three samples, in the order of the states: unclaimed (the specimen), verified, claimed. */
export type HomeSamples = readonly [HomeSample, HomeSample, HomeSample];

/** The date the specimen page says it was updated: fixed, it is no real page. */
export const SPECIMEN_UPDATED_AT = "2026-11-19";

const FRANCE: HomeSamples = [
	{
		name: "Dr Exemple Martin",
		listing: "medecin-generaliste",
		gender: "other",
		address: "12 rue de l’Exemple, 69000 Lyon",
		// Luhn-valid but synthetic RPPS numbers.
		identifier: "10000000009",
		status: "unclaimed",
	},
	{
		name: "Dr Exemple Bernard",
		listing: "chirurgien-dentiste",
		gender: "other",
		address: "3 place de l’Exemple, 33000 Bordeaux",
		identifier: "10000000017",
		status: "verified",
	},
	{
		name: "Exemple Durand",
		listing: "infirmier",
		gender: "female",
		address: "8 avenue de l’Exemple, 59000 Lille",
		identifier: "10000000025",
		status: "claimed",
	},
];

const SAMPLES: Readonly<Record<Exclude<MarketCountry, "CH" | "BE">, HomeSamples>> = {
	FR: FRANCE,
	// Austria: doctors and dentists of the Länder's lists (Wien, Steiermark, Salzburg).
	AT: [
		{
			name: "Dr. Maria Muster",
			listing: "allgemeinmedizin",
			gender: "female",
			address: "Musterstraße 12, 1010 Wien",
			identifier: "w000009",
			status: "unclaimed",
		},
		{
			name: "DDr. Thomas Beispiel",
			listing: "zahnaerzte",
			gender: "other",
			address: "Beispielgasse 3, 8010 Graz",
			identifier: "st000017",
			status: "verified",
		},
		{
			name: "Dr. Eva Musterfrau",
			listing: "kinderheilkunde",
			gender: "female",
			address: "Mustergasse 8, 5020 Salzburg",
			identifier: "sb000025",
			status: "claimed",
		},
	],
	// The UK: NHS GP practices, dental practices and pharmacies, never a clinician.
	GB: [
		{
			name: "Example Road Surgery",
			listing: "gp-practices",
			gender: "other",
			address: "12 Example Road, Leeds",
			identifier: "A00009",
			status: "unclaimed",
		},
		{
			name: "Example Dental Care",
			listing: "dental-practices",
			gender: "other",
			address: "3 Sample Street, Bristol",
			identifier: "V000017",
			status: "verified",
		},
		{
			name: "Example Pharmacy",
			listing: "pharmacies",
			gender: "other",
			address: "8 Specimen Way, Cardiff",
			identifier: "FX009",
			status: "claimed",
		},
	],
	// Czechia: the NRPZS's facilities, a doctor's practice under the doctor's name.
	CZ: [
		{
			name: "MUDr. Pavel Příkladný",
			listing: "prakticky-lekar",
			gender: "other",
			address: "Příkladná 12, 110 00 Praha 1",
			identifier: "000009",
			status: "unclaimed",
		},
		{
			name: "MDDr. Eva Příkladná",
			listing: "zubni-lekar",
			gender: "other",
			address: "Náměstí Příkladů 3, 602 00 Brno",
			identifier: "000017",
			status: "verified",
		},
		{
			name: "Lékárna U Vzoru",
			listing: "lekarna",
			gender: "other",
			address: "Vzorná 8, 779 00 Olomouc",
			identifier: "000025",
			status: "claimed",
		},
	],
	// Slovenia: the health insurer's personal doctors, each named as its list names them.
	SI: [
		{
			name: "Ana Primer",
			listing: "druzinski-zdravnik",
			gender: "other",
			address: "Primerna ulica 12, 1000 Ljubljana",
			identifier: "99001",
			status: "unclaimed",
		},
		{
			name: "Marko Zgled",
			listing: "zobozdravnik",
			gender: "other",
			address: "Vzorčna cesta 3, 2000 Maribor",
			identifier: "99002",
			status: "verified",
		},
		{
			name: "Nina Primerna",
			listing: "ginekolog",
			gender: "other",
			address: "Zgledna ulica 8, 3000 Celje",
			identifier: "99003",
			status: "claimed",
		},
	],
	// Croatia: HZZO's contracted doctors, each named as its list names them (synthetic seven-digit
	// codes, as HZZO numbers its doctors).
	HR: [
		{
			name: "Ana Primjer",
			listing: "obiteljska-medicina",
			gender: "other",
			address: "Primjerna ulica 12, 10000 Zagreb",
			identifier: "9990001",
			status: "unclaimed",
		},
		{
			name: "Marko Uzorak",
			listing: "dentalna-medicina",
			gender: "other",
			address: "Uzorna cesta 3, 21000 Split",
			identifier: "9990002",
			status: "verified",
		},
		{
			name: "Ivana Primjerić",
			listing: "ginekologija",
			gender: "other",
			address: "Ogledna ulica 8, 31000 Osijek",
			identifier: "9990003",
			status: "claimed",
		},
	],
	// Spain: the REGCESS's centres.
	ES: [
		{
			name: "Centro de Salud Ejemplo",
			listing: "centros-de-salud",
			gender: "other",
			address: "Calle del Ejemplo 12, 28012 Madrid",
			identifier: "0000000009",
			status: "unclaimed",
		},
		{
			name: "Clínica Dental Muestra",
			listing: "dentistas",
			gender: "other",
			address: "Plaza de la Muestra 3, 41004 Sevilla",
			identifier: "0000000017",
			status: "verified",
		},
		{
			name: "Farmacia Ejemplo",
			listing: "farmacias",
			gender: "other",
			address: "Avenida del Ejemplo 8, 46002 Valencia",
			identifier: "0000000025",
			status: "claimed",
		},
	],
	// Italy: pharmacies, parapharmacies, hospitals and accredited clinics.
	IT: [
		{
			name: "Farmacia dell’Esempio",
			listing: "farmacie",
			gender: "other",
			address: "Via dell’Esempio 12, 00184 Roma",
			identifier: "f0000009",
			status: "unclaimed",
		},
		{
			name: "Casa di cura Villa Esempio",
			listing: "case-di-cura",
			gender: "other",
			address: "Piazza dell’Esempio 3, 20121 Milano",
			identifier: "s000017",
			status: "verified",
		},
		{
			name: "Parafarmacia del Modello",
			listing: "parafarmacie",
			gender: "other",
			address: "Corso dell’Esempio 8, 10121 Torino",
			identifier: "p000025",
			status: "claimed",
		},
	],
	// Germany: hospitals and clinics of the Destatis directory, pharmacies of Thuringia's list.
	DE: [
		{
			name: "Klinikum Musterstadt",
			listing: "krankenhaeuser",
			gender: "other",
			address: "Musterstraße 12, 10115 Berlin",
			identifier: "k0000000009",
			status: "unclaimed",
		},
		{
			name: "Reha-Klinik Am Musterpark",
			listing: "reha-kliniken",
			gender: "other",
			address: "Am Musterpark 3, 04109 Leipzig",
			identifier: "r0000000017",
			status: "verified",
		},
		{
			name: "Apotheke am Musterplatz",
			listing: "apotheken",
			gender: "other",
			address: "Musterplatz 8, 99084 Erfurt",
			identifier: "th9",
			status: "claimed",
		},
	],
	// Estonia: providers of the Health Board's register, a pharmacy of the State Agency of
	// Medicines'. A provider's page prints its first activity licence number.
	EE: [
		{
			name: "Näidise Perearstikeskus",
			listing: "perearstikeskused",
			gender: "other",
			address: "Näidise tn 12, 10117 Tallinn",
			identifier: "L00009",
			status: "unclaimed",
		},
		{
			name: "Näidise Hambakliinik",
			listing: "hambaravi",
			gender: "other",
			address: "Näidise pst 3, 51004 Tartu",
			identifier: "L00017",
			status: "verified",
		},
		{
			name: "Näidisapteek",
			listing: "apteegid",
			gender: "other",
			address: "Näidise väljak 8, 80010 Pärnu",
			identifier: "ap25",
			status: "claimed",
		},
	],
	// Poland: RPWDL's establishments, a primary care clinic, a dental clinic, a hospital.
	PL: [
		{
			name: "Przychodnia Przykładowa",
			listing: "przychodnie-poz",
			gender: "other",
			address: "ul. Przykładowa 12, 00-950 Warszawa",
			identifier: "900001",
			status: "unclaimed",
		},
		{
			name: "Gabinet Stomatologiczny Wzorcowy",
			listing: "stomatologia",
			gender: "other",
			address: "pl. Przykładowy 3, 31-001 Kraków",
			identifier: "900002",
			status: "verified",
		},
		{
			name: "Szpital Przykładowy",
			listing: "szpitale",
			gender: "other",
			address: "ul. Wzorcowa 8, 50-001 Wrocław",
			identifier: "900003",
			status: "claimed",
		},
	], // Norway: establishments of the Central Coordinating Register for Legal Entities, printed
	// with their organisation number (synthetic, the check digit valid).
	NO: [
		{
			name: "Eksempel Legesenter",
			listing: "legekontorer",
			gender: "other",
			address: "Eksempelgata 10, 0150 Oslo",
			identifier: "910 000 039",
			status: "unclaimed",
		},
		{
			name: "Eksempel Tannklinikk",
			listing: "tannklinikker",
			gender: "other",
			address: "Eksempelvegen 7, 2050 Jessheim",
			identifier: "910 000 101",
			status: "verified",
		},
		{
			name: "Apotek 1 Eksempel",
			listing: "apotek",
			gender: "other",
			address: "Eksempelgata 12, 0151 Oslo",
			identifier: "910 000 152",
			status: "claimed",
		},
	],
	// Sweden: pharmacies of the Swedish Medical Products Agency's register, keyed by a synthetic
	// GLN (check digit valid, under no company's prefix), and a health centre of Västra Götaland,
	// keyed by a synthetic HSA-id.
	SE: [
		{
			name: "Exempelapoteket Storgatan",
			listing: "apoteken",
			gender: "other",
			address: "Exempelgatan 1, 111 22 Stockholm",
			identifier: "7359999900017",
			status: "unclaimed",
		},
		{
			name: "Exempel vårdcentral",
			listing: "vardcentraler",
			gender: "other",
			address: "Exempelvägen 7, 411 01 Göteborg",
			identifier: "SE5560000000-EX0001",
			status: "verified",
		},
		{
			name: "Apotek Exempel Malmö",
			listing: "apoteken",
			gender: "other",
			address: "Exempeltorget 3, 211 01 Malmö",
			identifier: "7359999900024",
			status: "claimed",
		},
	],
	// Ireland: pharmacies of the PSI's register, nursing homes of HIQA's, the HSE's hospitals. No
	// Eircode: a real one could name a real address.
	IE: [
		{
			name: "Example Pharmacy",
			listing: "pharmacy",
			gender: "other",
			address: "12 Sample Street, Cork",
			identifier: "p9009",
			status: "unclaimed",
		},
		{
			name: "Example House Nursing Home",
			listing: "nursing-homes",
			gender: "other",
			address: "3 Specimen Road, Galway",
			identifier: "n9017",
			status: "verified",
		},
		{
			name: "Example Community Hospital",
			listing: "hospitals",
			gender: "other",
			address: "8 Example Avenue, Limerick",
			identifier: "h900000025",
			status: "claimed",
		},
	],
	// Finland: public service locations of the Finnish Service Catalogue, a health centre, a dental
	// clinic, a maternity and child health clinic. A page prints the catalogue's id of the location.
	FI: [
		{
			name: "Esimerkkilän terveysasema",
			listing: "terveysasemat",
			gender: "other",
			address: "Esimerkkitie 12, 33100 Tampere",
			identifier: "e5e00000-0000-4000-8000-000000000001",
			status: "unclaimed",
		},
		{
			name: "Esimerkkilän hammashoitola",
			listing: "hammashoitolat",
			gender: "other",
			address: "Esimerkkikatu 3, 20100 Turku",
			identifier: "e5e00000-0000-4000-8000-000000000002",
			status: "verified",
		},
		{
			name: "Esimerkkilän neuvola",
			listing: "neuvolat",
			gender: "other",
			address: "Esimerkkipolku 8, 90100 Oulu",
			identifier: "e5e00000-0000-4000-8000-000000000003",
			status: "claimed",
		},
	],
	// Lithuania: VASPVT's licensed institutions (a medical centre, a primary care clinic, a dental
	// clinic), under their legal form as the register writes them, the postcode before the town
	// (`LT-01100 Vilnius`).
	LT: [
		{
			name: "UAB „Pavyzdinė klinika“",
			listing: "medicinos-centrai",
			gender: "other",
			address: "Pavyzdžio g. 12, LT-01100 Vilnius",
			identifier: "9000-90000009",
			status: "unclaimed",
		},
		{
			name: "VšĮ Pavyzdžio šeimos klinika",
			listing: "seimos-medicina",
			gender: "other",
			address: "Pavyzdinė g. 3, LT-44280 Kaunas",
			identifier: "9001-90000017",
			status: "verified",
		},
		{
			name: "MB „Pavyzdžio odontologija“",
			listing: "odontologijos-klinikos",
			gender: "other",
			address: "Pavyzdžių a. 8, LT-92100 Klaipėda",
			identifier: "9002-90000025",
			status: "claimed",
		},
	],
	// Cyprus: facilities of the Ministry of Health's lists, a pharmacy named after its address (the
	// list names its pharmacist, never read), printed with the page key (synthetic).
	CY: [
		{
			name: "Φαρμακείο, Οδός Παραδείγματος 12, Λευκωσία",
			listing: "farmakeia",
			gender: "other",
			address: "Οδός Παραδείγματος 12, 1010 Λευκωσία",
			identifier: "f901",
			status: "unclaimed",
		},
		{
			name: "Κέντρο Υγείας Παραδείγματος",
			listing: "kentra-ygeias",
			gender: "other",
			address: "Λεωφόρος Παραδείγματος 3, 2003 Στρόβολος",
			identifier: "m00000000a1",
			status: "verified",
		},
		{
			name: "Γενικό Νοσοκομείο Παραδείγματος",
			listing: "nosokomeia",
			gender: "other",
			address: "Οδός Υποδείγματος 215, 2029 Στρόβολος",
			identifier: "m00000000b2",
			status: "claimed",
		},
	],
	// Latvia: GP practices of the National Health Service's list, hospitals, pharmacies.
	LV: [
		{
			name: "Parauga ģimenes ārsta prakse",
			listing: "gimenes-arstu-prakses",
			gender: "other",
			address: "Parauga iela 12, Rīga, LV-1050",
			identifier: "g900000009",
			status: "unclaimed",
		},
		{
			name: "Paraugu slimnīca",
			listing: "slimnicas",
			gender: "other",
			address: "Slimnīcas parauga iela 3, Valmiera, Valmieras nov., LV-4201",
			identifier: "s900017",
			status: "verified",
		},
		{
			name: "Paraugu aptieka",
			listing: "aptiekas",
			gender: "other",
			address: "Aptiekas parauga iela 8, Sigulda, Siguldas nov., LV-2150",
			identifier: "a900025",
			status: "claimed",
		},
	],
	// Malta: community pharmacies of the Medicines Authority's register, keyed by their licence
	// (synthetic numbers above the register's). No postcode: a real one could name a real street.
	MT: [
		{
			name: "Example Pharmacy",
			listing: "community-pharmacies",
			gender: "other",
			address: "12 Example Street, Sliema",
			identifier: "DL 9001",
			status: "unclaimed",
		},
		{
			name: "Example Square Pharmacy",
			listing: "community-pharmacies",
			gender: "other",
			address: "3 Sample Square, Rabat (Gozo)",
			identifier: "DL 9017",
			status: "verified",
		},
		{
			name: "Example Chemists",
			listing: "community-pharmacies",
			gender: "other",
			address: "8 Specimen Road, Birkirkara",
			identifier: "DL 9025",
			status: "claimed",
		},
	],
	// The Netherlands: a pharmacy of the IGJ register (one page per site, never its pharmacist), a
	// hospital and an outpatient clinic of RIVM's list, printed with their page key (synthetic), the
	// postcode of four digits and two letters before the town (`1012 AB Amsterdam`).
	NL: [
		{
			name: "Voorbeeldapotheek Centrum",
			listing: "apotheek",
			gender: "other",
			address: "Voorbeeldstraat 12, 1012 AB Amsterdam",
			identifier: "a990000000901",
			status: "unclaimed",
		},
		{
			name: "Voorbeeld Ziekenhuis",
			listing: "ziekenhuis",
			gender: "other",
			address: "Proefziekenhuislaan 1, 3512 AB Utrecht",
			identifier: "z990917",
			status: "verified",
		},
		{
			name: "Voorbeeld Polikliniek",
			listing: "buitenpolikliniek",
			gender: "other",
			address: "Proefstraat 2, 4461 AB Goes",
			identifier: "z990925",
			status: "claimed",
		},
	],
	DK: [
		{
			name: "Eksempel Apotek",
			listing: "apoteker",
			gender: "other",
			address: "Eksempelvej 12, 8000 Aarhus C",
			identifier: "9901",
			status: "unclaimed",
		},
		{
			name: "Eksempelgårdens Apotek",
			listing: "apoteker",
			gender: "other",
			address: "Eksempelgade 3, 5000 Odense C",
			identifier: "9902",
			status: "verified",
		},
		{
			name: "Eksempel Apotek, filial Eksempelby",
			listing: "apoteker",
			gender: "other",
			address: "Eksempel Allé 8, 2900 Hellerup",
			identifier: "9901-1",
			status: "claimed",
		},
	],

	// Slovakia: the Banská Bystrica and Trnava regions' facilities and pharmacies.
	SK: [
		{
			name: "Všeobecná ambulancia pre dospelých, Zvolen, (Príklad s.r.o.)",
			listing: "vseobecni-lekari-pre-dospelych",
			gender: "other",
			address: "Príkladová 12, 960 01 Zvolen",
			identifier: "b0000000901",
			status: "unclaimed",
		},
		{
			name: "Lekáreň Vzor",
			listing: "lekarne",
			gender: "other",
			address: "Vzorová 3, 974 01 Banská Bystrica",
			identifier: "bl99901",
			status: "verified",
		},
		{
			name: "Ambulancia zubného lekárstva, Trnava, (Vzor Dent s.r.o.)",
			listing: "zubne-ambulancie",
			gender: "other",
			address: "Ukážková 8, 917 01 Trnava",
			identifier: "t999901",
			status: "claimed",
		},
	],
	IS: [
		{
			name: "Dæmaapótek",
			listing: "lyfjabudir",
			gender: "other",
			address: "Dæmagata 12, 600 Akureyri",
			identifier: "a0000000001",
			status: "unclaimed",
		},
		{
			name: "Læknastöð Dæmis",
			listing: "laeknastodvar",
			gender: "other",
			address: "Dæmastræti 3, 101 Reykjavík",
			identifier: "l0000000002",
			status: "verified",
		},
		{
			name: "Dæmaapótek - lyfjaútibú B Dæmavík",
			listing: "lyfjautibu",
			gender: "other",
			address: "Dæmavegur 8, 640 Húsavík",
			identifier: "u0000000003",
			status: "claimed",
		},
	],
};

/**
 * Switzerland, in each of its languages, from cantons whose lists it publishes: hospitals
 * everywhere (the FOPH's figures), nursing homes of Bern and Geneva, pharmacies of
 * Basel-Landschaft and Geneva. Ticino has no list of its own, so its samples are hospitals and
 * clinics only. Swiss German writes no "ß".
 */
const SWITZERLAND: Readonly<Record<"de-CH" | "fr-CH" | "it-CH", HomeSamples>> = {
	"de-CH": [
		{
			name: "Spital Musterwil",
			listing: "spital",
			gender: "other",
			address: "Musterstrasse 12, 8001 Zürich",
			identifier: "h900000009",
			status: "unclaimed",
		},
		{
			name: "Alters- und Pflegeheim Musterhalde",
			listing: "pflegeheim",
			gender: "other",
			address: "Musterweg 3, 3011 Bern",
			identifier: "bee900000017",
			status: "verified",
		},
		{
			name: "Apotheke zum Muster",
			listing: "apotheke",
			gender: "other",
			address: "Musterplatz 8, 4410 Liestal",
			identifier: "blp7600000000009",
			status: "claimed",
		},
	],
	"fr-CH": [
		{
			name: "Hôpital de l’Exemple",
			listing: "spital",
			gender: "other",
			address: "Rue de l’Exemple 12, 1205 Genève",
			identifier: "h900000009",
			status: "unclaimed",
		},
		{
			name: "EMS Les Exemples",
			listing: "pflegeheim",
			gender: "other",
			address: "Chemin de l’Exemple 3, 1206 Genève",
			identifier: "gee900000017",
			status: "verified",
		},
		{
			name: "Pharmacie de l’Exemple",
			listing: "apotheke",
			gender: "other",
			address: "Place de l’Exemple 8, 1204 Genève",
			identifier: "gep900000025",
			status: "claimed",
		},
	],
	"it-CH": [
		{
			name: "Ospedale dell’Esempio",
			listing: "spital",
			gender: "other",
			address: "Via dell’Esempio 12, 6900 Lugano",
			identifier: "h900000009",
			status: "unclaimed",
		},
		{
			name: "Clinica di riabilitazione Esempio",
			listing: "rehaklinik",
			gender: "other",
			address: "Piazza dell’Esempio 3, 6600 Locarno",
			identifier: "h900000017",
			status: "verified",
		},
		{
			name: "Clinica psichiatrica Modello",
			listing: "psychiatrische-klinik",
			gender: "other",
			address: "Viale del Modello 8, 6850 Mendrisio",
			identifier: "h900000025",
			status: "claimed",
		},
	],
};

/**
 * Belgium, in each of its languages: a Flemish hospital campus and mental-health centre (the
 * Department of Care's list, keyed by their CoBRHA number) and a Walloon care home (AViQ's list,
 * keyed by its number at the Public Service of Wallonia), printed with their page key (synthetic).
 */
const BELGIUM: Readonly<Record<"nl-BE" | "fr-BE", HomeSamples>> = {
	"nl-BE": [
		{
			name: "WZC Voorbeeldhof",
			listing: "woonzorgcentra",
			gender: "other",
			address: "Voorbeeldstraat 12, 9000 Gent",
			identifier: "v99990",
			status: "unclaimed",
		},
		{
			name: "AZ Voorbeeld, Campus Proefveld",
			listing: "ziekenhuizen",
			gender: "other",
			address: "Proefveldlaan 1, 2000 Antwerpen",
			identifier: "v99991s0a1b2c",
			status: "verified",
		},
		{
			name: "CGG Voorbeeldregio",
			listing: "geestelijke-gezondheidszorg",
			gender: "other",
			address: "Voorbeeldplein 4, 3500 Hasselt",
			identifier: "v99992",
			status: "claimed",
		},
	],
	"fr-BE": [
		{
			name: "Résidence de l’Exemple",
			listing: "woonzorgcentra",
			gender: "other",
			address: "Rue de l’Exemple 62, 4000 Liège",
			identifier: "w162063999",
			status: "unclaimed",
		},
		{
			name: "AZ Voorbeeld, Campus Proefveld",
			listing: "ziekenhuizen",
			gender: "other",
			address: "Proefveldlaan 1, 2000 Antwerpen",
			identifier: "v99991s0a1b2c",
			status: "verified",
		},
		{
			name: "Home Exemple Sainte-Anne",
			listing: "woonzorgcentra",
			gender: "other",
			address: "Avenue de l’Exemple 3, 5000 Namur",
			identifier: "w192094998",
			status: "claimed",
		},
	],
};

/** The samples a locale's home shows: its market's, in Switzerland and Belgium its language's too. */
export function homeSamples(locale: Locale): HomeSamples {
	if (locale === "de-CH" || locale === "fr-CH" || locale === "it-CH") return SWITZERLAND[locale];
	if (locale === "nl-BE" || locale === "fr-BE") return BELGIUM[locale];
	const market = marketOf(locale);
	return market === "CH"
		? SWITZERLAND["de-CH"]
		: market === "BE"
			? BELGIUM["nl-BE"]
			: SAMPLES[market];
}

/** The specimen page: the unclaimed sample, as its directory fills it. */
export function specimenOf(locale: Locale): HomeSample {
	return homeSamples(locale)[0];
}
