/**
 * The SYNTHETIC fixtures of Italy's regional lists (#331), in their publishers' exact formats:
 * Piemonte's public structures and private production units (`;`, quoted), Bolzano's health layers
 * (GeoJSON in ETRS89 / UTM 32N), Trento's structures (`,`, quoted), Lombardy's hospital sites
 * (`,`), Tuscany's pharmacies (`|`, `NULL` for none) and Calabria's register (`;`,
 * Windows-1252, CRLF, an address on two lines).
 *
 * Every place is made up (Esempio, Prova, Fittizio, Campione, Modello…), streets do not exist,
 * phone numbers are in made-up ranges (`011 9000…`, `055 1234…`), and the people some lines name
 * (a manager, a holder, a staff e-mail, a certified e-mail) are invented so the tests can check
 * they are never stored. The municipalities are the fixtures' ISTAT ones (`generate-it.ts`).
 * Never commit real rows. Written by `writeItFixtures` (`bun run --cwd packages/etl fixtures:it`).
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const q = (value: string) => `"${value.replace(/"/g, '""')}"`;

// ---------------------------------------------------------------------------
// Piemonte: public structures (STS.11 and HSP.11)
// ---------------------------------------------------------------------------

const PIEMONTE_PUBLIC_HEADER = [
	"id",
	"id_struttura",
	"cod_struttura",
	"denom_struttura",
	"tipo_struttura",
	"desc_tipo_struttura",
	"data_inizio_validita",
	"desc_ramo",
	"desc_natura",
	"desc_tipo_accreditamento",
	"multi_istituto",
	"id_sede",
	"cod_istat",
	"desc_comune",
	"indirizzo",
	"numero_civico",
	"id_azienda_competenza",
	"cod_azienda",
	"desc_azienda",
	"id_distretto",
	"desc_distretto",
];

type PiemonteStructure = {
	code: string;
	name: string;
	type: string;
	street: string;
	number: string;
	town?: "torino" | "moncalieri";
	hospital?: boolean;
};

const PIEMONTE_TOWNS = {
	torino: ["001272", "TORINO"],
	moncalieri: ["001156", "MONCALIERI"],
} as const;

/** The structures the tests name, then four of each kind in Turin (listings of their own). */
export const PIEMONTE_STRUCTURES: PiemonteStructure[] = [
	{
		code: "049001",
		name: "CONS.FAM.PED. - ESEMPIO",
		type: "ALTRO TIPO STRUTTURA",
		street: "VIA ESEMPIO",
		number: "1",
	},
	{
		code: "049002",
		name: "SER.D. PROVA",
		type: "ALTRO TIPO STRUTTURA",
		street: "VIA PROVA",
		number: "2",
	},
	{
		code: "049003",
		name: "CENTRO SALUTE MENTALE - FITTIZIO",
		type: "ALTRO TIPO STRUTTURA",
		street: "VIA FITTIZIA",
		number: "3",
	},
	{
		code: "049004",
		name: "GUARDIA MEDICA CAMPIONE",
		type: "ALTRO TIPO STRUTTURA",
		street: "PIAZZA CAMPIONE",
		number: "0",
		town: "moncalieri",
	},
	{
		code: "009005",
		name: "POLIAMBULATORIO - MODELLO",
		type: "AMBULATORIO/LABORATORIO",
		street: "CORSO MODELLO",
		number: "5",
	},
	{
		code: "009006",
		name: "CENTRO PRELIEVI ESEMPIO",
		type: "AMBULATORIO/LABORATORIO",
		street: "VIA DEI PRELIEVI",
		number: "6",
	},
	{
		code: "059007",
		name: "CASA DELLA COMUNITA' DI PROVA",
		type: "CASA DELLA COMUNITA'",
		street: "VIA DELLA COMUNITA'",
		number: "7",
	},
	{
		code: "079008",
		name: "R.S.A. - VILLA ESEMPIO",
		type: "RESIDENZIALE",
		street: "VIA DELLA VILLA",
		number: "8",
	},
	{
		code: "079009",
		name: "HOSPICE FITTIZIO",
		type: "RESIDENZIALE",
		street: "VIA DEL SOLLIEVO",
		number: "9",
	},
	// Out of scope: a veterinary service, forensic medicine, a group flat, a hospital (the ministry's).
	{
		code: "049010",
		name: "SERVIZIO VETERINARIO ESEMPIO",
		type: "ALTRO TIPO STRUTTURA",
		street: "VIA DEGLI ANIMALI",
		number: "10",
	},
	{
		code: "049011",
		name: "MEDICINA LEGALE PROVA",
		type: "ALTRO TIPO STRUTTURA",
		street: "VIA LEGALE",
		number: "11",
	},
	{
		code: "079012",
		name: "GRUPPO APPARTAMENTO FITTIZIO SRP 3.2",
		type: "RESIDENZIALE",
		street: "VIA RISERVATA",
		number: "12",
	},
	{
		code: "990011-01",
		name: "OSPEDALE IMMAGINARIO TORINO",
		type: "OSPEDALE GESTIONE DIRETTA PRESIDIO DI ASL",
		street: "CORSO IMMAGINARIO",
		number: "11",
		hospital: true,
	},
	...(["CONSULTORIO", "SER.D.", "CSM", "POLIAMBULATORIO"] as const).flatMap((kind, k) =>
		["ALFA", "BETA", "GAMMA", "DELTA"].map(
			(word, n): PiemonteStructure => ({
				code: `0490${2 + k}${n}`,
				name: `${kind} ${word} ESEMPIO`,
				type: kind === "POLIAMBULATORIO" ? "AMBULATORIO/LABORATORIO" : "ALTRO TIPO STRUTTURA",
				street: `VIA ${word} ESEMPIO`,
				number: String(20 + 10 * k + n),
			}),
		),
	),
];

