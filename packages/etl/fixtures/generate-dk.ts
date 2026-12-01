/**
 * Generates the SYNTHETIC fixtures in `fixtures/dk/`: the Danish Medicines Agency's page on
 * pharmacies (`lmst-apoteker.html`, which links and dates the list), its list of the units that
 * dispense prescriptions (`lmst-receptekspederende-enheder.xlsx`, one worksheet "Rapport 1" with
 * the agency's header row), and GeoNames' Danish extract and postal codes that
 * `etl:places --country dk` reads (`dk-geonames.txt`, `dk-postcodes.txt`, `dk-places-state.json`).
 *
 * Every pharmacy and street is made up: names say they are examples ("Eksempel", "Prøve"),
 * pharmacy numbers are of a range of their own (9001 and up), streets are invented. Some rows are
 * what the import must skip (an online-only pharmacy) or tell apart (a branch, a pharmacy under an
 * additional licence). Never commit real rows. Deterministic: the same files on every run. Run with
 * `bun run --cwd packages/etl fixtures:dk`.
 *
 * The regions, ten municipalities, a few localities and postcodes are GeoNames' public names,
 * codes and points (CC BY 4.0).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeXlsxSheets } from "../src/lib/xlsx";

export const DK_FIXTURES = join(import.meta.dirname, "dk");

/** The day the fixtures' places are said to be read. */
export const DK_FIXTURE_PLACES_DATE = "2026-11-30";

/** The edition the fixture page links. */
export const DK_FIXTURE_LIST_DATE = "2026-10-01";

/** GeoNames' first-level divisions: id, name, latitude, longitude, code. */
const REGIONS: [string, string, number, number, string][] = [
	["6418538", "Region Hovedstaden", 55.83333, 12.33333, "17"],
	["6418539", "Region Midtjylland", 56.16667, 9.5, "18"],
	["6418540", "North Denmark Region", 57, 9.66667, "19"],
	["6418541", "Region Sjælland", 55.41667, 11.83333, "20"],
	["6418542", "Region Syddanmark", 55.37911, 10.345, "21"],
];

/** GeoNames' second-level divisions: id, name, latitude, longitude, region, code, population. */
const MUNICIPALITIES: [string, string, number, number, string, string, number][] = [
	["2618424", "København", 55.6711, 12.56529, "17", "101", 673575],
	["2621941", "Frederiksberg Kommune", 55.67856, 12.52216, "17", "147", 106150],
	["2621514", "Gentofte Kommune", 55.75, 12.55, "17", "157", 75106],
	["2618557", "Køge Kommune", 55.45668, 12.07332, "20", "259", 63962],
	["2615872", "Odense Kommune", 55.3957, 10.37761, "21", "461", 213168],
	["6543925", "Esbjerg Kommune", 55.46893, 8.46222, "21", "561", 114947],
	["2618525", "Kolding Kommune", 55.45006, 9.45807, "21", "621", 96214],
	["2624647", "Aarhus Kommune", 56.16317, 10.16897, "18", "751", 378361],
	["2610315", "Viborg Kommune", 56.45, 9.36667, "18", "791", 97874],
	["6543934", "Ålborg Kommune", 57, 9.95, "19", "851", 226033],
];

/** GeoNames' populated places: id, name, latitude, longitude, region, municipality, population. */
const LOCALITIES: [string, string, number, number, string, string, number][] = [
	["2620516", "Hellerup", 55.73204, 12.57093, "17", "157", 18781],
	["2620819", "Hammershøj", 56.50019, 9.74976, "18", "791", 0],
	["2624019", "Bjerringbro", 56.37797, 9.66065, "18", "791", 7407],
	["2610310", "Viby", 56.12259, 10.15145, "18", "751", 31756],
	["2614813", "Ribe", 55.33051, 8.76966, "21", "561", 8403],
	["2623183", "Christiansfeld", 55.35817, 9.48701, "21", "621", 2977],
];

