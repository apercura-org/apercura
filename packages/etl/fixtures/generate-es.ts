/**
 * Generates the SYNTHETIC fixtures in `fixtures/es/`: the three monthly extracts of REGCESS in
 * their exact format (`centros_C1.xlsx`, `centros_C2.xlsx`, `centros_E.xlsx`: one worksheet,
 * shared strings, the register's column headers) and the two collections of the IGN's API that
 * `etl:places --country es` reads (`ign-unidades-administrativas.json`, `ign-nucleos.json`),
 * filled with fictitious centres.
 *
 * It also writes the rotas of pharmacies on duty `etl:duty` reads, in their exact formats: the
 * city of Madrid's (`madrid-guardias-2026.csv`), Navarra's (`navarra-guardias.csv`), the
 * province of Castellón's (`castellon-guardias.json`) and two days of Zaragoza's API
 * (`zaragoza-guardias-<day>.json`), with a made-up pharmacist in the columns never read.
 *
 * Every centre is made up: names are made-up words (Ejemplo, Muestra, Ficticio, Prueba,
 * Modelo…), the professionals some practices and pharmacies are named after are invented (`DRA.
 * ANA EJEMPLAR FICTICIA`), streets do not exist, centre codes use the sequence 900001 and above
 * (the real register's stop near 34000), and phone numbers are in a range no centre of the real
 * extracts uses. Each row also carries a made-up regional code, e-mail, fax, web address and
 * authorisation dates, so the tests can check they are never stored. Never commit real rows.
 * Deterministic: the same files on every run. Run with `bun run --cwd packages/etl fixtures:es`.
 *
 * The communities, provinces and municipalities are real public IGN names and INE codes, and the
 * points the real capital population centres of the municipalities: a small subset of the API.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeDbf, writeShpPoints } from "../src/lib/shapefile";
import { writeXlsx } from "../src/lib/xlsx";
import { writeStoredZip } from "../src/lib/zip";
import {
	type CartoCandidate,
	type CartoFixture,
	esHouseNumber,
	esQueries,
} from "../src/sources/es/cartociudad";
import { ES_POINT_LISTS } from "../src/sources/es/points";
import { ES_SOURCES } from "../src/sources/es/types";

export const ES_FIXTURES = join(import.meta.dirname, "es");

/** Communities: INE code, IGN name, REGCESS name. */
export const ES_COMMUNITIES_IGN: [string, string, string][] = [
	["01", "Andalucía", "Andalucía"],
	["05", "Canarias", "Canarias"],
	["09", "Cataluña/Catalunya", "Cataluña"],
	["10", "Comunitat Valenciana", "Comunitat Valenciana"],
	["13", "Comunidad de Madrid", "Madrid, Comunidad de"],
];

/** Provinces: INE code, community, IGN name, REGCESS name. */
export const ES_PROVINCES_IGN: [string, string, string, string][] = [
	["03", "10", "Alacant/Alicante", "Alicante/Alacant"],
	["08", "09", "Barcelona", "Barcelona"],
	["28", "13", "Madrid", "Madrid"],
	["35", "05", "Las Palmas", "Palmas, Las"],
	["41", "01", "Sevilla", "Sevilla"],
	["46", "10", "València/Valencia", "Valencia/València"],
];

/**
 * Municipalities: INE code, IGN name, REGCESS name, and the capital population centre's point
 * (longitude, latitude), population and capital flags; null for a municipality the IGN gives no
 * population centre (el Brull): its centres are placed there, without a point.
 */
export const ES_MUNICIPALITIES_IGN: [
	string,
	string,
	string,
	[number, number, number, string] | null,
][] = [
	["28079", "Madrid", "Madrid", [-3.691978, 40.419026, 3422416, "111100"]],
	["28006", "Alcobendas", "Alcobendas", [-3.641871, 40.547459, 121330, "000100"]],
	// Its population centre is not flagged as the capital: the most populous one locates it.
	["28065", "Getafe", "Getafe", [-3.732332, 40.305551, 161160, "000000"]],
	["08019", "Barcelona", "Barcelona", [2.15465, 41.394708, 1686208, "011100"]],
	[
		"08101",
		"L'Hospitalet de Llobregat",
		"Hospitalet de Llobregat, L'",
		[2.111387, 41.36383, 282299, "000100"],
	],
	["08026", "el Brull", "Brull, El", null],
	["46250", "València", "Valencia", [-0.377393, 39.469901, 784303, "011100"]],
	["03014", "Alacant/Alicante", "Alicante/Alacant", [-0.491955, 38.354831, 345455, "001100"]],
	["03090", "Mutxamel", "Mutxamel", [-0.446237, 38.415027, 15107, "000100"]],
	["41091", "Sevilla", "Sevilla", [-5.994477, 37.388637, 685914, "011100"]],
	[
		"35016",
		"Las Palmas de Gran Canaria",
		"Palmas de Gran Canaria, Las",
		[-15.42847, 28.124924, 302202, "011100"],
	],
];

/** A municipality the register names but the IGN's units of the fixture do not know (Elx). */
export const ES_UNKNOWN_MUNICIPALITY = { code: "03065", name: "Elche/Elx", province: "03" };

/** The extract a centre is in. */
type Listing = "C1" | "C2" | "E";

export type EsCase = {
	/** REGCESS centre code (CCN), ten digits. */
	id: string;
	listing: Listing;
	/** `Tipo centro`, as the register writes it. */
	type: string;
	/** Name in capitals, as the register writes it. */
	name: string;
	municipality: string;
	wayType: string;
	street: string;
	number: string;
	postcode: string;
	phone: string;
	/** `Grupo de dependencia funcional`: `Publicos` or `Privados`. */
	dependency: string;
	/** `Oferta Asistencial`, as the register writes it (`U.7 Cardiología,`). */
	units: string;
};

export type EsFixtureSet = {
	cases: EsCase[];
	/** Rows of each extract of a type the import leaves out. */
	outOfScope: Record<Listing, number>;
	/** Appended to the street of every filler centre: changes more than 10% of the pages. */
	fillerStreetSuffix?: string;
};

const TYPES = {
	C11: "C11 - Hospitales Generales",
	C12: "C12 - Hospitales especializados",
	C13: "C13 - Hospitales de media y larga estancia",
	C14: "C14 - Hospitales de salud mental y tratamiento de toxicomanías",
	C21: "C21 - Consultas Médicas",
	C22: "C22 - Consultas de Otros Profesionales Sanitarios",
	C231: "C231 - Centros de salud",
	C232: "C232 - Consultorios de atencion primaria",
	C24: "C24 - Centros Polivalentes",
	C251: "C251 - Clínicas Dentales",
	E1: "E1 - Oficinas de farmacia",
} as const;

const OUT_OF_SCOPE: Record<Listing, string[]> = {
	C1: ["C190 - Otros Centros con Internamiento"],
	C2: [
		"C257 - Centros moviles de asistencia sanitaria",
		"C256 - Centros de Diagnostico",
		"C255 - Centros de Diálisis",
		"C2511 - Centros de Salud Mental",
		"C2590 - Otros Centros Especializados",
		"C290 - Otros proveedores de asistencia sin internamiento",
	],
	E: [
		"E3 - Opticas",
		"E5 - Establecimientos de  audioprotesis",
		"E4 - Ortopedias",
		"E2 - Botiquines",
	],
};

