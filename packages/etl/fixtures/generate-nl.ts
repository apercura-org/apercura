/**
 * Generates the SYNTHETIC fixtures in `fixtures/nl/`: the IGJ register of established
 * pharmacists in its exact format (`apothekersregister.csv`: UTF-8 with a byte order mark,
 * semicolons, CRLF, a pharmacist's BIG number and name on every pharmacy row), RIVM's workbook of
 * hospital locations (`ziekenhuislocaties.xlsx`: its "Toelichting" and "Ziekenhuislocaties 2026"
 * sheets), RIVM's map of GP out-of-hours posts as the import keeps it (`huisartsenposten.json`:
 * its table and its points in RD New), the location server's answers for their addresses
 * (`pdok.json`), and the places `etl:places --country nl` reads: CBS's table of areas
 * (`cbs-gebieden.json`, StatLine's OData answer) and the location server's municipalities
 * (`pdok-gemeenten.json`).
 *
 * Every pharmacy, hospital, post and street is made up: names say they are examples (Voorbeeld,
 * Proef), establishment, location and post numbers start from numbers no real row uses
 * (`9900…`, `99…`), and every pharmacy row names a made-up pharmacist ("T. Testpersoon", BIG number
 * `99999999901`), so the tests can check they are never stored. Never commit real rows.
 * Deterministic: the same files on every run. Run with `bun run --cwd packages/etl fixtures:nl`.
 *
 * The provinces and municipalities are real (CBS codes and names), their populations and centres
 * rounded.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeXlsxSheets } from "../src/lib/xlsx";

export const NL_FIXTURES = join(import.meta.dirname, "nl");

/** The fixture's municipalities: CBS code, name, province code, population, centre. */
export const NL_MUNICIPALITIES = [
	{
		code: "0363",
		name: "Amsterdam",
		province: "27",
		population: 931298,
		lon: 4.9041,
		lat: 52.3676,
	},
	{ code: "0358", name: "Aalsmeer", province: "27", population: 33317, lon: 4.7616, lat: 52.2629 },
	{
		code: "0518",
		name: "'s-Gravenhage",
		province: "28",
		population: 566221,
		lon: 4.3007,
		lat: 52.0705,
	},
	{
		code: "0599",
		name: "Rotterdam",
		province: "28",
		population: 670610,
		lon: 4.4777,
		lat: 51.9244,
	},
	{
		code: "1992",
		name: "Voorne aan Zee",
		province: "28",
		population: 71260,
		lon: 4.1308,
		lat: 51.8308,
	},
	{ code: "0344", name: "Utrecht", province: "26", population: 374238, lon: 5.1214, lat: 52.0907 },
	{ code: "0664", name: "Goes", province: "29", population: 39236, lon: 3.889, lat: 51.5045 },
	{
		code: "0935",
		name: "Maastricht",
		province: "31",
		population: 122723,
		lon: 5.6909,
		lat: 50.8514,
	},
	{
		code: "1900",
		name: "Súdwest-Fryslân",
		province: "21",
		population: 92120,
		lon: 5.5155,
		lat: 53.0233,
	},
	{
		code: "0080",
		name: "Leeuwarden",
		province: "21",
		population: 127052,
		lon: 5.7999,
		lat: 53.2012,
	},
] as const;

/** The province names CBS's table gives (`Naam_29`), by code. */
const PROVINCES: Record<string, string> = {
	"21": "Fryslân",
	"26": "Utrecht",
	"27": "Noord-Holland",
	"28": "Zuid-Holland",
	"29": "Zeeland",
	"31": "Limburg",
};

/** A pharmacy row of the register: establishment number, name, address, postcode, town. */
type PharmacyRow = {
	kvk: string;
	establishment: string;
	name: string;
	street: string;
	postcode: string;
	town: string;
};

/** The made-up pharmacist every pharmacy row names (never read). */
export const NL_PHARMACIST = {
	big: "99999999901",
	initials: "T.",
	prefix: "van",
	surname: "Testpersoon",
};

