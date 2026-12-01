/**
 * Generates the SYNTHETIC fixtures in `fixtures/sk/`: the four eVÚC layers `etl:sk` reads (each
 * as its features, `sk-<id>.json`, its description, `sk-<id>.layer.json`, and its ArcGIS item,
 * `sk-<id>.item.json`, which names its licence), and GeoNames' Slovak extract and postal codes
 * that `etl:places --country sk` reads (`sk-geonames.txt`, `sk-postcodes.txt`,
 * `sk-places-state.json`).
 *
 * Every facility, pharmacy, person and street is made up: names say they are examples
 * ("Príklad", "Vzor"), the numbers are of ranges of their own (providers 90001 and up, Trnava's
 * facilities 990001 and up, pharmacies 99001 and up), the streets are invented. Some rows are what
 * the import must leave out (an ambulance base, a closed practice), merge (the same practice twice)
 * or never read (a professional representative, a mobile number, an e-mail address). Never commit
 * real rows: the registers name doctors. Deterministic: the same files on every run. Run with
 * `bun run --cwd packages/etl fixtures:sk`.
 *
 * The eight regions, a few districts and municipalities and their postcodes are GeoNames' public
 * names, codes and points (CC BY 4.0).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const SK_FIXTURES = join(import.meta.dirname, "sk");

/** The day the fixtures' places are said to be read. */
export const SK_FIXTURE_PLACES_DATE = "2026-11-30";

/** GeoNames' first-level divisions: id, name, latitude, longitude, code. */
const REGIONS: [string, string, number, number, string][] = [
	["3343954", "Banska Bystrica", 48.5, 19.5, "01"],
	["3343955", "Bratislava", 48.33333, 17.16667, "02"],
	["865084", "Kosice", 48.66667, 21.33333, "03"],
	["3343956", "Nitra", 48.16667, 18.33333, "04"],
	["865085", "Presov", 49.16667, 21.25, "05"],
	["3343957", "Trencin", 48.83333, 18.25, "06"],
	["3343958", "Trnava", 48.41667, 17.66667, "07"],
	["3056506", "Zilina", 49.16667, 19.16667, "08"],
];

/** GeoNames' second-level divisions: id, name, latitude, longitude, region, code, population. */
const DISTRICTS: [string, string, number, number, string, string, number][] = [
	["3061185", "Okres Banská Bystrica", 48.73333, 19.15, "01", "601", 110931],
	["8986285", "Okres Detva", 48.55985, 19.42044, "01", "604", 32270],
	["3058984", "Okres Lučenec", 48.33333, 19.66667, "01", "606", 73849],
	["3056458", "Okres Zvolen", 48.58333, 19.13333, "01", "611", 68925],
	["8986283", "Okres Bratislava I", 48.14653, 17.10584, "02", "101", 40610],
	["8986335", "Košice I", 48.72914, 21.25004, "03", "802", 67908],
	["3058529", "Okres Nitra", 48.31667, 18.08333, "04", "403", 161025],
	["723818", "Okres Prešov", 49, 21.25, "05", "707", 174286],
	["3057139", "Okres Trenčín", 48.8952, 18.04264, "06", "309", 114381],
	["3060307", "Okres Dunajská Streda", 47.99635, 17.60937, "07", "201", 121028],
	["3060218", "Okres Galanta", 48.2, 17.71667, "07", "202", 93952],
	["3060093", "Okres Hlohovec", 48.41667, 17.75, "07", "203", 45229],
	["3057122", "Okres Trnava", 48.36667, 17.6, "07", "207", 131644],
	["3056507", "Okres Žilina", 49.22303, 18.74044, "08", "511", 157281],
];