const UNITS = {
	gp: "U.1 Medicina general/de familia",
	nursing: "U.2 Enfermería",
	midwife: "U.3 Enfermería obstétrico-ginecológica (matrona)",
	podiatry: "U.4 Podología",
	vaccination: "U.5 Vacunación",
	cardiology: "U.7 Cardiología",
	dermatology: "U.8 Dermatología",
	internal: "U.13 Medicina interna",
	paediatrics: "U.20 Pediatría",
	gynaecology: "U.26 Ginecología",
	dental: "U.44 Odontología/Estomatología",
	aesthetic: "U.48 Medicina estética",
	ophthalmology: "U.50 Oftalmología",
	trauma: "U.55 Cirugía ortopédica y Traumatología",
	physio: "U.59 Fisioterapia",
	speech: "U.61 Logopedia",
	home: "U.66 Atención sanitaria domiciliaria",
	emergency: "U.68 Urgencias",
	psychiatry: "U.69 Psiquiatría",
	psychology: "U.70 Psicología clínica",
	samples: "U.72 Obtención de muestras",
	medicines: "U.84 Depósito de medicamentos",
	transport: "U.100 Transporte sanitario (carretera, aéreo, marítimo)",
	other: "U.900 Otras unidades asistenciales",
} as const;

const units = (...list: string[]) => list.map((unit) => `${unit},`).join("");

/** Made-up words of the names: never a real centre's. */
const WORDS = [
	"EJEMPLO",
	"MUESTRA",
	"FICTICIO",
	"PRUEBA",
	"MODELO",
	"SIMULADO",
	"INVENTADO",
	"IMAGINARIO",
	"SUPUESTO",
	"FINGIDO",
	"PATRON",
	"BOCETO",
];

/** Community code of a province, for the centre codes. */
const COMMUNITY_OF: Record<string, string> = Object.fromEntries(
	ES_PROVINCES_IGN.map(([province, community]) => [province, community]),
);

/** A synthetic centre code: community, province, then 9 and five digits. */
export const esCode = (province: string, seq: number) =>
	`${COMMUNITY_OF[province] ?? "13"}${province}9${String(seq).padStart(5, "0")}`;

/** The anchors the end-to-end tests read (`apps/web/e2e/es.spec.ts`). */
export const ES_ANCHORS = {
	dental: "1328900001",
	healthCentre: "1328900002",
	pharmacy: "1328900003",
	hospital: "1328900004",
	cardiology: "1328900005",
	psychology: "1328900006",
	localClinic: "1328900007",
	/** A practice named after a (made-up) doctor. */
	namedDoctor: "1328900008",
	/** A practice in a municipality the places do not know: placed in its province. */
	unknownMunicipality: "1003900009",
	/** A centre in el Brull, which has no population centre: placed, without a point. */
	noPoint: "0908900010",
	/** Another professional's practice whose only unit is "other units", not a psychologist. */
	otherProfessional: "1328900011",
	/** A doctor's practice with no unit that decides a listing. */
	plainPractice: "1328900012",
	/** A Madrid pharmacy the register names by its regional number only (`1000`). */
	numberedPharmacy: "1328900013",
	/** A Barcelona pharmacy without a number in the register, whose phone Catalonia's list gives. */
	catalanPhone: "0908900014",
} as const;