export function piemonteStruttureCsv(): Buffer {
	const lines = [PIEMONTE_PUBLIC_HEADER.map(q).join(";")];
	PIEMONTE_STRUCTURES.forEach((structure, index) => {
		const [code, comune] = PIEMONTE_TOWNS[structure.town ?? "torino"];
		lines.push(
			[
				String(index + 1),
				String(9000 + index),
				structure.code,
				structure.name,
				structure.hospital ? "OSPEDALIERA" : "TERRITORIALE",
				structure.type,
				"2010-01-01T00:00:00.000Z",
				structure.hospital ? "PUBBLICO - STS11 OSPEDALIERI" : "PUBBLICO - STS11 TERRITORIALI",
				"PUBBLICO",
				"",
				"",
				String(80_000 + index),
				code,
				comune,
				structure.street,
				structure.number,
				"301",
				"301",
				"A.S.L. CITTA' DI ESEMPIO",
				"101",
				"DISTRETTO PROVA",
			]
				.map(q)
				.join(";"),
		);
	});
	return Buffer.from(`${lines.join("\n")}\n`, "utf8");
}

// ---------------------------------------------------------------------------
// Piemonte: private non-hospital production units
// ---------------------------------------------------------------------------

const PIEMONTE_PRIVATE_HEADER = [
	"id",
	"id_unita_produttiva",
	"cod_unita_produttiva",
	"denom_unita_produttiva",
	"data_inizio_validita",
	"id_attivita",
	"desc_attivita",
	"cod_classe_attivita",
	"id_unita_organizzativa",
	"cod_unita_organizzativa",
	"denom_unita_organizzativa",
	"cod_area",
	"desc_area",
	"cod_specialita",
	"sub_cod_specialita",
	"desc_natura",
	"id_struttura",
	"cod_struttura",
	"tipo_struttura",
	"desc_tipo_struttura",
	"denom_struttura",
	"desc_ramo",
	"id_sede",
	"desc_sede",
	"cod_istat",
	"desc_comune",
	"indirizzo",
	"numero_civico",
	"id_azienda_competenza",
	"cod_azienda",
	"desc_azienda",
];

const RSA = "ASS. RES. A FAVORE DI ANZIANI NON AUTOSUFFICIENTI (RSA, RAF...)";
const RA = "R.A. RESIDENZA ASSISTENZIALE";

/** A production unit: structure code, its name, the activity, the site. */
type Unit = [code: string, structure: string, activity: string, site: string, street: string];

/**
 * Twelve residences: a nursing home with two units at one site, rest homes, and units the
 * import leaves out (a disability home's RAF, a vaccination point, a minors' community).
 */