/** GeoNames' postal codes: postcode, postal district, region, municipality, latitude, longitude. */
const POSTCODES: [string, string, string, string, number, number][] = [
	["1050", "København K", "17", "101", 55.6806, 12.5857],
	["1550", "København V", "17", "101", 55.6761, 12.5695],
	["2100", "København Ø", "17", "101", 55.7072, 12.572],
	["2200", "København N", "17", "101", 55.6948, 12.5503],
	["2300", "København S", "17", "101", 55.6511, 12.603],
	["2500", "Valby", "17", "101", 55.661, 12.5006],
	["1800", "Frederiksberg C", "17", "147", 55.6707, 12.5345],
	["2000", "Frederiksberg", "17", "147", 55.6825, 12.5179],
	["2820", "Gentofte", "17", "157", 55.751, 12.5302],
	["2900", "Hellerup", "17", "157", 55.7344, 12.5601],
	["2920", "Charlottenlund", "17", "157", 55.7582, 12.573],
	["4600", "Køge", "20", "259", 55.4624, 12.1696],
	["4681", "Herfølge", "20", "259", 55.4109, 12.1414],
	["5000", "Odense C", "21", "461", 55.4028, 10.392],
	["5200", "Odense V", "21", "461", 55.3953, 10.3289],
	["5230", "Odense M", "21", "461", 55.381, 10.4017],
	["6700", "Esbjerg", "21", "561", 55.4732, 8.4592],
	["6705", "Esbjerg Ø", "21", "561", 55.4886, 8.4965],
	["6760", "Ribe", "21", "561", 55.3209, 8.7714],
	["6000", "Kolding", "21", "621", 55.4924, 9.4798],
	["6070", "Christiansfeld", "21", "621", 55.3609, 9.4699],
	["8000", "Aarhus C", "18", "751", 56.1535, 10.2034],
	["8200", "Aarhus N", "18", "751", 56.1888, 10.1901],
	["8260", "Viby J", "18", "751", 56.1284, 10.1421],
	["8270", "Højbjerg", "18", "751", 56.1119, 10.1907],
	["8800", "Viborg", "18", "791", 56.4451, 9.3909],
	["8830", "Tjele", "18", "791", 56.502, 9.6119],
	["8850", "Bjerringbro", "18", "791", 56.379, 9.6515],
	["9000", "Aalborg", "19", "851", 57.0394, 9.9135],
	["9200", "Aalborg SV", "19", "851", 57.0116, 9.8702],
	["9400", "Nørresundby", "19", "851", 57.0698, 9.9249],
];

/** The town the list writes after a postcode: the agency's spelling, not always GeoNames'. */
const LIST_TOWNS: Readonly<Record<string, string>> = {
	"8000": "Århus C",
	"8200": "Århus N",
	"8260": "Viby Jylland",
};

const STREETS = [
	"Eksempelvej",
	"Prøvegade",
	"Testallé",
	"Fiktivstræde",
	"Opdigtet Torv",
	"Skabelonvej",
	"Modelgade",
];

const NAMES = [
	"Eksempel",
	"Prøve",
	"Svane Eksempel",
	"Løve Prøve",
	"Hjorte Eksempel",
	"Ørne Prøve",
];

const HEADER = [
	"",
	"Apoteksnummer (apoteksenhed)",
	"Filialnummer (apoteksenhed)",
	"Virksomhedsnavn",
	"Adresselinje 1",
	"Postnummer",
	"By",
	"Enhedsrolle Navn",
];

/** A district's own name, without the letters the post adds (`Odense C` → `Odense`). */
const townOf = (district: string) => district.replace(/\s+(?:C|K|N|S|V|Ø|M|J|SV|NV|SØ)$/u, "");

/**
 * The list's rows: 340 units over the fixture's postcodes, one pharmacy (or one under an
 * additional licence) then up to two branches, and an online-only pharmacy the import leaves out.
 */