/** The fictitious centres of the fixture, deterministic. */
export function esCases(): EsCase[] {
	const cases: EsCase[] = [];
	let seq = 100;
	const add = (item: Omit<EsCase, "id"> & { id?: string }) => {
		const province = item.municipality.slice(0, 2);
		cases.push({ ...item, id: item.id ?? esCode(province, seq++) });
	};
	const base = (municipality: string, index: number) => ({
		municipality,
		wayType: (["CALLE", "AVDA", "PLAZA", "PASEO"] as const)[index % 4] ?? "CALLE",
		street: `${WORDS[index % WORDS.length]} ${WORDS[(index + 5) % WORDS.length]}`,
		number: index % 7 === 0 ? "S/N" : String((index % 90) + 1),
		postcode: postcodeOf(municipality),
		phone: `9${municipality.slice(0, 2)}99${String(index).padStart(4, "0")}`.slice(0, 9),
		dependency: "Privados",
	});

	// The anchors, in Madrid.
	const madrid = "28079";
	add({
		...base(madrid, 1),
		id: ES_ANCHORS.dental,
		listing: "C2",
		type: TYPES.C251,
		name: "CLINICA DENTAL EJEMPLO CENTRO",
		wayType: "CALLE",
		street: "ALCALA",
		number: "10",
		postcode: "28014",
		phone: "910000001",
		units: units(UNITS.dental),
	});
	add({
		...base(madrid, 2),
		id: ES_ANCHORS.healthCentre,
		listing: "C2",
		type: TYPES.C231,
		name: "CENTRO DE SALUD EJEMPLO SOL",
		phone: "+34 910 000 002",
		dependency: "Publicos",
		units: units(UNITS.gp, UNITS.nursing, UNITS.paediatrics, UNITS.vaccination, UNITS.emergency),
	});
	add({
		...base(madrid, 3),
		id: ES_ANCHORS.pharmacy,
		listing: "E",
		type: TYPES.E1,
		name: "FARMACIA EJEMPLO MAYOR",
		phone: "910000003",
		units: "",
	});
	add({
		...base(madrid, 4),
		id: ES_ANCHORS.hospital,
		listing: "C1",
		type: TYPES.C11,
		name: "HOSPITAL GENERAL EJEMPLO",
		wayType: "AVDA",
		street: "DE LA PRUEBA",
		// No number, and a second field left at zero (`S/N 0`, #356): `s/n`.
		number: "S/N 0",
		phone: "910000004, 910000040",
		dependency: "Publicos",
		units: units(
			UNITS.gp,
			UNITS.nursing,
			UNITS.cardiology,
			UNITS.internal,
			UNITS.paediatrics,
			UNITS.emergency,
			UNITS.psychiatry,
			UNITS.trauma,
		),
	});
	add({
		...base(madrid, 5),
		id: ES_ANCHORS.cardiology,
		listing: "C2",
		type: TYPES.C21,
		name: "CONSULTA DE CARDIOLOGIA EJEMPLO",
		phone: "910000005",
		units: units(UNITS.internal, UNITS.cardiology, UNITS.medicines),
	});
	add({
		...base(madrid, 6),
		id: ES_ANCHORS.psychology,
		listing: "C2",
		type: TYPES.C22,
		name: "CONSULTA DE PSICOLOGIA SANITARIA EJEMPLO",
		phone: "910000006",
		units: units(UNITS.other),
	});
	add({
		...base(madrid, 7),
		id: ES_ANCHORS.localClinic,
		listing: "C2",
		type: TYPES.C232,
		name: "CONSULTORIO LOCAL EJEMPLO NORTE",
		phone: "910000007",
		dependency: "Publicos",
		units: units(UNITS.gp, UNITS.nursing, UNITS.home),
	});
	add({
		...base(madrid, 8),
		id: ES_ANCHORS.namedDoctor,
		listing: "C2",
		type: TYPES.C21,
		name: "DRA. ANA EJEMPLAR FICTICIA",
		number: "NÃ?Âº 5",
		phone: "000000000",
		units: units(UNITS.dermatology, UNITS.aesthetic),
	});
	add({
		...base("03065", 9),
		id: ES_ANCHORS.unknownMunicipality,
		listing: "C2",
		type: TYPES.C251,
		name: "CLINICA DENTAL MUESTRA ELX",
		postcode: "03201",
		units: units(UNITS.dental),
	});
	add({
		...base("08026", 10),
		id: ES_ANCHORS.noPoint,
		listing: "C2",
		type: TYPES.C232,
		name: "CONSULTORI LOCAL DEL BRULL",
		postcode: "08559",
		dependency: "Publicos",
		units: units(UNITS.gp, UNITS.nursing),
	});
	add({
		...base(madrid, 11),
		id: ES_ANCHORS.otherProfessional,
		listing: "C2",
		type: TYPES.C22,
		name: "SERVICIOS SANITARIOS SUPUESTO SLU",
		units: units(UNITS.other),
	});
	add({
		...base(madrid, 12),
		id: ES_ANCHORS.plainPractice,
		listing: "C2",
		type: TYPES.C21,
		name: "CONSULTA MEDICA BOCETO",
		units: units(UNITS.medicines, UNITS.samples),
	});
	add({
		...base(madrid, 13),
		id: ES_ANCHORS.numberedPharmacy,
		listing: "E",
		type: TYPES.E1,
		name: "1000",
		wayType: "AVDA",
		street: "DE LA PRUEBA",
		number: "15",
		phone: "910000013",
		units: "",
	});
	add({
		...base("08019", 14),
		id: ES_ANCHORS.catalanPhone,
		listing: "E",
		type: TYPES.E1,
		name: "FARMACIA EXEMPLE GRACIA",
		// No number in the register: Catalonia's list gives it one (#374).
		phone: "000000000",
		units: "",
	});

	// The filler: enough centres of each kind for listings with three or more pages.
	type Kind = { listing: Listing; type: string; prefix: string; units: string; public?: boolean };
	const kinds: Record<string, Kind> = {
		dental: {
			listing: "C2",
			type: TYPES.C251,
			prefix: "CLINICA DENTAL",
			units: units(UNITS.dental),
		},
		pharmacy: { listing: "E", type: TYPES.E1, prefix: "FARMACIA", units: "" },
		health: {
			listing: "C2",
			type: TYPES.C231,
			prefix: "CENTRO DE SALUD",
			units: units(UNITS.gp, UNITS.nursing, UNITS.paediatrics),
			public: true,
		},
		local: {
			listing: "C2",
			type: TYPES.C232,
			prefix: "CONSULTORIO LOCAL",
			units: units(UNITS.gp, UNITS.nursing),
			public: true,
		},
		cardiology: {
			listing: "C2",
			type: TYPES.C21,
			prefix: "CONSULTA DE CARDIOLOGIA",
			units: units(UNITS.cardiology),
		},
		gp: { listing: "C2", type: TYPES.C21, prefix: "CONSULTA MEDICA", units: units(UNITS.gp) },
		paediatrics: {
			listing: "C2",
			type: TYPES.C21,
			prefix: "CONSULTA DE PEDIATRIA",
			units: units(UNITS.paediatrics),
		},
		gynaecology: {
			listing: "C2",
			type: TYPES.C21,
			prefix: "CONSULTA GINECOLOGICA",
			units: units(UNITS.gynaecology),
		},
		ophthalmology: {
			listing: "C2",
			type: TYPES.C21,
			prefix: "CLINICA OFTALMOLOGICA",
			units: units(UNITS.ophthalmology),
		},
		psychology: {
			listing: "C2",
			type: TYPES.C22,
			prefix: "CENTRO DE PSICOLOGIA",
			units: units(UNITS.other),
		},
		physio: {
			listing: "C2",
			type: TYPES.C22,
			prefix: "FISIOTERAPIA",
			units: units(UNITS.physio),
		},
		podiatry: {
			listing: "C2",
			type: TYPES.C22,
			prefix: "CLINICA DEL PIE",
			units: units(UNITS.podiatry, UNITS.physio),
		},
		speech: { listing: "C2", type: TYPES.C22, prefix: "LOGOPEDIA", units: units(UNITS.speech) },
		polyclinic: {
			listing: "C2",
			type: TYPES.C24,
			prefix: "POLICLINICA",
			units: units(UNITS.gp, UNITS.physio, UNITS.podiatry, UNITS.dermatology),
		},
		hospital: {
			listing: "C1",
			type: TYPES.C11,
			prefix: "HOSPITAL",
			units: units(UNITS.gp, UNITS.nursing, UNITS.emergency, UNITS.trauma),
			public: true,
		},
		longStay: {
			listing: "C1",
			type: TYPES.C13,
			prefix: "HOSPITAL DE MEDIA ESTANCIA",
			units: units(UNITS.nursing, UNITS.physio),
		},
		mentalHealth: {
			listing: "C1",
			type: TYPES.C14,
			prefix: "CLINICA PSIQUIATRICA",
			units: units(UNITS.psychiatry, UNITS.psychology),
		},
	};
	/** Centres per municipality and kind. */
	const plan: Record<string, Partial<Record<keyof typeof kinds, number>>> = {
		"28079": {
			dental: 5,
			pharmacy: 5,
			health: 4,
			local: 1,
			cardiology: 4,
			gp: 4,
			paediatrics: 4,
			gynaecology: 4,
			ophthalmology: 3,
			psychology: 5,
			physio: 5,
			podiatry: 4,
			speech: 3,
			polyclinic: 4,
			hospital: 5,
			longStay: 2,
			mentalHealth: 2,
		},
		"28006": { dental: 4, pharmacy: 4, health: 3, physio: 3, hospital: 3 },
		"28065": { dental: 4, pharmacy: 4, health: 3, local: 3, psychology: 3, hospital: 3 },
		"08019": {
			dental: 5,
			pharmacy: 5,
			health: 4,
			cardiology: 3,
			psychology: 4,
			physio: 4,
			polyclinic: 3,
			hospital: 4,
			mentalHealth: 2,
		},
		"08101": { dental: 3, pharmacy: 4, health: 3, hospital: 3 },
		"08026": { pharmacy: 1 },
		"46250": {
			dental: 4,
			pharmacy: 5,
			health: 4,
			physio: 3,
			gp: 3,
			hospital: 4,
			longStay: 1,
		},
		"03014": { dental: 3, pharmacy: 4, health: 3, podiatry: 3, hospital: 3 },
		"03090": { dental: 3, pharmacy: 3, local: 3 },
		"41091": { dental: 4, pharmacy: 4, health: 3, psychology: 3, hospital: 3 },
		"35016": { dental: 4, pharmacy: 4, health: 3, physio: 3, hospital: 3 },
	};
	let index = 100;
	for (const [municipality, counts] of Object.entries(plan)) {
		for (const [kindName, count] of Object.entries(counts)) {
			const kind = kinds[kindName];
			if (!kind || !count) continue;
			for (let n = 0; n < count; n++) {
				index++;
				const word = WORDS[index % WORDS.length] ?? "EJEMPLO";
				// Every third pharmacy is named after its (made-up) titular pharmacist, as in Spain.
				const name =
					kindName === "pharmacy" && index % 3 === 0
						? `${["MARIA", "JOSE", "CARMEN", "LUIS"][index % 4]} ${word} ${WORDS[(index + 3) % WORDS.length]}`
						: `${kind.prefix} ${word} ${index}`;
				add({
					...base(municipality, index),
					listing: kind.listing,
					type: kind.type,
					name,
					dependency: kind.public ? "Publicos" : "Privados",
					units: kind.units,
				});
			}
		}
	}
	// A chain's number on five dental clinics: a head office's, not stored.
	for (const item of cases
		.filter((c) => c.type === TYPES.C251 && c.municipality !== madrid)
		.slice(0, 5)) {
		item.phone = "902999000";
	}
	return cases;
}

/** A postcode of the municipality (made-up within the province's range). */
function postcodeOf(municipality: string): string {
	const known: Record<string, string> = {
		"28079": "28013",
		"28006": "28100",
		"28065": "28901",
		"08019": "08001",
		"08101": "08901",
		"08026": "08559",
		"46250": "46001",
		"03014": "03001",
		"03090": "03110",
		"41091": "41001",
		"35016": "35001",
		"03065": "03201",
	};
	return known[municipality] ?? `${municipality.slice(0, 2)}001`;
}