/** The pharmacies the tests look at, each with what it tests. */
export const NL_NAMED_PHARMACIES: PharmacyRow[] = [
	{
		kvk: "99000001",
		establishment: "990000000001",
		name: "Voorbeeldapotheek Centrum",
		street: "Voorbeeldstraat 12",
		postcode: "1012 AB",
		town: "AMSTERDAM",
	},
	{
		kvk: "99000001",
		establishment: "990000000002",
		name: "Voorbeeldapotheek Oost",
		street: "Proefweg 5 A",
		postcode: "1091 CD",
		town: "AMSTERDAM",
	},
	{
		kvk: "99000002",
		establishment: "990000000003",
		// The register writes the company form, which the page leaves out (#357).
		name: "Apotheek Proefhuis B.V.",
		street: "Voorbeeldplein 1",
		postcode: "1431 EF",
		town: "AALSMEER",
	},
	{
		kvk: "99000003",
		establishment: "990000000004",
		name: "Apotheek Het Voorbeeld",
		street: "Proefkade 30 -32",
		postcode: "2511 GH",
		town: "DEN HAAG",
	},
	{
		kvk: "99000004",
		establishment: "990000000005",
		name: "Voorbeeldapotheek Maas",
		street: "Proeflaan 7",
		postcode: "3011 JK",
		town: "ROTTERDAM",
	},
	{
		kvk: "99000005",
		establishment: "990000000006",
		name: "Apotheek De Proefpolder",
		street: "Voorbeeldsingel 3",
		postcode: "3221 LM",
		town: "HELLEVOETSLUIS",
	},
	{
		kvk: "99000006",
		establishment: "990000000007",
		name: "Voorbeeldapotheek Domplein",
		street: "Proefgracht 18",
		postcode: "3511 NP",
		town: "UTRECHT",
	},
	{
		kvk: "99000007",
		establishment: "990000000008",
		name: "Apotheek Voorbeeld Goes",
		street: "Proefstraat 9",
		postcode: "4461 RS",
		town: "GOES",
	},
	{
		kvk: "99000008",
		establishment: "990000000009",
		name: "Apotheek Proef Maastricht",
		street: "Voorbeeldmarkt 2",
		postcode: "6211 TV",
		town: "MAASTRICHT",
	},
	{
		kvk: "99000009",
		establishment: "990000000010",
		name: "Apotheek It Foarbyld",
		street: "Proefdyk 4",
		postcode: "8601 WX",
		town: "SNEEK",
	},
	{
		kvk: "99000010",
		establishment: "990000000011",
		name: "Voorbeeldapotheek Leeuwarden",
		street: "Proefsingel 21",
		postcode: "8911 YZ",
		town: "LEEUWARDEN",
	},
	// A hospital pharmacy the register lists without an establishment number: a derived key.
	{
		kvk: "",
		establishment: "",
		name: "Ziekenhuisapotheek Voorbeeld Ziekenhuis",
		street: "Proefziekenhuislaan 1",
		postcode: "3584 AB",
		town: "UTRECHT",
	},
	// An address the BAG does not know: located at its postcode's centre.
	{
		kvk: "99000011",
		establishment: "990000000012",
		name: "Apotheek Nieuwbouw Proef",
		street: "Nieuwe Proefstraat 99",
		postcode: "3011 KL",
		town: "ROTTERDAM",
	},
];

/** Where the filler pharmacies are: a postcode of the fixture and its town in the register. */
const FILLER_STREETS: readonly (readonly [string, string, string])[] = [
	["1012 AB", "AMSTERDAM", "Voorbeeldstraat"],
	["1091 CD", "AMSTERDAM", "Proefweg"],
	["2511 GH", "DEN HAAG", "Proefkade"],
	["3011 JK", "ROTTERDAM", "Proeflaan"],
	["3511 NP", "UTRECHT", "Proefgracht"],
	["6211 TV", "MAASTRICHT", "Voorbeeldmarkt"],
	["8911 YZ", "LEEUWARDEN", "Proefsingel"],
];

/**
 * Pharmacies enough for the register's floor (`NL_LIMITS`, 100 rows): made up like the others,
 * numbered from `990000000101`, each at a house number of its own on a fixture street.
 */
function fillerPharmacies(): PharmacyRow[] {
	return Array.from({ length: 100 }, (_, index) => {
		const [postcode, town, street] = FILLER_STREETS[index % FILLER_STREETS.length] ?? [];
		return {
			kvk: String(99001000 + index),
			establishment: String(990000000101 + index),
			name: `Proefapotheek ${index + 1}`,
			street: `${street} ${200 + index}`,
			postcode: postcode ?? "1012 AB",
			town: town ?? "AMSTERDAM",
		};
	});
}