export const PIEMONTE_UNITS: Unit[] = [
	["679001", "ANZ - RESIDENZA ESEMPIO - TORINO", RSA, "1", "VIA DELLA RESIDENZA|1"],
	["679001", "ANZ - RESIDENZA ESEMPIO - TORINO", RA, "1", "VIA DELLA RESIDENZA|1"],
	["579002", "(ANZ) CASA DI RIPOSO PROVA", RA, "2", "VIA DEL RIPOSO|2"],
	["679003", "RSA DOTT. FITTIZIO BENEFATTORE", RSA, "3", "VIA DEL BENEFATTORE|3"],
	// Nine nursing homes of two units each, a residence for the self-sufficient beside the RSA.
	...Array.from({ length: 9 }, (_, n): Unit[] =>
		[RSA, RA].map(
			(activity): Unit => [
				`6790${10 + n}`,
				`RSA CAMPIONE ${n + 1}`,
				activity,
				String(10 + n),
				`VIA CAMPIONE|${10 + n}`,
			],
		),
	).flat(),
	[
		"679030",
		"RAF DISABILI FITTIZIA",
		"ASS. RES. DISABILI FISICI/PSICHICI RAF TIPO A",
		"30",
		"VIA RISERVATA|30",
	],
	[
		"679031",
		"PUNTO VACCINALE PROVA",
		"SOMMINISTRAZIONE VACCINI PER EMERGENZE PANDEMICHE",
		"31",
		"VIA DEI VACCINI|31",
	],
	[
		"679032",
		"COMUNITA' MINORI ESEMPIO",
		"COMUNITÀ EDUCATIVA RESIDENZIALE",
		"32",
		"VIA RISERVATA|32",
	],
];

export function piemonteResidenzeCsv(): Buffer {
	const lines = [PIEMONTE_PRIVATE_HEADER.map(q).join(";")];
	PIEMONTE_UNITS.forEach(([code, structure, activity, site, address], index) => {
		const [street, number] = address.split("|");
		lines.push(
			[
				String(index + 1),
				String(7000 + index),
				"01",
				`${activity.slice(0, 20)} ${structure}`,
				"2015-01-01T00:00:00.000Z",
				"20910",
				activity,
				"C",
				String(6000 + index),
				"01",
				structure,
				"09",
				"AREA FUNZIONI TERRITORIALI",
				"01",
				"0",
				"PRIVATO",
				String(5000 + Number(site)),
				code,
				"PRIVATA",
				"RESIDENZIALE",
				structure,
				"PRIVATO - STRUTTURE NON OSPEDALIERE",
				site,
				structure,
				Number(site) % 2 === 0 ? "001156" : "001272",
				Number(site) % 2 === 0 ? "MONCALIERI" : "TORINO",
				street ?? "",
				number ?? "",
				"10",
				"301",
				"A.S.L. CITTA' DI ESEMPIO",
			]
				.map(q)
				.join(";"),
		);
	});
	return Buffer.from(`${lines.join("\n")}\n`, "utf8");
}

// ---------------------------------------------------------------------------
// Bolzano: the p_bz-Health layers (WFS GetFeature, GeoJSON, EPSG:25832)
// ---------------------------------------------------------------------------

/** Bolzano's interior point in UTM 32N (`generate-it.ts`), moved a little per feature. */
const BOLZANO = { x: 680259, y: 5150701 };

const feature = (
	layer: string,
	id: number,
	properties: Record<string, unknown>,
	offset: number,
) => ({
	type: "Feature",
	id: `${layer}.${id}`,
	geometry: { type: "Point", coordinates: [BOLZANO.x + offset, BOLZANO.y - offset] },
	geometry_name: "SHAPE",
	properties: { ID: id, ...properties },
});

const place = (name: string, street: string, number: string) => ({
	CODE: "CARI",
	TYPE_CODE: null,
	TYPE_DE: null,
	TYPE_IT: null,
	NAME_DE: `${name} (de)`,
	NAME_IT: name,
	STREET_DE: street,
	STREET_IT: street,
	ADDRESS_NR: number,
	ZIP_CODE: 39100,
	FRACT_DE: null,
	FRACT_IT: null,
	MUNICIP_DE: "Gemeinde Bozen",
	MUNICIP_IT: "Comune di Bolzano",
	ISTAT: 21008,
	NCIV: 0,
});