export const ES_CENTRES: EsFixtureSet = {
	cases: esCases(),
	outOfScope: { C1: 15, C2: 900, E: 300 },
};

const HEADERS_C = [
	"Tipo centro",
	"Código de Centro Normalizado\nREGCESS (CCN)",
	"Código Autonómico\ndel Centro",
	"Nombre Centro",
	"Código Comunidad Autónoma",
	"Comunidad Autónoma",
	"Código Provincia",
	"Provincia",
	"Código Municipio",
	"Municipio",
	"Código\nTipo Vía",
	"Nombre de la vía",
	"Número\nVía",
	"Código\nPostal",
	"Correo \nElectrónico",
	"Fax",
	"Teléfono",
	"Url",
	"Código Dependencia\nFuncional",
	"Dependencia \nFuncional",
	"Área o Sector",
	"Grupo de dependencia \nFuncional",
	"Fecha Autorización \nde Funcionamiento",
	"Fecha de última \nAutorización",
	"Tipo de última\nAutorización",
	"Modificación Estructural",
];

/** The column headers of each extract, in the register's order. */
export const ES_HEADERS: Record<Listing, string[]> = {
	C1: [...HEADERS_C, "Número \nCamas", "Oferta Asistencial"],
	C2: [...HEADERS_C, "Oferta Asistencial"],
	E: HEADERS_C.filter((header) => header !== "Área o Sector"),
};

const MUNICIPALITY_NAMES: Record<string, string> = {
	...Object.fromEntries(ES_MUNICIPALITIES_IGN.map(([code, , regcess]) => [code, regcess])),
	[ES_UNKNOWN_MUNICIPALITY.code]: ES_UNKNOWN_MUNICIPALITY.name,
};
const PROVINCE_NAMES: Record<string, string> = Object.fromEntries(
	ES_PROVINCES_IGN.map(([code, , , regcess]) => [code, regcess]),
);
const COMMUNITY_NAMES: Record<string, string> = Object.fromEntries(
	ES_COMMUNITIES_IGN.map(([code, , regcess]) => [code, regcess]),
);

/** A row of an extract, in its column order; what the import must never store is made up too. */
function sheetRow(listing: Listing, item: EsCase, streetSuffix = ""): string[] {
	const province = item.municipality.slice(0, 2);
	const community = COMMUNITY_OF[province] ?? "13";
	const values: Record<string, string> = {
		"Tipo centro": item.type,
		"Código de Centro Normalizado\nREGCESS (CCN)": item.id,
		"Código Autonómico\ndel Centro": `R-${item.id.slice(-5)}`,
		"Nombre Centro": item.name,
		"Código Comunidad Autónoma": community,
		"Comunidad Autónoma": COMMUNITY_NAMES[community] ?? "",
		"Código Provincia": province,
		Provincia: PROVINCE_NAMES[province] ?? "",
		// The INE code and a check digit (not computed: the import reads the first five digits).
		"Código Municipio": `${item.municipality}0`,
		Municipio: MUNICIPALITY_NAMES[item.municipality] ?? "",
		"Código\nTipo Vía": item.wayType,
		"Nombre de la vía": `${item.street}${streetSuffix}`,
		"Número\nVía": item.number,
		"Código\nPostal": item.postcode,
		"Correo \nElectrónico": `buzon${item.id.slice(-4)}@example.invalid`,
		Fax: "919990000",
		Teléfono: item.phone,
		Url: "https://example.invalid/centro",
		"Código Dependencia\nFuncional": item.dependency === "Publicos" ? "02" : "20",
		"Dependencia \nFuncional":
			item.dependency === "Publicos"
				? "Servicios o Institutos de Salud de las comunidades autónomas"
				: "Privados",
		"Área o Sector": item.dependency === "Publicos" ? "AREA FICTICIA" : "",
		"Grupo de dependencia \nFuncional": item.dependency,
		"Fecha Autorización \nde Funcionamiento": "01/02/2003",
		"Fecha de última \nAutorización": "04/05/2026",
		"Tipo de última\nAutorización": "Renovacion de funcionamiento",
		"Modificación Estructural": "NO",
		"Número \nCamas": listing === "C1" ? "120" : "",
		"Oferta Asistencial": item.units,
	};
	return ES_HEADERS[listing].map((header) => values[header] ?? "");
}

/** The worksheet rows of an extract of a fixture set. */
export function esSheetRows(listing: Listing, set: EsFixtureSet = ES_CENTRES): string[][] {
	const rows: string[][] = [ES_HEADERS[listing]];
	const anchors = new Set<string>(Object.values(ES_ANCHORS));
	for (const item of set.cases) {
		if (item.listing !== listing) continue;
		const filler = !anchors.has(item.id);
		rows.push(
			sheetRow(listing, item, filler && set.fillerStreetSuffix ? set.fillerStreetSuffix : ""),
		);
	}
	const types = OUT_OF_SCOPE[listing];
	for (let index = 0; index < set.outOfScope[listing]; index++) {
		const type = types[index % types.length] ?? "";
		const municipality =
			ES_MUNICIPALITIES_IGN[index % ES_MUNICIPALITIES_IGN.length]?.[0] ?? "28079";
		rows.push(
			sheetRow(listing, {
				id: esCode(
					municipality.slice(0, 2),
					{ C1: 50_000, C2: 60_000, E: 80_000 }[listing] + index,
				),
				listing,
				type,
				name: `${type.split(" - ")[1]?.toUpperCase() ?? "CENTRO"} RELLENO ${index + 1}`,
				municipality,
				wayType: "CALLE",
				street: "RELLENO",
				number: String(index + 1),
				postcode: postcodeOf(municipality),
				phone: "",
				dependency: "Privados",
				units: units(UNITS.transport),
			}),
		);
	}
	if (listing === "C2") {
		// A row the import cannot read (its centre code is not one): quarantined.
		rows.push(
			sheetRow(listing, {
				id: "X1",
				listing,
				type: TYPES.C251,
				name: "CLINICA ILEGIBLE",
				municipality: "28079",
				wayType: "CALLE",
				street: "ILEGIBLE",
				number: "1",
				postcode: "28001",
				phone: "",
				dependency: "Privados",
				units: units(UNITS.dental),
			}),
		);
	}
	return rows;
}

/** The IGN's administrative units of the fixture (communities, provinces, municipalities). */
export function ignUnits(): object {
	const level = (order: string) =>
		`https://inspire.ec.europa.eu/codelist/AdministrativeHierarchyLevel/${order}`;
	const feature = (code: string, name: string, order: string, levelName: string) => ({
		type: "Feature",
		properties: {
			nameunit: name,
			country: "ES",
			nationalcode: code,
			nationallevel: level(order),
			nationallevelname: levelName,
		},
		geometry: null,
	});
	const features = [
		feature("34000000000", "España", "1stOrder", "País"),
		...ES_COMMUNITIES_IGN.map(([code, name]) =>
			feature(`34${code}0000000`, name, "2ndOrder", "Comunidad autónoma"),
		),
		...ES_PROVINCES_IGN.map(([code, community, name]) =>
			feature(`34${community}${code}00000`, name, "3rdOrder", "Provincia"),
		),
		...ES_MUNICIPALITIES_IGN.map(([code, name]) => {
			const province = code.slice(0, 2);
			return feature(
				`34${COMMUNITY_OF[province]}${province}${code}`,
				name,
				"4thOrder",
				"Municipio",
			);
		}),
		// A shared territory and a territory outside any community: left out.
		feature("34205354001", "Parzonería ficticia", "4thOrder", "Territorio"),
	];
	return { type: "FeatureCollection", features, numberMatched: features.length };
}