/** GeoNames' third-level divisions: id, name, latitude, longitude, region, district, code, population. */
const MUNICIPALITIES: [string, string, number, number, string, string, string, number][] = [
	["12057205", "Banská Bystrica", 48.73675, 19.1294, "01", "601", "508438", 78484],
	["12059168", "Detva", 48.55603, 19.41698, "01", "604", "518263", 14751],
	["12057328", "Lučenec", 48.33198, 19.67355, "01", "606", "511218", 27991],
	["12059161", "Zvolen", 48.55436, 19.1718, "01", "611", "518158", 42476],
	["12058721", "Sliač", 48.63102, 19.06955, "01", "611", "518808", 4980],
	["12058426", "Kováčová", 48.60593, 19.08917, "01", "611", "518506", 1552],
	["12058083", "Bratislava-Staré Mesto", 48.15145, 17.10072, "02", "101", "528595", 40610],
	["12058600", "Košice-Staré Mesto", 48.72567, 21.2614, "03", "802", "598186", 20751],
	["12056817", "Nitra", 48.30132, 18.08766, "04", "403", "500011", 77048],
	["12057877", "Prešov", 48.99398, 21.24404, "05", "707", "524140", 89138],
	["12057144", "Trenčín", 48.89683, 18.04872, "06", "309", "505820", 55537],
	["12056883", "Dunajská Streda", 48.01604, 17.63294, "07", "201", "501433", 22643],
	["12057039", "Galanta", 48.19969, 17.72792, "07", "202", "503665", 15029],
	["12058492", "Hlohovec", 48.42548, 17.80326, "07", "203", "507032", 21715],
	["12056894", "Trnava", 48.38131, 17.58799, "07", "207", "506745", 65382],
	["12058413", "Žilina", 49.22151, 18.75216, "08", "511", "517402", 80978],
];

/** GeoNames' postal codes: postcode, post office, region, district's name, district, lat, lon. */
const POSTCODES: [string, string, string, string, string, number, number][] = [
	["974 01", "Banská Bystrica", "BC", "Okres Banská Bystrica", "601", 48.7395, 19.1535],
	["974 01", "Banská Bystrica 1", "BC", "Okres Banská Bystrica", "601", 48.7395, 19.1535],
	["974 04", "Banská Bystrica", "BC", "Okres Banská Bystrica", "601", 48.7395, 19.1535],
	["974 11", "Banská Bystrica", "BC", "Okres Banská Bystrica", "601", 48.7395, 19.1535],
	["962 12", "Detva", "BC", "Okres Detva", "604", 48.5608, 19.4195],
	["984 01", "Lučenec", "BC", "Okres Lučenec", "606", 48.3325, 19.6671],
	["960 01", "Zvolen", "BC", "Okres Zvolen", "611", 48.5744, 19.1532],
	["962 31", "Sliač", "BC", "Okres Zvolen", "611", 48.6167, 19.1372],
	["962 37", "Kováčová", "BC", "Okres Zvolen", "611", 48.6015, 19.1025],
	["811 01", "Bratislava 1", "BL", "Okres Bratislava I", "101", 48.1482, 17.1067],
	["040 01", "Košice 1", "KI", "Košice I", "802", 48.7164, 21.2611],
	["949 01", "Nitra", "NI", "Okres Nitra", "403", 48.3076, 18.0845],
	["080 01", "Prešov", "PV", "Okres Prešov", "707", 48.9984, 21.2339],
	["911 01", "Trenčín", "TC", "Okres Trenčín", "309", 48.8945, 18.0444],
	["929 01", "Dunajská Streda", "TA", "Okres Dunajská Streda", "201", 47.9927, 17.6121],
	["924 01", "Galanta", "TA", "Okres Galanta", "202", 48.19, 17.7275],
	["920 01", "Hlohovec", "TA", "Okres Hlohovec", "203", 48.4317, 17.8031],
	["917 01", "Trnava", "TA", "Okres Trnava", "207", 48.3774, 17.5872],
	["010 01", "Žilina", "ZI", "Okres Žilina", "511", 49.2231, 18.7394],
];

const geonamesLine = (
	id: string,
	name: string,
	lat: number,
	lon: number,
	code: "ADM1" | "ADM2" | "ADM3",
	admin: [string, string, string],
	population: number,
) =>
	[
		id,
		name,
		name.normalize("NFD").replace(/\p{Diacritic}/gu, ""),
		"",
		lat,
		lon,
		"A",
		code,
		"SK",
		"",
		admin[0],
		admin[1],
		admin[2],
		"",
		population,
		"",
		"300",
		"Europe/Bratislava",
		"2026-01-01",
	].join("\t");