export function bolzanoJson(): Buffer {
	const features = [
		...["Esempio", "Prova", "Campione", "Modello"].map((word, n) =>
			feature(
				"RestHomes",
				99_100 + n,
				place(`Residenza per anziani ${word}`, "VIA DEGLI ANZIANI", String(n + 1)),
				n * 40,
			),
		),
		feature(
			"AmbulatoryHealthCareCenter",
			99_200,
			{
				...place("Distretto sanitario Esempio", "Via del Distretto", "1"),
				TYPE_IT: "distretto sanitario",
			},
			200,
		),
		feature(
			"AmbulatoryHealthCareCenter",
			99_201,
			{
				...place("Distretto sanitario Prova", "Via del Distretto", "2"),
				TYPE_IT: "distretto sanitario",
			},
			240,
		),
		...["Esempio", "Prova"].map((word, n) => ({
			type: "Feature",
			id: `FamilyCounselingCenters.${90 + n}`,
			geometry: { type: "Point", coordinates: [BOLZANO.x + 300 + n, BOLZANO.y + 300] },
			geometry_name: "SHAPE",
			properties: {
				ID: 90 + n,
				YEAR: 2024,
				COD_REGI: "041",
				COD_COMP: "201",
				COD_DIST: "201101",
				COD_STRU: `9T990${n}`,
				STRU_DENOM: `Consultorio familiare ${word} Bolzano`,
				STRU_DESCR: `Familienberatungsstelle ${word} Bozen`,
				VAT_CODE: null,
				ADDR_IT: `VIA DEL CONSULTORIO ${n + 1}`,
				ADDR_DE: `BERATUNGSSTRASSE ${n + 1}`,
				COD_MUNIC: "021008",
				POSTAL_CODE: "39100",
				COORD_LAT: String(46.4983 + n / 1000),
				COORD_LONG: String(11.3548 + n / 1000),
				TEL_PREFIX: "0471",
				TEL_NUM: n === 0 ? "900090" : null,
				TYPE: n === 0 ? "Hub" : "Spoke",
				IS_PUBLIC: 0,
			},
		})),
		// The ministry's pharmacy 9000012 ("Stadtapotheke Beispiel", Musterplatz 12): its point.
		feature("Pharmacies", 99_300, { ...place("Beispiel", "Musterplatz", "12"), CODE: "FARM" }, 500),
		// A pharmacy the ministry does not list at this address: nothing.
		feature("Pharmacies", 99_301, { ...place("Altrove", "Via Altrove", "99"), CODE: "FARM" }, 520),
	];
	const collection = {
		type: "FeatureCollection",
		features,
		totalFeatures: features.length,
		crs: { type: "name", properties: { name: "urn:ogc:def:crs:EPSG::25832" } },
	};
	return Buffer.from(`${JSON.stringify(collection, null, "\t")}\n`, "utf8");
}

// ---------------------------------------------------------------------------
// Trento: public and accredited structures
// ---------------------------------------------------------------------------

const TRENTO_HEADER = [
	"COD_STRUTTURA_OD",
	"COD_STRUTTURA",
	"COD_REGIONE",
	"COD_ASL",
	"STRUTTURA",
	"PARTITA_IVA",
	"SITO_WEB",
	"E_MAIL",
	"COD_COMUNE",
	"COMUNE",
	"INDIRIZZO",
	"CAP",
	"TELEFONO",
	"FAX",
	"COD_TIPO_ASSISTENZA",
	"ASSISTENZA",
	"COD_TIPO_RAPPORTO",
	"TIPO_RAPPORTO",
	"TIPO_STRUTTURA",
	"LATITUDINE_P",
	"LONGITUDINE_P",
	"LATITUDINE_V",
	"LONGITUDINE_V",
];

/** A line: code, name, kind of care, structure type, street, phone. */
type TrentoLine = [
	code: string,
	name: string,
	care: string,
	type: string,
	street: string,
	phone: string,
];

const RES = "STRUTTURA RESIDENZIALE";
const AMB = "AMBULATORIO E LABORATORIO";
const ALTRO = "ALTRO TIPO DI STRUTTURA TERRITORIALE";