/** Every pharmacy of the fixture register. */
export const NL_PHARMACIES: PharmacyRow[] = [...NL_NAMED_PHARMACIES, ...fillerPharmacies()];

/** A pharmacy on Bonaire: no Dutch postcode, outside the market. */
const CARIBBEAN: PharmacyRow = {
	kvk: "99000099",
	establishment: "990000000099",
	name: "Botika Voorbeeld",
	street: "Kaya Proef 1",
	postcode: "",
	town: "KRALENDIJK",
};

const CSV_HEADER = [
	"KvKnr",
	"Vestigingsnummer",
	"Officiëlenaam",
	"Bezoekadres",
	"Postcode",
	"Plaats",
	"BIGregistratienr",
	"Vrl",
	"Tussenvg.",
	"Achternaam",
];

/** The register's CSV: a row per pharmacy, the blank rows the register leaves between some. */
export function pharmaciesCsv(rows: readonly PharmacyRow[] = NL_PHARMACIES): string {
	const line = (row: PharmacyRow) =>
		[
			row.kvk,
			row.establishment,
			row.name,
			// The register writes a space after the number of most addresses.
			`${row.street} `,
			row.postcode,
			row.town,
			NL_PHARMACIST.big,
			NL_PHARMACIST.initials,
			NL_PHARMACIST.prefix,
			NL_PHARMACIST.surname,
		].join(";");
	const blank = ";;;  ;;;;;;";
	const lines = [CSV_HEADER.join(";")];
	rows.forEach((row, index) => {
		lines.push(line(row));
		if (index === 2) lines.push(blank);
	});
	lines.push(line(CARIBBEAN));
	return `﻿${lines.join("\r\n")}\r\n`;
}

/** A hospital location of RIVM's list. */
type HospitalRow = {
	locnr: string;
	org: string;
	name: string;
	organisation: string;
	street: string;
	number: string;
	postcode: string;
	town: string;
	type: string;
};

export const NL_HOSPITALS: HospitalRow[] = [
	{
		locnr: "990101",
		org: "990101",
		name: "Voorbeeld Ziekenhuis Utrecht",
		organisation: "Voorbeeld Ziekenhuis",
		street: "Proefziekenhuislaan",
		number: "1",
		postcode: "3584 AB",
		town: "Utrecht",
		type: "Academisch ziekenhuis",
	},
	{
		locnr: "990102",
		org: "990101",
		name: "Voorbeeld Ziekenhuis Polikliniek Goes",
		organisation: "Voorbeeld Ziekenhuis",
		street: "Proefstraat",
		number: "2-4",
		postcode: "4461RS",
		town: "Goes",
		type: "Buitenpolikliniek",
	},
	{
		locnr: "990201",
		org: "990201",
		name: "Proef Medisch Centrum Amsterdam",
		organisation: "Proef Medisch Centrum",
		street: "Voorbeeldboulevard",
		number: "100",
		postcode: "1091 CD",
		town: "Amsterdam",
		type: "Algemeen ziekenhuis",
	},
	{
		locnr: "990202",
		org: "990201",
		name: "Proef Kinderziekenhuis",
		organisation: "Proef Medisch Centrum",
		street: "Proefplein",
		number: "8",
		postcode: "2511 GH",
		town: "'s-Gravenhage",
		type: "Kinderziekenhuis",
	},
	{
		locnr: "990301",
		org: "990301",
		name: "Voorbeeld Gasthuis Sneek",
		organisation: "Voorbeeld Gasthuis",
		street: "Proefdyk",
		number: "40",
		postcode: "8601 WX",
		town: "Sneek",
		type: "Algemeen ziekenhuis",
	},
];

/** RIVM's workbook: its explanation sheet, then the locations. */
export function hospitalsXlsx(rows: readonly HospitalRow[] = NL_HOSPITALS): Buffer {
	const header = [
		"Locnr",
		"Organisatienummer",
		"Naam",
		"Organisatie",
		"Straat",
		"Nummer",
		"Postcode",
		"PC6",
		"Plaats",
		"Bron",
		"Organisatiesoort",
		"Type",
	];
	return writeXlsxSheets(
		[
			{
				name: "Toelichting",
				rows: [
					["", "Toelichting"],
					[
						"",
						"Informatie uit VZinfo.nl is vrij te gebruiken mits duidelijk wordt verwezen naar VZinfo.nl.",
					],
					["", "Peildatum: maart 2026"],
					["Locnr", "Ziekenhuisnummer uit de database van het RIVM"],
				],
			},
			{
				name: "Ziekenhuislocaties 2026",
				rows: [
					header,
					...rows.map((row) => [
						row.locnr,
						row.org,
						row.name,
						row.organisation,
						row.street,
						row.number,
						row.postcode,
						row.postcode.replace(/\s/g, ""),
						row.town,
						"RIVM",
						"Ziekenhuis",
						row.type,
					]),
				],
			},
		],
		{ deflate: true },
	);
}