function placesFiles(dir: string) {
	const lines = [
		...REGIONS.map(([id, name, lat, lon, code]) =>
			geonamesLine(id, name, lat, lon, "ADM1", [code, "", ""], 0),
		),
		...DISTRICTS.map(([id, name, lat, lon, region, code, population]) =>
			geonamesLine(id, name, lat, lon, "ADM2", [region, code, ""], population),
		),
		...MUNICIPALITIES.map(([id, name, lat, lon, region, district, code, population]) =>
			geonamesLine(id, name, lat, lon, "ADM3", [region, district, code], population),
		),
	];
	writeFileSync(join(dir, "sk-geonames.txt"), `${lines.join("\n")}\n`);
	const postal = POSTCODES.map(([postcode, name, region, districtName, district, lat, lon]) =>
		["SK", postcode, name, "", region, districtName, district, "", "", lat, lon, "4"].join("\t"),
	);
	writeFileSync(join(dir, "sk-postcodes.txt"), `${postal.join("\n")}\n`);
	writeFileSync(
		join(dir, "sk-places-state.json"),
		`${JSON.stringify({ date: SK_FIXTURE_PLACES_DATE }, null, "\t")}\n`,
	);
}

/** A point near a municipality's, a little apart for each index (never a real building's). */
function near(index: number, lat: number, lon: number) {
	return {
		x: Math.round((lon + ((index % 17) - 8) * 0.0007) * 1e6) / 1e6,
		y: Math.round((lat + ((index % 13) - 6) * 0.0006) * 1e6) / 1e6,
	};
}

/** The municipalities of a region's fixtures: name, district's name, code, postcode, lat, lon. */
const BBSK_TOWNS: [string, string, string, string, number, number][] = [
	["Banská Bystrica", "Banská Bystrica", "508438", "97401", 48.73675, 19.1294],
	["Zvolen", "Zvolen", "518158", "96001", 48.55436, 19.1718],
	["Detva", "Detva", "518263", "96212", 48.55603, 19.41698],
	["Lučenec", "Lučenec", "511218", "98401", 48.33198, 19.67355],
	["Sliač", "Zvolen", "518808", "96231", 48.63102, 19.06955],
];
const TTSK_TOWNS: [string, string, string, number, number][] = [
	["Trnava", "Trnava", "91701", 48.38131, 17.58799],
	["Galanta", "Galanta", "92401", 48.19969, 17.72792],
	["Dunajská Streda", "Dunajská Streda", "92901", 48.01604, 17.63294],
	["Hlohovec", "Hlohovec", "92001", 48.42548, 17.80326],
];

/** Kinds the fillers rotate through, as the registers write them. */
const FILLER_KINDS = [
	"ambulancia zubného lekárstva",
	"ambulancia všeobecnej ambulantnej zdravotnej starostlivosti",
	"zariadenie spoločných vyšetrovacích a liečebných zložiek",
	"ambulancia vnútorného lekárstva",
	"oftalmologická ambulancia",
	"primárna gynekologicko-pôrodnícka ambulancia",
	"neurologická ambulancia",
	"ambulancia klinickej psychológie",
	"urologická ambulancia",
	"ambulancia fyziatrie, balneológie a liečebnej rehabilitácie",
];

const label = (kind: string) => kind.charAt(0).toUpperCase() + kind.slice(1);