/** The IGN's population centres of the fixture: each municipality's capital, and a smaller one. */
export function ignCentres(): object {
	const features: object[] = [];
	let id = 100_000_001;
	for (const [code, name, , point] of ES_MUNICIPALITIES_IGN) {
		if (!point) continue;
		const [longitude, latitude, population, capital] = point;
		features.push({
			type: "Feature",
			id,
			properties: {
				nombre: name,
				codine: `${code}000101`,
				capital,
				habitantes: population,
				longitud: longitude,
				latitud: latitude,
				tipo: "NUCL",
			},
			geometry: null,
		});
		id++;
		// A smaller population centre a few kilometres away: never the municipality's point.
		features.push({
			type: "Feature",
			id,
			properties: {
				nombre: `${name} (núcleo secundario)`,
				codine: `${code}000201`,
				capital: "000000",
				habitantes: Math.floor(population / 100),
				longitud: longitude + 0.03,
				latitud: latitude + 0.02,
				tipo: "NUCL",
			},
			geometry: null,
		});
		id++;
	}
	return { type: "FeatureCollection", features, numberMatched: features.length };
}

/** The regional code the extracts give a centre (`R-00001`), as `sheetRow` writes it. */
const regionalCodeOf = (item: EsCase) => `R-${item.id.slice(-5)}`;

/** Fixture centres of a municipality and listing, in order (the first is the one the lists place). */
const casesOf = (set: EsFixtureSet, municipality: string, type: string) =>
	set.cases.filter((item) => item.municipality === municipality && item.type === type);

/**
 * The anchors and centres the point lists and the geocoder answer for, so the tests know what to
 * expect: a regional point, a point set aside, CartoCiudad's entrance, or none.
 */
export const ES_POINT_CASES = {
	/** Madrid's list gives the dental clinic a point (two rows: one per care unit). */
	madridPoint: ES_ANCHORS.dental,
	/** Madrid's list puts the health centre in Getafe: set aside, the centre stays in Madrid. */
	madridOtherMunicipality: ES_ANCHORS.healthCentre,
	/** Madrid's pharmacy list gives the pharmacy a point (by its centre code). */
	madridPharmacy: ES_ANCHORS.pharmacy,
} as const;

/** The points the Madrid lists give, in ETRS89 / UTM 30N (Calle Alcalá, Puerta del Sol). */
export const ES_MADRID_POINTS = {
	dental: { x: 440310, y: 4474420 },
	pharmacy: { x: 440900, y: 4474900 },
} as const;

/** Comunidad de Madrid, "Centros, servicios y establecimientos sanitarios" (`;`, a BOM). */
export function madridCentresCsv(): string {
	const header = [
		"centro_nro_registro",
		"centro_tipo",
		"oferta_asistecial",
		"municipio_nombre",
		"direccion_vial_nombre",
		"localizacion_coordenada_x",
		"localizacion_coordenada_y",
		"NIF",
	];
	const dental = ES_CENTRES.cases.find((item) => item.id === ES_POINT_CASES.madridPoint);
	const health = ES_CENTRES.cases.find(
		(item) => item.id === ES_POINT_CASES.madridOtherMunicipality,
	);
	const hospital = ES_CENTRES.cases.find((item) => item.id === ES_ANCHORS.hospital);
	const { x, y } = ES_MADRID_POINTS.dental;
	const rows = [
		header,
		// One row per care unit, as the list publishes them.
		[
			regionalCodeOf(dental as EsCase),
			"Clinica dental",
			"Odontología",
			"Madrid",
			"ALCALA",
			`${x}`,
			`${y}`,
			"X0000000T",
		],
		[
			regionalCodeOf(dental as EsCase),
			"Clinica dental",
			"Ortodoncia",
			"Madrid",
			"ALCALA",
			`${x}`,
			`${y}`,
			"X0000000T",
		],
		[
			regionalCodeOf(health as EsCase),
			"Centro de salud",
			"Medicina",
			"Getafe",
			"EJEMPLO",
			"430000",
			"4462000",
			"Q0000000J",
		],
		// No point: unusable.
		[
			regionalCodeOf(hospital as EsCase),
			"Hospital",
			"Urgencias",
			"Madrid",
			"PRUEBA",
			"",
			"",
			"Q0000000J",
		],
	];
	return `﻿${rows.map((row) => row.join(";")).join("\n")}\n`;
}

/** Comunidad de Madrid, "Oficinas de farmacia" (decimal commas). */
export function madridPharmaciesCsv(): string {
	const { x, y } = ES_MADRID_POINTS.pharmacy;
	const rows = [
		[
			"FARMACIA_NRO_SOE",
			"TITULARES_NOMBRE",
			"DIRECCION_VIAL_TIPO",
			"DIRECCION_VIAL_NOMBRE",
			"DIRECCION_VIAL_NRO",
			"MUNICIPIO_NOMBRE",
			"LOCALIZACION_COORDENADA_X",
			"LOCALIZACION_COORDENADA_Y",
			"CODIGO_NACIONAL_CCN",
		],
		[
			"1",
			"TITULAR FICTICIO EJEMPLO",
			"CALLE",
			"EJEMPLO",
			"1",
			"Madrid",
			`${x},5`,
			`${y},25`,
			ES_POINT_CASES.madridPharmacy,
		],
	];
	return `﻿${rows.map((row) => row.join(";")).join("\n")}\n`;
}

/** Castilla y León's register: no fixture centre is there, so its one row places nothing. */
export function cylCentresCsv(): string {
	const rows = [
		["nombre_del_centro", "no_de_registro", "localidad", "titularidad", "posicion"],
		["CENTRO FICTICIO", "09-C13-9999", "BURGOS", "TITULAR FICTICIO", "42.343926, -3.696977"],
	];
	return `﻿${rows.map((row) => row.join(";")).join("\n")}\n`;
}

/** Navarra's SITNA pharmacies (a zipped point shapefile in Windows-1252): none of the fixture's. */
export function navarraPharmaciesZip(): Buffer {
	const fields = [
		{ name: "IDFARMACIA", type: "C", length: 10 },
		{ name: "TITULAR", type: "C", length: 40 },
		{ name: "CMUNICIPIO", type: "C", length: 5 },
		{ name: "MUNICIPIO", type: "C", length: 40 },
	];
	const records = [
		{
			IDFARMACIA: "F09999",
			TITULAR: "TITULAR FICTICIO",
			CMUNICIPIO: "201",
			MUNICIPIO: "Pamplona/Iruña",
		},
	];
	return writeStoredZip([
		{ name: "DOTACI_Sym_Farmacias.dbf", data: writeDbf(fields, records, { encoding: "latin1" }) },
		{ name: "DOTACI_Sym_Farmacias.shp", data: writeShpPoints([{ x: 610000, y: 4741000 }]) },
	]);
}

/** A Catalan list: the columns read, a holder's name never read, WGS 84 points, a phone. */
function catalanCsv(
	codeColumn: string,
	rows: {
		code: string;
		type?: string;
		municipality: string;
		point: [number, number];
		phone?: string;
	}[],
	withType: boolean,
): string {
	const header = [
		codeColumn,
		"Titular",
		...(withType ? ["Codi tipus establiment"] : []),
		"Telèfon",
		"Codi municipi",
		"Longitud",
		"Latitud",
	];
	const lines = rows.map((row) => [
		row.code,
		'"TITULAR FICTICIO, SL"',
		...(withType ? [row.type ?? "F"] : []),
		row.phone ?? "",
		row.municipality,
		`${row.point[0]}`,
		`${row.point[1]}`,
	]);
	return `${[header, ...lines].map((line) => line.join(",")).join("\n")}\n`;
}