/** A GP out-of-hours post of RIVM's map: its number, name, town and point (RD New, metres). */
type PostRow = { id: string; name: string; town: string; x: number; y: number };

/** RIVM's posts, each with what it tests. */
export const NL_POSTS: PostRow[] = [
	// Placed by the BAG address nearest its point (the academic hospital's), at its own point.
	{ id: "9901", name: "Voorbeeld Huisartsenpost Utrecht", town: "Utrecht", x: 140833, y: 455379 },
	// A bare town (printed "Huisartsenpost Sneek"); Sneek is no municipality: the BAG tells it.
	{ id: "9902", name: "Sneek", town: "Sneek", x: 173501, y: 560767 },
	// A hospital site's name (printed "Huisartsenpost Proefplein"), RIVM's town without apostrophe.
	{ id: "9903", name: "Locatie Proefplein", town: "s-Gravenhage", x: 81741, y: 455064 },
	// The same name as a hospital of RIVM's other list, at its door: the same place, no page.
	{ id: "9904", name: "Proef Medisch Centrum Amsterdam", town: "Amsterdam", x: 123514, y: 485778 },
	// No BAG address within a kilometre: placed by its town, at the municipality's centre.
	{ id: "9905", name: "Huisartsen Spoedpost Maastricht", town: "Maastricht", x: 178428, y: 320074 },
];

/**
 * The file the import keeps of RIVM's map: its configuration's title and reference month, its
 * table (semicolons, the 2025 header) and its points (a GeoJSON in RD New), as
 * `fetchOutOfHoursPosts` writes it.
 */
export function postsJson(rows: readonly PostRow[] = NL_POSTS): string {
	const base = "https://cstm.rivm.nl/vzinfo/custom-vzinfo-data/maps";
	const table = [
		"id;Naam;Indicator;Waarde;Plaats",
		...rows.map(
			(row) => `${row.id};${row.name};Samenwerking;HAP alle ANW-uren plus SEH 24/7;${row.town}`,
		),
	].join("\n");
	return `${JSON.stringify({
		urls: {
			config: `${base}/maps/locaties-huisartsenposten-2025/config.json`,
			table: `${base}/maps/locaties-huisartsenposten-2025/klik_hap_2025.csv`,
			points: `${base}/locationfiles/hap103_2024.json`,
		},
		title: "Locaties huisartsenspoedposten 2025",
		subtitle: "Peildatum december 2025",
		changed: "20251208-1900",
		table: `${table}\n`,
		points: {
			type: "FeatureCollection",
			name: "hap_2024",
			features: rows.map((row) => ({
				type: "Feature",
				properties: { id: Number(row.id), FirstOfavg: row.x, FirstOfa_1: row.y },
				geometry: { type: "Point", coordinates: [row.x, row.y] },
			})),
		},
		pointKey: "id",
	})}\n`;
}

/** Where each fixture postcode lies: its municipality, town and a point near the centre. */
const POSTCODES: Record<string, { municipality: string; town: string; lon: number; lat: number }> =
	{
		"1012AB": { municipality: "0363", town: "Amsterdam", lon: 4.8932, lat: 52.3731 },
		"1091CD": { municipality: "0363", town: "Amsterdam", lon: 4.9152, lat: 52.3589 },
		"1431EF": { municipality: "0358", town: "Aalsmeer", lon: 4.7524, lat: 52.2661 },
		"2511GH": { municipality: "0518", town: "'s-Gravenhage", lon: 4.3175, lat: 52.0786 },
		"3011JK": { municipality: "0599", town: "Rotterdam", lon: 4.4848, lat: 51.9203 },
		"3011KL": { municipality: "0599", town: "Rotterdam", lon: 4.4861, lat: 51.9212 },
		"3221LM": { municipality: "1992", town: "Hellevoetsluis", lon: 4.1305, lat: 51.8302 },
		"3511NP": { municipality: "0344", town: "Utrecht", lon: 5.1212, lat: 52.0912 },
		"3584AB": { municipality: "0344", town: "Utrecht", lon: 5.1798, lat: 52.0861 },
		"4461RS": { municipality: "0664", town: "Goes", lon: 3.8892, lat: 51.5041 },
		"6211TV": { municipality: "0935", town: "Maastricht", lon: 5.6905, lat: 50.8511 },
		"8601WX": { municipality: "1900", town: "Sneek", lon: 5.6588, lat: 53.0331 },
		"8911YZ": { municipality: "0080", town: "Leeuwarden", lon: 5.7963, lat: 53.2011 },
	};