/** BBSK's facilities: the special rows, then fillers above the guards' floor (1,000). */
function bbskFacilities() {
	const features: object[] = [];
	const add = (
		attributes: Record<string, unknown>,
		geometry: { x: number; y: number } | null = null,
	) => {
		features.push({
			attributes: { OBJECTID: features.length + 1, ...attributes },
			...(geometry ? { geometry } : {}),
		});
	};
	const base = (index: number, town: (typeof BBSK_TOWNS)[number], street: string) => ({
		ProviderID: String(90001 + index),
		AddressLine: `${street}, ${town[3]} ${town[0]}, Slovenská republika`,
		County: town[1],
		Municipality: town[0],
		MunicipalityCode: `SK0320${town[2]}`,
		PostalCode: town[3],
	});
	const [bb, zv, dt, , sl] = BBSK_TOWNS as [
		(typeof BBSK_TOWNS)[number],
		(typeof BBSK_TOWNS)[number],
		(typeof BBSK_TOWNS)[number],
		(typeof BBSK_TOWNS)[number],
		(typeof BBSK_TOWNS)[number],
	];
	// A practice named after its (made-up) doctor, with every personal field the layer has.
	add(
		{
			...base(0, zv, "Príkladová 12/3"),
			NAZOV_ZARIADENIA:
				"Všeobecná ambulancia pre dospelých, MUDr. Ján Príklad, Zvolen, (Vzor Med s.r.o.)",
			DRUH_ZARIADENIA: "ambulancia všeobecnej ambulantnej zdravotnej starostlivosti",
			VYHLADAVANIE: "všeobecný lekár obvodný VLPD",
			Kontakt_E_mail: "jan.priklad@example.org",
			Kontakt_Mobil: "+421 900 000 001",
			Kontakt_Telefón: "045/555 01 01",
		},
		near(0, zv[4], zv[5]),
	);
	// A children's practice, told by its name.
	add(
		{
			...base(1, bb, "Vzorová 5"),
			NAZOV_ZARIADENIA:
				"Všeobecná ambulancia pre deti a dorast, Banská Bystrica, (Príklad Pediatria s.r.o.)",
			DRUH_ZARIADENIA: "ambulancia všeobecnej ambulantnej zdravotnej starostlivosti",
			Kontakt_Telefón: "+421 905 000 002",
		},
		near(1, bb[4], bb[5]),
	);
	// A pharmacy-free hospital and a polyclinic.
	add(
		{
			...base(2, bb, "Nemocničná 1"),
			NAZOV_ZARIADENIA: "Príkladová nemocnica Banská Bystrica",
			DRUH_ZARIADENIA: "všeobecná nemocnica",
			Kontakt_Telefón: "048/555 02 02",
		},
		near(2, bb[4], bb[5]),
	);
	add(
		{
			...base(3, dt, "Poliklinická 4"),
			NAZOV_ZARIADENIA: "Poliklinika Vzor, Detva",
			DRUH_ZARIADENIA: "poliklinika",
		},
		null,
	);
	// The same dental practice twice (two contracts at one address): one page.
	for (const phone of [null, "045/555 03 03"]) {
		add(
			{
				...base(4, zv, "Zubná 7"),
				NAZOV_ZARIADENIA: "Ambulancia zubného lekárstva, Zvolen, (Príklad Dent s.r.o.)",
				DRUH_ZARIADENIA: "ambulancia zubného lekárstva",
				Kontakt_Telefón: phone,
			},
			near(4, zv[4], zv[5]),
		);
	}
	// Left out: an ambulance base, and a practice the region closed.
	add(
		{
			...base(5, bb, "Záchranná 9"),
			NAZOV_ZARIADENIA:
				"Ambulancia rýchlej zdravotnej pomoci, Banská Bystrica, (Príklad Záchranka s.r.o.)",
			DRUH_ZARIADENIA: "ambulancia rýchlej zdravotnej pomoci",
		},
		near(5, bb[4], bb[5]),
	);
	add(
		{
			...base(6, sl, "Kúpeľná 2"),
			NAZOV_ZARIADENIA: "Neurologická ambulancia, Sliač, (Vzor Neuro s.r.o.)",
			DRUH_ZARIADENIA: "neurologická ambulancia",
			UPOZORNENIE: "Zariadenie bolo zrušené ku dňu 1.1.2026.",
		},
		near(6, sl[4], sl[5]),
	);
	// An address without a postcode, the town written alone.
	add(
		{
			...base(7, sl, "Riečna 243/3"),
			AddressLine: "Riečna 243/3,  Sliač, Slovenská republika",
			PostalCode: null,
			NAZOV_ZARIADENIA: "Ambulancia klinickej logopédie, Sliač, (Príklad Logo s.r.o.)",
			DRUH_ZARIADENIA: "ambulancia klinickej logopédie",
		},
		null,
	);
	for (let index = 0; features.length < 1_010; index++) {
		const town = BBSK_TOWNS[index % BBSK_TOWNS.length] as (typeof BBSK_TOWNS)[number];
		const kind = FILLER_KINDS[index % FILLER_KINDS.length] as string;
		const number = String(index + 1).padStart(4, "0");
		add(
			{
				...base(100 + index, town, `Vzorová ${100 + index}`),
				NAZOV_ZARIADENIA: `${label(kind)}, ${town[0]}, (Príklad ${number} s.r.o.)`,
				DRUH_ZARIADENIA: kind,
				Kontakt_Telefón:
					index % 3 === 0 ? `048/555 ${number.slice(0, 2)} ${number.slice(2)}` : null,
			},
			index % 9 === 0 ? null : near(index, town[4], town[5]),
		);
	}
	return features;
}