export const TRENTO_LINES: TrentoLine[] = [
	[
		"980001",
		"AZIENDA PUBBLICA SERVIZI ALLA PERSONA - RSA ESEMPIO",
		"S09",
		RES,
		"VIA ESEMPIO  1",
		"0461900001",
	],
	["980002", "RSA PROVA", "S09", RES, "VIA PROVA  2", "0461900002"],
	["980003", "RSA CAMPIONE", "S09", RES, "VIA CAMPIONE  3", "0461900003"],
	["980004", "CONSULTORIO ESEMPIO", "S04", ALTRO, "VIA DEL CONSULTORIO  4", "0461900004"],
	["980005", "CENTRO SALUTE MENTALE PROVA", "S05", ALTRO, "VIA DELLA SALUTE  5", "0461900005"],
	["980006", "POLIAMBULATORIO FITTIZIO", "S01", AMB, "VIA FITTIZIA  6", "0461900006"],
	["980006", "POLIAMBULATORIO FITTIZIO", "S02", AMB, "VIA FITTIZIA  6", "0461900006"],
	["980007", "LABORATORIO ESEMPIO", "S03", AMB, "VIA DEL LABORATORIO  7", "0461900007"],
	// Out of scope: a psychiatric residence, a spa.
	["980008", "RESIDENZA PSICHIATRICA RISERVATA", "S05", RES, "VIA RISERVATA  8", "0461900008"],
	["980009", "TERME FITTIZIE S.R.L.", "S08", ALTRO, "VIA DELLE TERME  9", "0461900009"],
	// The ministry's hospital 990021: its phone and point.
	[
		"980010",
		"PRESIDIO OSPEDALIERO DI TRENTO ESEMPIO",
		"S01",
		AMB,
		"LARGO DELL'ESEMPIO  21",
		"0461900021",
	],
];

export function trentoCsv(): Buffer {
	const lines = [TRENTO_HEADER.map(q).join(",")];
	TRENTO_LINES.forEach(([code, name, care, type, street, phone], index) => {
		const lat = (46.0679 + index / 1000).toFixed(6);
		const lng = (11.1211 + index / 1000).toFixed(6);
		lines.push(
			[
				`STR042101${code}${care}`,
				code,
				"042",
				"101",
				name,
				"99900000000",
				"www.esempio.example",
				// A staff member's address: never read.
				"fittizio.mario@esempio.example",
				"022205",
				"TRENTO",
				street,
				"38122",
				phone,
				"0461999999",
				care,
				"ASSISTENZA",
				"1",
				"STRUTTURA DIRETTAMENTE GESTITA",
				type,
				lat,
				lng,
				lat.replace(".", ","),
				lng.replace(".", ","),
			]
				.map(q)
				.join(","),
		);
	});
	return Buffer.from(`${lines.join("\n")}\n`, "utf8");
}

// ---------------------------------------------------------------------------
// Lombardy: Elenco Strutture di Ricovero (RIC)
// ---------------------------------------------------------------------------

const LOMBARDIA_HEADER =
	"COD_ASL,COD_ENTE,DENOM_ENTE,COD_EG,DENOM_EG,CF_EG,PIVA_EG,COD_STRUTTURA,COD_SUB,DENOM_STRUTTURA,DATA_APERTURA,DATA_CHIUSURA,INDIRIZZO,CAP,CODICE_COMUNE_STRUTTURA_RICOVERO,LOCALITA,TELEFONO,FAX,EMAIL_STRUTTURA_RICOVERO,SITO_WEB,PRONTO_SOCCORSO,PS_PEDIATRICO,PUNTO_PRIMO_INTERVENTO,CD_TIPO_EMERGENZA,DS_TIPO_EMERGENZA";

/** A site: code, sub-code, name, street, phone, closed. */
type RicSite = [
	code: string,
	sub: string,
	name: string,
	street: string,
	phone: string,
	closed?: string,
];

/**
 * The ministry's hospitals 990008 (one site: its phone) and 990009 (two sites, one at its own
 * address: that one's phone), 990007 (two sites, neither at its address: none), 990012 (closed),
 * and sites of hospitals the ministry's fixtures do not list.
 */