export function listRows(): string[][] {
	const rows: string[][] = [];
	let number = 9001;
	let index = 0;
	while (rows.length < 340) {
		const [postcode, district] = POSTCODES[index % POSTCODES.length] ?? ["8800", "Viborg"];
		const town = LIST_TOWNS[postcode] ?? district;
		const name = `${townOf(district)} ${NAMES[index % NAMES.length]} Apotek`;
		const street = (offset: number) =>
			`${STREETS[(index + offset) % STREETS.length]} ${((index * 7 + offset) % 120) + 1}`;
		const role = index % 4 === 3 ? "Apotek-tillægsbevilling" : "Apotek";
		rows.push(["", String(number), "", name, street(0), postcode, town, role]);
		const branches = index % 3;
		for (let branch = 1; branch <= branches; branch++) {
			const [branchPostcode, branchDistrict] = POSTCODES[
				(index + branch * 5) % POSTCODES.length
			] ?? [postcode, district];
			const branchRole =
				index === 5 && branch === 1
					? "Påbudt filial under tilskudsnedtrapning"
					: index % 5 === 0
						? "Filial"
						: "Filial frivillig";
			rows.push([
				"",
				String(number),
				String(branch),
				`${townOf(branchDistrict)} ${NAMES[(index + branch) % NAMES.length]} Apotek filial`,
				street(branch),
				branchPostcode,
				LIST_TOWNS[branchPostcode] ?? branchDistrict,
				branchRole,
			]);
		}
		number++;
		index++;
	}
	// An online-only pharmacy: no counter, left out and counted.
	rows.push([
		"",
		String(number),
		"",
		"Eksempel Internetapotek",
		"Lagervej 1",
		"5230",
		"Odense M",
		"Internet-apotek",
	]);
	return rows;
}

/** The agency's page, reduced to the paragraph that links the list. */
export function pageHtml(): string {
	return `<!DOCTYPE html>
<html lang="da"><head><meta charset="utf-8"><title>Apoteker</title></head>
<body>
<h1>Apoteker</h1>
<p>Der er i alt 220 apoteker og 324 filialer (eksempel).</p>
<p><a href="~/media/FIXTURE0000000000000000000000000.ashx" target="_blank">Liste over receptekspederende enheder pr. 1. oktober 2026.</a>&nbsp;</p>
<p>En lang r&aelig;kke apoteker har desuden onlinesalg af l&aelig;gemidler.</p>
</body></html>
`;
}

function geonamesLine(
	id: string,
	name: string,
	latitude: number,
	longitude: number,
	featureClass: string,
	featureCode: string,
	admin1: string,
	admin2: string,
	population: number,
): string {
	return [
		id,
		name,
		name,
		"",
		latitude,
		longitude,
		featureClass,
		featureCode,
		"DK",
		"",
		admin1,
		admin2,
		"",
		"",
		population,
		"",
		"10",
		"Europe/Copenhagen",
		"2026-11-01",
	].join("\t");
}

function geonamesExtract(): string {
	return `${[
		...REGIONS.map(([id, name, lat, lon, code]) =>
			geonamesLine(id, name, lat, lon, "A", "ADM1", code, "", 0),
		),
		...MUNICIPALITIES.map(([id, name, lat, lon, region, code, population]) =>
			geonamesLine(id, name, lat, lon, "A", "ADM2", region, code, population),
		),
		...LOCALITIES.map(([id, name, lat, lon, region, code, population]) =>
			geonamesLine(id, name, lat, lon, "P", "PPL", region, code, population),
		),
	].join("\n")}\n`;
}

function postcodesFile(): string {
	const regionName = Object.fromEntries(REGIONS.map(([, name, , , code]) => [code, name]));
	const municipalityName = Object.fromEntries(
		MUNICIPALITIES.map(([, name, , , , code]) => [code, name]),
	);
	return `${POSTCODES.map(([postcode, district, region, municipality, lat, lon]) =>
		[
			"DK",
			postcode,
			district,
			regionName[region],
			region,
			municipalityName[municipality],
			municipality,
			"",
			"",
			lat,
			lon,
			"6",
		].join("\t"),
	).join("\n")}\n`;
}

/** Writes the fixture's files into `dir`, the list's rows given (all of them by default). */
export function writeDkFixtures(dir: string, rows: string[][] = listRows()) {
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "lmst-apoteker.html"), pageHtml());
	writeFileSync(
		join(dir, "lmst-receptekspederende-enheder.xlsx"),
		writeXlsxSheets([{ name: "Rapport 1", rows: [[], HEADER, ...rows] }]),
	);
	writeFileSync(join(dir, "dk-geonames.txt"), geonamesExtract());
	writeFileSync(join(dir, "dk-postcodes.txt"), postcodesFile());
	writeFileSync(join(dir, "dk-places-state.json"), `{ "date": "${DK_FIXTURE_PLACES_DATE}" }\n`);
}

if (import.meta.main) {
	writeDkFixtures(DK_FIXTURES);
	console.log(`Wrote the Danish fixtures to ${DK_FIXTURES}`);
}