const PHARMACY_TYPES = [
	"verejná lekáreň",
	"verejná lekáreň",
	"verejná lekáreň",
	"pobočka verejnej lekárne",
	"výdajňa zdravotníckych pomôcok",
];

/** BBSK's pharmacies, above the guards' floor (80). */
function bbskPharmacies() {
	const features: object[] = [];
	for (let index = 0; index < 85; index++) {
		const town = BBSK_TOWNS[index % BBSK_TOWNS.length] as (typeof BBSK_TOWNS)[number];
		const type = PHARMACY_TYPES[index % PHARMACY_TYPES.length] as string;
		features.push({
			attributes: {
				OBJECTID: index + 1,
				LekarenID: String(99001 + index),
				OperatorID: String(9001 + index),
				NAZOV: index === 0 ? "Lekáreň Príklad" : `Lekáreň Vzor ${index + 1}`,
				TYP_LEKARNE: type,
				// The professional representative: a person, never read.
				...(index === 0
					? {
							ODBORNY_ZASTUPCA: "PharmDr. Mária Vzorová",
							Kontakt_E_mail: "lekaren@example.org",
							Kontakt_Mobil: "+421 900 000 009",
						}
					: {}),
				AddressLine: `Lekárenská ${index + 1}, ${town[3]} ${town[0]}, Slovenská republika`,
				County: town[1],
				Municipality: town[0],
				PostalCode: town[3],
				Kontakt_Telefón: index % 2 === 0 ? "048/555 09 09" : "",
			},
			geometry: near(index, town[4], town[5]),
		});
	}
	return features;
}

/** Trnava's facilities, every row dated 3 August 2023 as the region's are: above the floor (500). */
function ttskFacilities() {
	const features: object[] = [];
	const date = Date.UTC(2023, 7, 3, 7, 16, 7);
	const add = (index: number, attributes: Record<string, unknown>) => {
		const town = TTSK_TOWNS[index % TTSK_TOWNS.length] as (typeof TTSK_TOWNS)[number];
		features.push({
			attributes: {
				F_ID_ambulancie_: 990001 + index,
				F_Okres_: town[1],
				F_Obec_mesto_: town[0],
				F_Adresa_: `Trnavská ${index + 1}, ${town[2]} ${town[0]}, Slovenská republika`,
				F_Zemepisná_šírka_: town[3] + ((index % 11) - 5) * 0.0005,
				F_Zemepisná_dĺžka_: town[4] + ((index % 7) - 3) * 0.0007,
				F_Dátum_aktualizácie_: date,
				ObjectId: index + 1,
				...attributes,
			},
		});
	};
	add(0, {
		F_Názov_:
			"Všeobecná ambulancia pre dospelých, MUDr. Eva Príkladová, Trnava, (MUDr. Eva Príkladová)",
		F_Druh_zariadenia_: "ambulancia všeobecnej ambulantnej zdravotnej starostlivosti",
		F_Telefón_: "033/555 10 10",
		// A person, a mobile number and an e-mail address: never read.
		F_Odborný_zástupca_: "MUDr. Peter Vzor",
		F_Mobil_: "+421 900 000 010",
		F_Email_: "vzor@example.org",
	});
	add(1, {
		F_Názov_: "Mobilné odberové miesto, Galanta, (Príklad Test s.r.o.)",
		F_Druh_zariadenia_: "mobilné odberové miesto",
		F_Upozornenie_: "MOM je zrušená",
	});
	for (let index = 2; index < 590; index++) {
		const town = TTSK_TOWNS[index % TTSK_TOWNS.length] as (typeof TTSK_TOWNS)[number];
		const kind = FILLER_KINDS[index % FILLER_KINDS.length] as string;
		add(index, {
			F_Názov_: `${label(kind)}, ${town[0]}, (Vzor ${String(index).padStart(4, "0")} s.r.o.)`,
			F_Druh_zariadenia_: kind,
			F_Telefón_: index % 4 === 0 ? "033/555 20 20" : null,
		});
	}
	return features;
}