/** The location server's answers: every address but one, and every postcode. */
export function pdokJson(): string {
	const docs: object[] = [];
	const addresses = [
		...NL_PHARMACIES.map((row) => ({ postcode: row.postcode, street: row.street })),
		...NL_HOSPITALS.map((row) => ({
			postcode: row.postcode,
			street: `${row.street} ${row.number}`,
		})),
	];
	const seen = new Set<string>();
	for (const { postcode, street } of addresses) {
		const compact = postcode.replace(/\s/g, "");
		const number = Number(/\s(\d+)/.exec(street)?.[1]);
		const at = POSTCODES[compact];
		// Nieuwe Proefstraat 99 is not in the BAG yet: its postcode answers alone.
		if (!at || street.startsWith("Nieuwe Proefstraat") || seen.has(`${compact}:${number}`))
			continue;
		seen.add(`${compact}:${number}`);
		docs.push({
			type: "adres",
			postcode: compact,
			huisnummer: number,
			centroide_ll: `POINT(${(at.lon + number * 0.0001).toFixed(6)} ${at.lat.toFixed(6)})`,
			gemeentecode: at.municipality,
			woonplaatsnaam: at.town,
		});
	}
	for (const [compact, at] of Object.entries(POSTCODES)) {
		docs.push({
			type: "postcode",
			postcode: compact,
			centroide_ll: `POINT(${at.lon.toFixed(6)} ${at.lat.toFixed(6)})`,
			gemeentecode: at.municipality,
			woonplaatsnaam: at.town,
		});
	}
	return `${JSON.stringify(docs, null, "\t")}\n`;
}

/** CBS's table of areas, as StatLine's OData API answers it (names padded, as CBS pads them). */
export function cbsJson(): string {
	const pad = (value: string, width: number) => value.padEnd(width, " ");
	return `${JSON.stringify(
		{
			"odata.metadata":
				"https://opendata.cbs.nl/ODataApi/OData/86247NED/$metadata#Cbs.OData.WebAPI.TypedDataSet",
			value: NL_MUNICIPALITIES.map((unit, index) => ({
				ID: index,
				RegioS: pad(`GM${unit.code}`, 10),
				Naam_2: pad(unit.name, 50),
				Code_28: pad(`PV${unit.province}`, 10),
				Naam_29: pad(PROVINCES[unit.province] ?? "", 50),
				Inwonertal_56: unit.population,
			})),
		},
		null,
		"\t",
	)}\n`;
}

/** The location server's municipalities (`type:gemeente`), with their centres. */
export function municipalitiesJson(): string {
	return `${JSON.stringify(
		NL_MUNICIPALITIES.map((unit) => ({
			gemeentecode: unit.code,
			gemeentenaam: unit.name,
			centroide_ll: `POINT(${unit.lon} ${unit.lat})`,
		})),
		null,
		"\t",
	)}\n`;
}

export function writeNlFixtures(dir: string) {
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "apothekersregister.csv"), pharmaciesCsv());
	writeFileSync(join(dir, "ziekenhuislocaties.xlsx"), hospitalsXlsx());
	writeFileSync(join(dir, "huisartsenposten.json"), postsJson());
	writeFileSync(join(dir, "pdok.json"), pdokJson());
	writeFileSync(join(dir, "cbs-gebieden.json"), cbsJson());
	writeFileSync(join(dir, "pdok-gemeenten.json"), municipalitiesJson());
}

if (import.meta.main) {
	writeNlFixtures(NL_FIXTURES);
	console.log(`Wrote the synthetic Dutch fixtures to ${NL_FIXTURES}`);
}