/** The phone Catalonia's establishments give the Barcelona pharmacy the register gives none. */
export const ES_CATALAN_PHONE = "932990014";

/**
 * Catalonia's establishments: its first Barcelona pharmacy (the anchor without a number in the
 * register, to which it gives one), and an optician (not read).
 */
export function catalanPharmaciesCsv(set: EsFixtureSet = ES_CENTRES): string {
	const [pharmacy] = casesOf(set, "08019", TYPES.E1);
	return catalanCsv(
		"Número registre",
		[
			{
				code: regionalCodeOf(pharmacy as EsCase),
				type: "F",
				municipality: "08019",
				point: [2.1601, 41.3902],
				phone: ES_CATALAN_PHONE,
			},
			{
				code: "V08999999",
				type: "V",
				municipality: "08019",
				point: [2.17, 41.39],
				phone: "932990099",
			},
		],
		true,
	);
}

/**
 * Catalonia's dental clinics: the first Barcelona clinic, and the second one, which the list puts
 * in L'Hospitalet de Llobregat: set aside.
 */
export function catalanDentalsCsv(set: EsFixtureSet = ES_CENTRES): string {
	const [first, second] = casesOf(set, "08019", TYPES.C251);
	return catalanCsv(
		"Codi del centre",
		[
			{ code: regionalCodeOf(first as EsCase), municipality: "08019", point: [2.1551, 41.3952] },
			{ code: regionalCodeOf(second as EsCase), municipality: "08101", point: [2.1101, 41.3601] },
		],
		false,
	);
}

/**
 * Catalonia's register of social services (RESES, #374): made-up care homes for older people
 * and other services. The anchors the tests read: `ES_CARE_HOMES`.
 */
export const ES_CARE_HOMES = {
	/** An assisted residence in Barcelona, located by the directory of facilities (and its phone). */
	located: "S99001",
	/** A residential home in L'Hospitalet with no row in the directory: its municipality's point. */
	unlocated: "S99002",
	/** A Barcelona home whose name two rows of the directory share: neither joins. */
	ambiguous: "S99003",
	/** A home for people at risk of exclusion: never read. */
	excluded: "S99004",
	/** A home in a municipality the places do not know: quarantined. */
	unknownMunicipality: "S99005",
	/** Care homes of the filler, after the anchors (enough for the list's floors). */
	filler: 320,
	/** Other services of the filler (day centres, home help…), never read. */
	otherServices: 700,
} as const;

/** The care homes the fixture imports: the located, unlocated and ambiguous ones, and the filler. */
export const ES_CARE_HOME_PAGES = 3 + ES_CARE_HOMES.filler;

/** The point and phone the directory of facilities gives the located care home. */
export const ES_CARE_HOME_POINT = { longitude: 2.1612, latitude: 41.3961, phone: "932990001" };

const RESES_HEADER = [
	"Registre",
	"Nom",
	"Tipologia",
	"Inscripció ",
	"Capacitat",
	"Adreça",
	"Municipi",
	"Districte",
	"CP",
	"Comarca",
	"Telèfon",
	"Titular",
	"Qualificació",
	"NIF",
];

const RESIDENCE = "Servei de residència assistida per a gent gran de caràcter temporal o permanent";
const HOME = "Servei de llar residència per a gent gran de caràcter temporal o permanent";

/** A made-up word as a name writes it (`Ejemplo`). */
const cased = (word = "") => `${word.slice(0, 1)}${word.slice(1).toLowerCase()}`;

/** A CSV field, quoted when it holds a comma or a quote. */
const csvField = (value: string) =>
	/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

type ResesRow = {
	id: string;
	name: string;
	typology: string;
	address: string;
	municipality: string;
	postcode: string;
	phone: string;
	qualification: string;
};

/** The care homes and services of the fixture, in order. */
export function resesRows(): ResesRow[] {
	const rows: ResesRow[] = [
		{
			id: ES_CARE_HOMES.located,
			name: "Residència Exemple",
			typology: RESIDENCE,
			address: "C.  Ficticia, 12, baixos",
			municipality: "Barcelona",
			postcode: "08001",
			phone: "",
			qualification: "Entitat privada d'iniciativa social",
		},
		{
			id: ES_CARE_HOMES.unlocated,
			name: "Llar Residència Mostra",
			typology: HOME,
			address: "Pça.de la Prova, 3",
			municipality: "Hospitalet de Llobregat, L'",
			postcode: "08901",
			phone: "933990002",
			qualification: "Entitat d'iniciativa pública",
		},
		{
			id: ES_CARE_HOMES.ambiguous,
			name: "Residència Duplicada",
			typology: RESIDENCE,
			address: "Av. Inventada, 40",
			municipality: "Barcelona",
			postcode: "08001",
			phone: "933990003",
			qualification: "Entitat privada d'iniciativa mercantil",
		},
		{
			id: ES_CARE_HOMES.excluded,
			name: "Llar Acollida Secreta",
			typology:
				"Servei de residència temporal per a persones adultes en situació d'exclusió social",
			address: "C.  Amagada, 1, 2n 1a",
			municipality: "Barcelona",
			postcode: "08001",
			phone: "933990004",
			qualification: "Entitat privada d'iniciativa social",
		},
		{
			id: ES_CARE_HOMES.unknownMunicipality,
			name: "Residència Vila Inventada",
			typology: RESIDENCE,
			address: "C.  Major, 5",
			municipality: "Vilainventada del Camp",
			postcode: "08999",
			phone: "933990005",
			qualification: "Entitat privada d'iniciativa mercantil",
		},
	];
	for (let index = 0; index < ES_CARE_HOMES.filler; index++) {
		const barcelona = index % 4 !== 0;
		rows.push({
			id: `S9${String(1000 + index).padStart(4, "0")}`,
			name: `Residència Fictícia ${cased(WORDS[index % WORDS.length])} ${index + 1}`,
			typology: index % 5 === 0 ? HOME : RESIDENCE,
			address: `C.  ${cased(WORDS[(index + 3) % WORDS.length])}, ${(index % 80) + 1}`,
			municipality: barcelona ? "Barcelona" : "Hospitalet de Llobregat, L'",
			postcode: barcelona ? "08001" : "08901",
			phone: `93399${String(1000 + index).padStart(4, "0")}`,
			qualification:
				index % 3 === 0 ? "Entitat d'iniciativa pública" : "Entitat privada d'iniciativa mercantil",
		});
	}
	for (let index = 0; index < ES_CARE_HOMES.otherServices; index++) {
		rows.push({
			id: `S9${String(5000 + index).padStart(4, "0")}`,
			name: `Servei Fictici ${index + 1}`,
			typology:
				index % 2 === 0
					? "Servei d'ajuda a domicili"
					: "Servei de centre de dia per a gent gran de caràcter temporal o permanent",
			address: `C.  Imaginaria, ${index + 1}`,
			municipality: "Barcelona",
			postcode: "08001",
			phone: "934990000",
			qualification: "Entitat privada d'iniciativa social",
		});
	}
	return rows;
}

/** RESES's CSV: the columns as the register writes them, a made-up holder and tax number. */
export function resesCsv(): string {
	const lines = resesRows().map((row) =>
		[
			row.id,
			row.name,
			row.typology,
			"2003-01-01",
			"40",
			row.address,
			row.municipality,
			"",
			row.postcode,
			"Barcelonès",
			row.phone,
			"Titular Ficticia, SL",
			row.qualification,
			"B00000000",
		]
			.map(csvField)
			.join(","),
	);
	return `${[RESES_HEADER.join(","), ...lines].join("\n")}\n`;
}

/**
 * "Equipaments de Catalunya": the located care home (its point and phone), the two rows that
 * share the ambiguous home's name, and a health centre (not read).
 */