/** Trnava's pharmacies, above the floor (70). */
function ttskPharmacies() {
	const features: object[] = [];
	for (let index = 0; index < 75; index++) {
		const town = TTSK_TOWNS[index % TTSK_TOWNS.length] as (typeof TTSK_TOWNS)[number];
		features.push({
			attributes: {
				F_ID_lekárne_: 99501 + index,
				F_okres_: town[1],
				F_obec_: town[0],
				F_typ_lekárne_: PHARMACY_TYPES[index % PHARMACY_TYPES.length],
				F_názov_: `Lekáreň Príklad ${index + 1}`,
				F_adresa_: `Hlavná ${index + 1}, ${town[2]} ${town[0]}, Slovenská republika`,
				F_poloha_šírka_: town[3] + ((index % 11) - 5) * 0.0005,
				F_poloha_dĺžka_: town[4] + ((index % 7) - 3) * 0.0007,
				F_telefón_: index % 2 === 0 ? "+421 33 555 30 30" : null,
				...(index === 0
					? {
							F_mobil_: "+421 900 000 011",
							F_email_: "lekaren@example.org",
							F_názov_prevádzkovateľa_: "Vzor Farm s.r.o.",
						}
					: {}),
				ObjectId: index + 1,
			},
		});
	}
	return features;
}

const BBSK_LICENCE = "<p>CC BY</p>";
const TTSK_LICENCE = "Creative Commons Attribution 4.0 International (CC BY 4.0), eVUC";

function layerFiles(
	dir: string,
	id: string,
	features: object[],
	licence: string,
	modified: number,
	lastEdit: number,
) {
	writeFileSync(join(dir, `sk-${id}.json`), `${JSON.stringify({ features }, null, "\t")}\n`);
	writeFileSync(
		join(dir, `sk-${id}.layer.json`),
		`${JSON.stringify({ editingInfo: { lastEditDate: lastEdit } }, null, "\t")}\n`,
	);
	writeFileSync(
		join(dir, `sk-${id}.item.json`),
		`${JSON.stringify({ licenseInfo: licence, accessInformation: "eVÚC", modified }, null, "\t")}\n`,
	);
}

export function generateSkFixtures(dir: string = SK_FIXTURES) {
	mkdirSync(dir, { recursive: true });
	placesFiles(dir);
	const nightly = Date.UTC(2026, 10, 24, 16, 25);
	layerFiles(dir, "bbsk-zariadenia", bbskFacilities(), BBSK_LICENCE, nightly, nightly);
	layerFiles(dir, "bbsk-lekarne", bbskPharmacies(), BBSK_LICENCE, nightly, nightly);
	layerFiles(
		dir,
		"ttsk-zariadenia",
		ttskFacilities(),
		TTSK_LICENCE,
		Date.UTC(2026, 2, 16),
		Date.UTC(2025, 6, 7, 10, 26),
	);
	layerFiles(
		dir,
		"ttsk-lekarne",
		ttskPharmacies(),
		TTSK_LICENCE,
		Date.UTC(2026, 7, 10),
		Date.UTC(2024, 11, 16, 11, 23),
	);
}

if (import.meta.main) {
	generateSkFixtures();
	console.log(`Slovak fixtures written to ${SK_FIXTURES}`);
}