export const LOMBARDIA_SITES: RicSite[] = [
	["990008", "00", "OSPEDALE FITTIZIO MILANO", "VIA FITTIZIA,8", "021234008"],
	["990009", "01", "PRESIDIO OSPEDALIERO CAMPIONE", "VIA CAMPIONE,9", "021234009"],
	["990009", "02", "STABILIMENTO CAMPIONE NORD", "VIA ALTRA,99", "029999009"],
	["990007", "01", "IRCCS ISTITUTO PROVA - SEDE UNO", "VIA ALTROVE,1", "021234071"],
	["990007", "02", "IRCCS ISTITUTO PROVA - SEDE DUE", "VIA ALTROVE,2", "021234072"],
	["990012", "00", "FONDAZIONE FITTIZIA", "VIA FITTIZIA,12", "021234012", "31/12/2020"],
	...Array.from(
		{ length: 6 },
		(_, n): RicSite => [
			`99090${n}`,
			"00",
			`OSPEDALE ALTROVE ${n}`,
			`VIA ALTROVE,${10 + n}`,
			`0212349${n}0`,
		],
	),
];

export function lombardiaCsv(): Buffer {
	const lines = [LOMBARDIA_HEADER];
	for (const [code, sub, name, street, phone, closed] of LOMBARDIA_SITES) {
		lines.push(
			[
				"321",
				"901",
				"ASST DI ESEMPIO",
				`03${code}`,
				"ASST DI ESEMPIO",
				"99900000000",
				"99900000000",
				code,
				sub,
				name,
				"01/01/2016",
				closed ?? "",
				`"${street}"`,
				"20121",
				"015146",
				"MILANO",
				phone,
				"0299999999",
				"protocollo@esempio.example",
				"",
				"X",
				"",
				"",
				"",
				"",
			].join(","),
		);
	}
	return Buffer.from(`${lines.join("\n")}\n`, "utf8");
}

// ---------------------------------------------------------------------------
// Tuscany: Farmacie
// ---------------------------------------------------------------------------

/** A line: name, street, municipality, phone. */
type ToscanaPharmacy = [name: string, street: string, comune: string, phone: string];

/**
 * The ministry's pharmacies of Florence (`generate-it.ts`, 9000016 to 9000020) and pharmacies of
 * municipalities the fixtures do not have.
 */
export const TOSCANA_PHARMACIES: ToscanaPharmacy[] = [
	["FARMACIA ESEMPIO FIORENTINA SNC", "VIA DELL'ESEMPIO 16", "Firenze", "055/1234516"],
	["FARMACIA CAMPIONE", "VIA DELLA PROVA, 17", "Firenze", "055 1234517"],
	["FARMACIA GEMELLA", "PIAZZA DEI GEMELLI 18", "Firenze", "055 1234518"],
	["FARMACIA MOBILE", "VIA MOBILE 20", "Firenze", "333 1234567"],
	...Array.from(
		{ length: 20 },
		(_, n): ToscanaPharmacy => [
			`FARMACIA LONTANA ${n}`,
			`VIA LONTANA ${n}`,
			"Borgo Immaginario",
			n % 3 === 0 ? "NULL" : `0571/90${String(n).padStart(4, "0")}`,
		],
	),
];

export function toscanaCsv(): Buffer {
	const lines = ["ID_UNIVERSALE|DENOMINAZIONE|VIA|DESCR_COMUNE|DESCR_PROVINCIA|FAX|TELEFONO"];
	TOSCANA_PHARMACIES.forEach(([name, street, comune, phone], index) => {
		lines.push(
			[
				`SIS9999${String(index).padStart(17, "0")}`,
				name,
				street,
				comune,
				"FIRENZE",
				"NULL",
				phone,
			].join("|"),
		);
	});
	return Buffer.from(`${lines.join("\n")}\n`, "utf8");
}

// ---------------------------------------------------------------------------
// Calabria: Registro delle strutture sanitarie private accreditate
// ---------------------------------------------------------------------------

const CALABRIA_HEADER =
	"TIPOLOGIA_STRUTTURA;ASP;DENOMINAZIONE_STRUTTURA;INDIRIZZO_SEDE_OPERATIVA;CITTA';SOGGETTO_GESTORE;INDIRIZZO_SEDE_LEGALE;NUMERO_TELEFONO;PEC;PROVVEDIMENTO_DI_ACCREDITAMENTO";

/** A line: type, name, street, town, phone. */
type CalabriaFacility = [type: string, name: string, street: string, town: string, phone: string];

const SPECIALISTICA = "STRUTTURA DI SPECIALISTICA AMBULATORIALE      ";