export function catalanEquipamentsCsv(): string {
	const header = [
		"Identificador",
		"Àlies",
		"Nom",
		"Categoria",
		"Via",
		"Codi postal",
		"Població",
		"Codi del municipi",
		"Telèfon principal",
		"Longitud",
		"Latitud",
		"Correu electrònic",
		"Propietats addicionals",
	];
	const category = `Serveis socials especialitzats|Serveis adreçats a persones grans amb dependència o risc social|${RESIDENCE}|`;
	const row = (id: string, name: string, kind: string, point: [number, number], phone: string) =>
		[
			id,
			name,
			name,
			kind,
			"C.  Ficticia, 12",
			"8001",
			"Barcelona",
			"80193",
			phone,
			`${point[0]}`,
			`${point[1]}`,
			"residencia@example.invalid",
			"Qualificacio|Entitat privada|Titular|Titular Ficticia, SLCapacitat|40",
		]
			.map(csvField)
			.join(",");
	const lines = [
		row(
			"99000001",
			"Residència Exemple",
			category,
			[ES_CARE_HOME_POINT.longitude, ES_CARE_HOME_POINT.latitude],
			ES_CARE_HOME_POINT.phone,
		),
		row("99000002", "Residència Duplicada", category, [2.17, 41.4], "933990093"),
		row("99000003", "Residència Duplicada", category, [2.18, 41.41], "933990094"),
		row(
			"99000004",
			"CAP Exemple",
			"Salut|Centres sanitaris|1. Centres d'atenció primària (CAP)|",
			[2.15, 41.38],
			"933990095",
		),
	];
	return `${[header.join(","), ...lines].join("\n")}\n`;
}

/**
 * CartoCiudad's answers (`cartociudad.json`): the entrance of every numbered address in Valencia,
 * each at its own number, and, for Alicante's dental clinics, an entrance in Mutxamel only (another
 * municipality: not taken). The other addresses have no candidate.
 */
export function cartociudadFixture(set: EsFixtureSet = ES_CENTRES): CartoFixture {
	const candidates: Record<string, CartoCandidate[]> = {};
	const ask = (item: EsCase, candidate: (number: number) => CartoCandidate) => {
		const suffix =
			set.fillerStreetSuffix && !(Object.values(ES_ANCHORS) as string[]).includes(item.id)
				? set.fillerStreetSuffix
				: "";
		const address = {
			municipality: item.municipality,
			city: MUNICIPALITY_NAMES[item.municipality] ?? "",
			postcode: item.postcode,
			wayType: item.wayType,
			wayName: `${item.street}${suffix}`,
			number: esHouseNumber(item.number),
		};
		const [first] = esQueries(address);
		if (!first || address.number === null) return;
		candidates[`${first.query}|${first.postcode ?? ""}`] = [candidate(address.number)];
	};
	set.cases.forEach((item, index) => {
		if (item.municipality === "46250") {
			ask(item, (number) => ({
				type: "portal",
				address: `${item.wayType} ${item.street} ${number}, València`,
				muniCode: "46250",
				portalNumber: number,
				lng: -0.37 - (index % 50) / 10_000,
				lat: 39.47 + (index % 50) / 10_000,
			}));
		} else if (item.municipality === "03014" && item.type === TYPES.C251) {
			ask(item, (number) => ({
				type: "portal",
				address: `${item.wayType} ${item.street} ${number}, Mutxamel`,
				muniCode: "03090",
				portalNumber: number,
				lng: -0.446,
				lat: 38.415,
			}));
		}
	});
	return { candidates, reverse: {} };
}

// The rotas of pharmacies on duty (`etl:duty`): Madrid, Navarra, Castellón and Zaragoza

/** The days the synthetic rotas give: the end-to-end tests' clock is 14 December 2026. */
export const ES_DUTY_DAYS = { first: "2026-12-01", last: "2026-12-31" } as const;

/** The days of Zaragoza's answers in the fixture: a Monday, and a Saturday with morning shops. */
export const ES_ZARAGOZA_DUTY_DAYS = ["2026-12-14", "2026-12-19"] as const;

/** A made-up pharmacist, in the columns and fields the import never reads. */
export const ES_DUTY_PERSON = "TITULAR FICTICIA EJEMPLAR";

/** Madrid's rota: the anchor by the Comunidad's number, the others by their address. */
export const ES_MADRID_DUTY = {
	/** The anchor pharmacy's number in the Comunidad's list (`madridPharmaciesCsv`). */
	anchorNumber: "1",
	anchor: ES_ANCHORS.pharmacy,
	/** A number the list does not hold: the pharmacy is matched by its address. */
	byAddressNumber: "9001",
	byAddress: ES_ANCHORS.numberedPharmacy,
	/** A pharmacy no page is at: shown by its address, linked to none. */
	unknownNumber: "9002",
	unknownStreet: "CL INVENTADA INEXISTENTE, 99",
} as const;

/** The days of a range, `YYYY-MM-DD`, in order. */
function daysOf(first: string, last: string): string[] {
	const days: string[] = [];
	for (let at = Date.parse(`${first}T12:00:00Z`); at <= Date.parse(`${last}T12:00:00Z`); ) {
		days.push(new Date(at).toISOString().slice(0, 10));
		at += 86_400_000;
	}
	return days;
}

const dmy = (day: string, separator = "/") => day.split("-").reverse().join(separator);

/**
 * The city of Madrid's rota (`madrid-guardias-2026.csv`): its exact header, a byte order mark and
 * `;`. Every day of {@link ES_DUTY_DAYS}: the anchor in the daytime, the pharmacy matched by its
 * address on 24-hour duty every other day, a pharmacy no page is at, and a mobile number.
 */
export function madridDutyCsv(): string {
	const rows = [["Municipio", "Barrio", "Fecha", "Farmacia", "Dirección", "Duración", "Teléfono"]];
	const day = "SERVICIO DIURNO (09:30-23:00 H)";
	const full = "SERVICIO 24 HORAS (09:30-09:30 H DÍA SIGUIENTE)";
	daysOf(ES_DUTY_DAYS.first, ES_DUTY_DAYS.last).forEach((date, index) => {
		const fecha = dmy(date);
		rows.push([
			"MADRID",
			"BARRIO FICTICIO",
			fecha,
			ES_MADRID_DUTY.anchorNumber,
			"PS PRUEBA SUPUESTO, 4",
			day,
			"910000003",
		]);
		if (index % 2 === 0) {
			rows.push([
				"MADRID",
				"BARRIO FICTICIO",
				fecha,
				ES_MADRID_DUTY.byAddressNumber,
				"AV DE LA PRUEBA, 15 LC 2",
				full,
				"910000013",
			]);
		}
		rows.push([
			"MADRID",
			"BARRIO INVENTADO",
			fecha,
			ES_MADRID_DUTY.unknownNumber,
			ES_MADRID_DUTY.unknownStreet,
			"SERVICIO DIURNO (09:30-21:30 H)",
			"600000000",
		]);
	});
	return `﻿${rows.map((row) => row.join(";")).join("\r\n")}\r\n`;
}

/** Navarra's rota: a pharmacy SITNA's list holds (`F09999`), one in a council, one nowhere. */
export const ES_NAVARRA_DUTY = {
	listed: "F09999",
	/** Not in SITNA's list; its town, Mutilva, is a council of Aranguren (`31023`). */
	council: "F09998",
	/** Not in SITNA's list, in a town that is no municipality: unplaced. */
	nowhere: "F09997",
	first: "2026-12-07",
	last: "2026-12-20",
} as const;