export const CALABRIA_FACILITIES: CalabriaFacility[] = [
	[
		"RETE LAC",
		"Laboratorio Analisi Cliniche Dr. Fittizio Mario s.r.l.",
		"Via Esempio, 1",
		"Cosenza",
		"0984 900001",
	],
	["RETE LAC", "Laboratorio Analisi Prova s.r.l.", "Via Prova, 2", "Cosenza", "0984 900002"],
	[
		"RETE LAC",
		"Laboratorio Analisi Campione",
		"Via Campione, 3",
		"Donnici, Cosenza",
		"0984.900003",
	],
	[SPECIALISTICA, "Poliambulatorio Esempio s.r.l.", "Via Esempio, 4", "Cosenza", "0984 900004"],
	[
		SPECIALISTICA,
		"Centro Radiologico Prova S.a.s.",
		"Via Prova, 5",
		"Cosenza",
		"0984 900005 - 3330000005",
	],
	[SPECIALISTICA, "Studio Medico Modello", "Via Modello, 6", "Cosenza", "333 0000006"],
	[
		"RESIDENZA SANITARIA ASSISTENZIALE PER ANZIANI  (R2)",
		"Villa Esempio",
		"Contrada Esempio",
		"Cosenza",
		"0984 900007",
	],
	[
		"CASA PROTETTA PER ANZIANI (R3)",
		"Casa Protetta Prova",
		"Via Prova, 8",
		"Cosenza",
		"0984 900008",
	],
	// One facility under two types: one page, the nursing home's kind.
	["CASA PROTETTA PER ANZIANI (R3)", "Villa Esempio", "Contrada Esempio", "Cosenza", "0984 900007"],
	["HOSPICE  (R1)", "Hospice Campione", "Via Campione, 9", "Cosenza", "0984 900009"],
	[
		"CENTRO DI RIABILITAZIONE ESTENSIVA EXTRAOSPEDALIERA",
		"Centro di Riabilitazione Modello",
		"Via Modello, 10\nVia Modello, 12",
		"Cosenza",
		"0984 900010",
	],
	// The ministry's clinic 990020: its phone.
	[
		"Casa di Cura",
		"Casa di Cura Villa Esempio s.r.l.",
		"Via dell'Esempio, 20",
		"Cosenza",
		"0984 900020",
	],
	// Out of scope: a psychiatric residence, a community for addiction.
	[
		"STRUTTURA RESIDENZIALE RIABILITATIVA PSICHIATRICA (SRP2)",
		"Residenza Riservata",
		"Via Riservata, 1",
		"Cosenza",
		"0984 900011",
	],
	[
		"SERVIZI PRIVATI DI ASSISTENZA ALLE PERSONE DIPENDENTI DA SOSTANZE D'ABUSO",
		"Comunità Riservata",
		"Via Riservata, 2",
		"Cosenza",
		"0984 900012",
	],
];

export function calabriaCsv(): Buffer {
	const lines = [CALABRIA_HEADER];
	for (const [type, name, street, town, phone] of CALABRIA_FACILITIES) {
		lines.push(
			[
				type,
				"CS",
				name,
				street.includes("\n") ? `"${street}"` : street,
				town,
				// The operator, its seat and its certified e-mail: never read.
				"Fittizio Mario",
				"Via Legale, 1 Cosenza",
				phone,
				"fittizio.mario@pec.example",
				"DCA n. 1 del 01/01/2020",
			].join(";"),
		);
	}
	return Buffer.from(`${lines.join("\r\n")}\r\n`, "latin1");
}

/** Writes the seven regional lists, under the file names `etl:it --source-dir` reads. */
export function writeItRegionalFixtures(dir: string) {
	writeFileSync(join(dir, "piemonte-strutture.csv"), piemonteStruttureCsv());
	writeFileSync(join(dir, "piemonte-residenze.csv"), piemonteResidenzeCsv());
	writeFileSync(join(dir, "bolzano.json"), bolzanoJson());
	writeFileSync(join(dir, "trento.csv"), trentoCsv());
	writeFileSync(join(dir, "lombardia-ricoveri.csv"), lombardiaCsv());
	writeFileSync(join(dir, "toscana-farmacie.csv"), toscanaCsv());
	writeFileSync(join(dir, "calabria.csv"), calabriaCsv());
}