/** Navarra's rota (`navarra-guardias.csv`): its header, the pharmacist's column filled. */
export function navarraDutyCsv(): string {
	const rows = [
		[
			"fecha",
			"desde",
			"hasta",
			"localidad",
			"grupo",
			"direccion",
			"farmacia",
			"cod_Farmacia",
			"telefono",
		],
	];
	for (const date of daysOf(ES_NAVARRA_DUTY.first, ES_NAVARRA_DUTY.last)) {
		const fecha = dmy(date);
		rows.push([
			fecha,
			"9",
			"22",
			"Pamplona / Iruña",
			"Pamplona y comarca/Iruñerria",
			"C/ Ficticia, 12",
			ES_DUTY_PERSON,
			ES_NAVARRA_DUTY.listed,
			"948990001",
		]);
		rows.push([
			fecha,
			"22",
			"9",
			"Pamplona / Iruña",
			"Pamplona y comarca/Iruñerria",
			"Avda. Inventada, 3",
			ES_DUTY_PERSON,
			ES_NAVARRA_DUTY.listed,
			"948990001",
		]);
		rows.push([
			fecha,
			"9",
			"9",
			"Mutilva",
			"Pamplona y comarca/Iruñerria",
			"Pl Ejemplo, 1",
			ES_DUTY_PERSON,
			ES_NAVARRA_DUTY.council,
			"948990002",
		]);
	}
	rows.push([
		dmy(ES_NAVARRA_DUTY.first),
		"9",
		"21",
		"Lugar Inventado",
		"Zona ficticia",
		"C/ Muestra, 5",
		ES_DUTY_PERSON,
		ES_NAVARRA_DUTY.nowhere,
		"699000000",
	]);
	const field = (value: string) =>
		/[",]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
	return `﻿${rows.map((row) => row.map(field).join(",")).join("\r\n")}\r\n`;
}

/** The day of Castellón's export in the fixture (the export only ever gives today). */
export const ES_CASTELLON_DUTY_DAY = "2026-12-14";

/**
 * The province of Castellón's export (`castellon-guardias.json`): the day's records, with the
 * pharmacist's field and the countdown the import never reads.
 */
export function castellonDutyJson(): object[] {
	const fecha = dmy(ES_CASTELLON_DUTY_DAY);
	const record = (
		direccion: string,
		horario: string,
		poblacion: string,
		codpostal: string,
		telefono: string,
	) => ({
		direccion,
		horario: `${fecha} ${horario}`,
		poblacion,
		farmacia: ES_DUTY_PERSON,
		telefono,
		horariofin: "Cierra en 3 horas",
		codpostal,
		coordenadas: { lon: -0.04, lat: 39.98 },
	});
	return [
		record(
			"Calle EJEMPLO, Nº 7",
			"De 9:30 a 9:30 del día siguiente",
			"Castellón",
			"12001",
			"964990001",
		),
		record(
			"AVENIDA FICTICIA, Nº 2 BAJO",
			"De 9 mañana a 22:00 h.",
			"Alcora (l')",
			"12110",
			"964990002",
		),
		record(
			"Calle MUESTRA, 5",
			"De 21:00 h a 9:00 h. del  día siguiente.",
			"Grao de Castellón",
			"12100",
			"964990003",
		),
		record("Calle PRUEBA, 1", "De 9:00 h a 21:00 h.", "Vilafamés", "12192", "964990004"),
	];
}

/** Zaragoza's answer for a day: the four fields asked for, and a title the import never asks for. */
export function zaragozaDutyJson(day: string): object {
	const saturday = new Date(`${day}T12:00:00Z`).getUTCDay() === 6;
	const fecha = `${day}T00:00:00`;
	const result = [
		{
			id: 99001,
			calle: "C/ Ficticia, 36",
			telefonos: "976990001",
			guardia: {
				fecha,
				turno: "R-1",
				horario: "Abiertas de 9:15 h. a 9:15 h. del día siguiente",
				sector: "Sector Inventado",
			},
		},
		{
			id: 99002,
			calle: "Avda. Inventada, 5-7",
			telefonos: "976990002",
			guardia: {
				fecha,
				turno: "R-1",
				horario: "Abiertas de 9:15 h. a 13:45 h. y de 17:00 h. a 21:30 h. noche",
				sector: "Sector Inventado",
			},
		},
	];
	if (saturday) {
		result.push({
			id: 99003,
			calle: "Pza. Ejemplo, 1",
			telefonos: "976990003",
			guardia: {
				fecha,
				turno: "R-2",
				horario:
					"Además de las Farmacias que figuran en el cartel de _x000d_\nServicio de Urgencia del día de hoy, de 9:30 a 13:30 horas _x000d_\n(en Junio de 9:15 a 13:45 horas), _x000d_\ntambién se encuentran de Servicio las siguientes:",
				sector: "Sector Ficticio",
			},
		});
	}
	return {
		totalCount: result.length,
		start: 0,
		rows: 500,
		result: result.map((row) => ({ ...row, title: ES_DUTY_PERSON })),
	};
}

export function writeEsFixtures(dir: string, set: EsFixtureSet = ES_CENTRES) {
	mkdirSync(dir, { recursive: true });
	for (const listing of ["C1", "C2", "E"] as const) {
		writeFileSync(
			join(dir, `centros_${listing}.xlsx`),
			writeXlsx(esSheetRows(listing, set), { deflate: true }),
		);
	}
	writeFileSync(
		join(dir, "ign-unidades-administrativas.json"),
		`${JSON.stringify(ignUnits(), null, "\t")}\n`,
	);
	writeFileSync(join(dir, "ign-nucleos.json"), `${JSON.stringify(ignCentres(), null, "\t")}\n`);
	// The regional lists of points and CartoCiudad's answers (#329).
	writeFileSync(join(dir, ES_POINT_LISTS["es-madrid-centros"].file), madridCentresCsv());
	writeFileSync(join(dir, ES_POINT_LISTS["es-madrid-farmacias"].file), madridPharmaciesCsv());
	writeFileSync(join(dir, ES_POINT_LISTS["es-cyl-centros"].file), cylCentresCsv());
	writeFileSync(join(dir, ES_POINT_LISTS["es-navarra-farmacias"].file), navarraPharmaciesZip());
	writeFileSync(join(dir, ES_POINT_LISTS["es-cat-farmacies"].file), catalanPharmaciesCsv(set));
	writeFileSync(join(dir, ES_POINT_LISTS["es-cat-dentals"].file), catalanDentalsCsv(set));
	// Catalonia's care homes and the directory that locates them (#374).
	writeFileSync(join(dir, ES_SOURCES["es-cat-reses"].file), resesCsv());
	writeFileSync(join(dir, ES_POINT_LISTS["es-cat-equipaments"].file), catalanEquipamentsCsv());
	writeFileSync(
		join(dir, "cartociudad.json"),
		`${JSON.stringify(cartociudadFixture(set), null, "\t")}\n`,
	);
	// The rotas of pharmacies on duty (`etl:duty`).
	writeFileSync(join(dir, "madrid-guardias-2026.csv"), madridDutyCsv());
	writeFileSync(join(dir, "navarra-guardias.csv"), navarraDutyCsv());
	writeFileSync(
		join(dir, "castellon-guardias.json"),
		`${JSON.stringify(castellonDutyJson(), null, "\t")}\n`,
	);
	for (const day of ES_ZARAGOZA_DUTY_DAYS) {
		writeFileSync(
			join(dir, `zaragoza-guardias-${day}.json`),
			`${JSON.stringify(zaragozaDutyJson(day), null, "\t")}\n`,
		);
	}
}

if (import.meta.main) {
	writeEsFixtures(ES_FIXTURES);
	console.log(`Wrote the synthetic Spanish fixtures to ${ES_FIXTURES}`);
}
