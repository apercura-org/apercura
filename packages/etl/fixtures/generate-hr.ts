/**
 * Generates the SYNTHETIC fixtures in `fixtures/hr/`: the health insurer's four workbooks of
 * contracted doctors (family medicine, pre-school children, women's health, dentistry) in the
 * exact layout HZZO publishes, the insurer's page that links them, and GeoNames' Croatian
 * extract and postal codes, filled with fictitious doctors and practices.
 *
 * Every person and practice is made up: family names are made-up words (Primjer, Uzorak,
 * Ogledni…, "example" and "sample" in Croatian), doctor codes start with 555 and institution codes
 * with 555000, streets are invented ("Primjerna ulica"). The insured-person counts, the premises'
 * status and the ownership are filled with placeholders: the import never reads them. Never
 * commit real rows. Run with `bun run --cwd packages/etl fixtures:hr`.
 *
 * The counties, towns, municipalities and Zagreb's districts are GeoNames' public names, codes
 * and points; the settlements are their seats and a few villages.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type ShpRing, writeDbf, writeShpPolygons } from "../src/lib/shapefile";
import { HTRS96_TM, laeaEuropeToLonLat, transverseMercatorToLonLat } from "../src/lib/utm";
import { writeXls, type XlsCell } from "../src/lib/xls";
import { writeXlsx, writeXlsxSheets } from "../src/lib/xlsx";
import { writeStoredZip } from "../src/lib/zip";

export const HR_FIXTURES = join(import.meta.dirname, "hr");

/** The day the fixtures' places are said to be read. */
export const HR_FIXTURE_PLACES_DATE = "2026-11-20";

/**
 * GeoNames' second-level divisions used: code, name as GeoNames writes it, first-level code
 * (FIPS), latitude, longitude. One at least in each county, three of Zagreb's districts.
 */
export const HR_FIXTURE_COMMUNES: [string, string, string, number, number][] = [
	["3203981", "Grad Bjelovar", "01", 45.90172, 16.84522],
	["3199514", "Grad Grubišno Polje", "01", 45.7, 17.16667],
	["3190585", "Grad Slavonski Brod", "02", 45.16267, 18.03062],
	["7577034", "Grad Dubrovnik", "03", 42.64861, 18.09397],
	["3192222", "Grad Pula", "04", 44.86667, 13.86667],
	["11054822", "Umag-Umago", "04", 45.43462, 13.52589],
	["3198257", "Grad Karlovac", "05", 45.5, 15.53333],
	["3197726", "Grad Koprivnica", "06", 46.16667, 16.83333],
	["3197366", "Grad Krapina", "07", 46.15968, 15.87258],
	["11049286", "Gospić", "08", 44.54652, 15.37266],
	["3202887", "Grad Čakovec", "09", 46.38583, 16.43333],
	["3193934", "Grad Osijek", "10", 45.58333, 18.66667],
	["3190588", "Grad Požega", "11", 45.33333, 17.66667],
	["3191647", "Grad Rijeka", "12", 45.32693, 14.43758],
	["3190938", "Grad Šibenik", "13", 43.73576, 15.89602],
	["3190812", "Grad Sisak", "14", 45.5, 16.36667],
	["3190259", "Grad Split", "15", 43.511, 16.439],
	["3188382", "Grad Varaždin", "16", 46.30354, 16.33444],
	["3187693", "Grad Virovitica", "17", 45.83167, 17.38483],
	["3187046", "Grad Vukovar", "18", 45.33333, 19],
	["11055010", "Zadar", "19", 44.12172, 15.23018],
	["3188243", "Grad Velika Gorica", "20", 45.7, 16.08333],
	["8531816", "Donji grad", "21", 45.80834, 15.96949],
	["8531826", "Trešnjevka – sjever", "21", 45.79787, 15.93696],
	["8531825", "Novi Zagreb - zapad", "21", 45.7783, 15.95901],
];

/**
 * Populated places beyond the communes' seats: name, first-level code, second-level code (empty:
 * GeoNames gives none), latitude, longitude, population. Veliki Zdenci is a village of Grubišno
 * Polje; Zagreb, the capital, has no second-level code (its districts have).
 */
export const HR_FIXTURE_SETTLEMENTS: [string, string, string, number, number, number][] = [
	["Veliki Zdenci", "01", "3199514", 45.65, 17.11667, 1609],
	["Zagreb", "21", "", 45.81444, 15.97798, 698966],
	["Stobreč", "15", "3190259", 43.50389, 16.52611, 6000],
];

/** Postal codes: code, settlement, first-level code, its town or municipality, latitude, longitude. */
export const HR_FIXTURE_POSTCODES: [string, string, string, string, number, number][] = [
	["43000", "Bjelovar", "01", "Bjelovar", 45.8986, 16.8423],
	["43290", "Grubišno Polje", "01", "Grubišno Polje", 45.7, 17.1667],
	// GeoNames gives a village the head office its own post office reports to (Josipdol 47300,
	// Ogulin's, for 47303): the register's addresses give Veliki Zdenci its own, 43293 (#350).
	["43290", "Veliki Zdenci", "01", "Grubišno Polje", 45.65, 17.1167],
	["21000", "Split", "15", "Split", 43.5089, 16.4392],
	["10000", "Zagreb", "21", "Zagreb", 45.8144, 15.978],
	["10010", "Zagreb", "21", "Zagreb", 45.7833, 15.9667],
	["51000", "Rijeka", "12", "Rijeka", 45.3431, 14.4092],
	// A village GeoNames' extract lacks: added from the postal file, in its municipality.
	["43282", "Primjerno Selo", "01", "Grubišno Polje", 45.72, 17.2],
];

/** A line of GeoNames' extract (19 tab-separated fields). */
function geonamesLine(
	id: string,
	name: string,
	featureClass: "A" | "P",
	code: string,
	admin1: string,
	admin2: string,
	latitude: number,
	longitude: number,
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
		code,
		"HR",
		"",
		admin1,
		admin2,
		"",
		"",
		population,
		"",
		"100",
		"Europe/Zagreb",
		"2026-01-01",
	].join("\t");
}

/** GeoNames' extract: the communes, their seats, the other settlements. */
export function geonamesExtract(): string {
	const lines: string[] = [];
	for (const [code, name, admin1, latitude, longitude] of HR_FIXTURE_COMMUNES) {
		lines.push(geonamesLine(code, name, "A", "ADM2", admin1, code, latitude, longitude, 0));
		const seat = name.replace(/^Grad /, "").replace(/-Umago$/, "");
		if (admin1 !== "21") {
			lines.push(
				geonamesLine(`9${code}`, seat, "P", "PPLA2", admin1, code, latitude, longitude, 20_000),
			);
		}
	}
	for (const [index, [name, admin1, admin2, latitude, longitude, population]] of [
		...HR_FIXTURE_SETTLEMENTS.entries(),
	]) {
		lines.push(
			geonamesLine(
				`8${index}`,
				name,
				"P",
				admin2 ? "PPL" : "PPLC",
				admin1,
				admin2,
				latitude,
				longitude,
				population,
			),
		);
	}
	return `${lines.join("\n")}\n`;
}

/** GeoNames' postal codes (12 tab-separated fields). */
export function postcodesFile(): string {
	return `${HR_FIXTURE_POSTCODES.map(([code, name, admin1, municipality, latitude, longitude]) =>
		["HR", code, name, "Županija", admin1, "", "", municipality, "", latitude, longitude, "4"].join(
			"\t",
		),
	).join("\n")}\n`;
}

/**
 * Three of Zagreb's districts as the city's shapefile names them, each a box of longitudes and
 * latitudes (`[west, south, east, north]`) around its GeoNames point: invented outlines.
 */
export const HR_FIXTURE_DISTRICTS: [string, [number, number, number, number]][] = [
	["Donji grad", [15.96, 45.8, 15.99, 45.82]],
	["Trešnjevka - sjever", [15.92, 45.79, 15.96, 45.8]],
	["Novi Zagreb - zapad", [15.92, 45.76, 15.99, 45.79]],
];

/**
 * The register's invented addresses: settlement, street, house numbers, longitude, latitude,
 * post office. Primjerna ulica crosses from Donji grad (1–10) into Trešnjevka – sjever (11–20);
 * Uzorna cesta and Ulica Ivana Uzorka lie in one district each; "Avenija Velika Gorica" is a
 * Zagreb street named after a town of Zagreb County, whose own street is Zagrebačka ulica.
 * Veliki Zdenci's addresses are its own post office's, 43293, but one filed under Grubišno
 * Polje's, 43290: too few to make it the village's (#350).
 */
export const HR_FIXTURE_ADDRESSES: [string, string, number[], number, number, string][] = [
	["Zagreb", "Primjerna ulica", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 15.975, 45.81, "10000"],
	["Zagreb", "Primjerna ulica", [11, 12, 13, 14, 15, 16, 17, 18, 19, 20], 15.94, 45.795, "10110"],
	["Zagreb", "Uzorna cesta", [1, 2, 3, 4, 5, 6], 15.95, 45.775, "10020"],
	["Zagreb", "Ulica Ivana Uzorka", [1, 2, 3, 4], 15.97, 45.815, "10000"],
	["Zagreb", "Avenija Velika Gorica", [1, 3, 5, 7], 15.93, 45.795, "10110"],
	["Velika Gorica", "Zagrebačka ulica", [1, 2, 3], 16.08333, 45.7, "10410"],
	[
		"Veliki Zdenci",
		"Ogledna ulica",
		Array.from({ length: 24 }, (_, index) => index + 1),
		17.11667,
		45.65,
		"43293",
	],
	["Veliki Zdenci", "Ogledna ulica", [25], 17.11667, 45.65, "43290"],
];

/** Projected coordinates of a point: `toLonLat` inverted by Newton's method (fixtures only). */
function project(
	toLonLat: (x: number, y: number) => { longitude: number; latitude: number },
	longitude: number,
	latitude: number,
	start: [number, number],
): [number, number] {
	let [x, y] = start;
	for (let step = 0; step < 20; step++) {
		const at = toLonLat(x, y);
		const dx = toLonLat(x + 1, y);
		const dy = toLonLat(x, y + 1);
		const a = dx.longitude - at.longitude;
		const b = dy.longitude - at.longitude;
		const c = dx.latitude - at.latitude;
		const d = dy.latitude - at.latitude;
		const errorLon = longitude - at.longitude;
		const errorLat = latitude - at.latitude;
		const det = a * d - b * c;
		x += (d * errorLon - b * errorLat) / det;
		y += (a * errorLat - c * errorLon) / det;
	}
	return [x, y];
}

/** Windows-1250, the code page of the city's shapefile, for the letters its names use. */
const windows1250 = (text: string) =>
	Buffer.from(
		[...text].map(
			(letter) =>
				({
					Š: 0x8a,
					š: 0x9a,
					Ž: 0x8e,
					ž: 0x9e,
					Č: 0xc8,
					č: 0xe8,
					Ć: 0xc6,
					ć: 0xe6,
					Đ: 0xd0,
					đ: 0xf0,
				})[letter] ?? letter.charCodeAt(0),
		),
	);

/** Zagreb's districts as the city publishes them: a ZIP of a polygon shapefile in HTRS96/TM. */
export function districtsArchive(): Buffer {
	const polygons = HR_FIXTURE_DISTRICTS.map(([, [west, south, east, north]]): ShpRing[] => {
		const corner = (longitude: number, latitude: number) => {
			const [x, y] = project(
				(e, n) => transverseMercatorToLonLat(e, n, HTRS96_TM),
				longitude,
				latitude,
				[458_000, 5_073_000],
			);
			return { x, y };
		};
		// Clockwise, the first point repeated last.
		const ring = [
			corner(west, south),
			corner(west, north),
			corner(east, north),
			corner(east, south),
			corner(west, south),
		];
		return [ring];
	});
	const dbf = writeDbf(
		[
			{ name: "JMS_MB", type: "C", length: 6 },
			{ name: "JMS_IME", type: "C", length: 150 },
		],
		HR_FIXTURE_DISTRICTS.map(([name], index) => ({
			JMS_MB: String(index + 1).padStart(5, "0"),
			JMS_IME: name,
		})),
		{ encoding: windows1250 },
	);
	return writeStoredZip(
		[
			{ name: "RPJ_GC.shp", data: writeShpPolygons(polygons) },
			{ name: "RPJ_GC.dbf", data: dbf },
		],
		{ deflate: true },
	);
}

const GML_HEAD =
	'<?xml version="1.0" encoding="UTF-8"?><wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:ad="http://inspire.ec.europa.eu/schemas/ad/4.0" xmlns:gml="http://www.opengis.net/gml/3.2" xmlns:gn="http://inspire.ec.europa.eu/schemas/gn/4.0" xmlns:xlink="http://www.w3.org/1999/xlink">';

/** A street's or settlement's feature of the register's GML (`level`: an administrative unit's). */
const nameFeature = (feature: string, id: number, name: string, level = "4thOrder") =>
	`<wfs:member><ad:${feature} gml:id="${feature}.${id}"><ad:name><gn:GeographicalName><gn:spelling><gn:SpellingOfName><gn:text>${name}</gn:text></gn:SpellingOfName></gn:spelling></gn:GeographicalName></ad:name>${feature === "AdminUnitName" ? `<ad:level xlink:href="http://inspire.ec.europa.eu/codelist/AdministrativeHierarchyLevel/${level}"/>` : ""}</ad:${feature}></wfs:member>`;

/**
 * The State Geodetic Administration's addresses as its INSPIRE download publishes them: a ZIP of
 * `Address.gml` (each house number with its point in ETRS89-LAEA, northing first), and the
 * streets and settlements it refers to.
 */
export function addressesArchive(): Buffer {
	const streets = [...new Set(HR_FIXTURE_ADDRESSES.map(([, street]) => street))];
	const settlements = [...new Set(HR_FIXTURE_ADDRESSES.map(([settlement]) => settlement))];
	const offices = [...new Set(HR_FIXTURE_ADDRESSES.map((address) => address[5]))];
	const members: string[] = [];
	let id = 1;
	for (const [settlement, street, numbers, longitude, latitude, office] of HR_FIXTURE_ADDRESSES) {
		const [easting, northing] = project(
			laeaEuropeToLonLat,
			longitude,
			latitude,
			[4_800_000, 2_500_000],
		);
		for (const number of numbers) {
			members.push(
				`<wfs:member><ad:Address gml:id="Address.${id++}"><ad:position><ad:GeographicPosition><ad:geometry><gml:Point srsName="http://www.opengis.net/def/crs/EPSG/0/3035"><gml:pos>${northing.toFixed(3)} ${easting.toFixed(3)}</gml:pos></gml:Point></ad:geometry></ad:GeographicPosition></ad:position><ad:locator><ad:AddressLocator><ad:designator><ad:LocatorDesignator><ad:designator>${number}</ad:designator></ad:LocatorDesignator></ad:designator></ad:AddressLocator></ad:locator><ad:component xlink:href="#ThoroughfareName.${streets.indexOf(street) + 1}"/><ad:component xlink:href="#PostalDescriptor.${offices.indexOf(office) + 1}"/><ad:component xlink:href="#AdminUnitName.${settlements.indexOf(settlement) + 1}"/><ad:component xlink:href="#AdminUnitName.999"/></ad:Address></wfs:member>`,
			);
		}
	}
	const file = (body: string) => Buffer.from(`${GML_HEAD}${body}</wfs:FeatureCollection>`);
	return writeStoredZip(
		[
			{
				name: "ThoroughfareName.gml",
				data: file(
					streets.map((name, index) => nameFeature("ThoroughfareName", index + 1, name)).join(""),
				),
			},
			{
				name: "AdminUnitName.gml",
				data: file(
					[
						...settlements.map((name, index) => nameFeature("AdminUnitName", index + 1, name)),
						nameFeature("AdminUnitName", 999, "Hrvatska", "1stOrder"),
					].join(""),
				),
			},
			{
				name: "PostalDescriptor.gml",
				data: file(
					offices
						.map(
							(code, index) =>
								`<wfs:member><ad:PostalDescriptor gml:id="PostalDescriptor.${index + 1}"><ad:postName><gn:GeographicalName><gn:spelling><gn:SpellingOfName><gn:text>Pošta ${code}</gn:text></gn:SpellingOfName></gn:spelling></gn:GeographicalName></ad:postName><ad:postCode>${code}</ad:postCode></ad:PostalDescriptor></wfs:member>`,
						)
						.join(""),
				),
			},
			{ name: "Address.gml", data: file(members.join("")) },
		],
		{ deflate: true },
	);
}

/** An institution (DZ / Koncesionari): code, name, office, address. */
export type HrFixtureInstitution = {
	code: string;
	name: string;
	office: string;
	settlement: string;
	street: string;
	number: string;
	municipality: string;
};

export const HR_FIXTURE_INSTITUTIONS: HrFixtureInstitution[] = [
	{
		code: "555000001",
		name: "O.DZ Primjer lok.Bjelovar-om.",
		office: "PU Bjelovar",
		settlement: "BJELOVAR",
		street: "PRIMJERNA ULICA",
		number: "8",
		municipality: "BJELOVAR",
	},
	{
		code: "555000002",
		name: "P.O.Uzorak dr.Ana - opća medicina",
		office: "PU Bjelovar",
		settlement: "VELIKI ZDENCI",
		street: "",
		number: "",
		municipality: "GRUBIŠNO POLJE",
	},
	{
		code: "555000003",
		name: "Ordinacija dentalne medicine Primjer",
		office: "PU Split",
		settlement: "SPLIT",
		street: "OGLEDNA OBALA",
		number: "13A",
		municipality: "SPLIT",
	},
	{
		code: "555000004",
		name: "Dom zdravlja Primjer Zagreb",
		office: "PU Zagreb",
		settlement: "ZAGREB",
		street: "UZORNA CESTA",
		number: "2",
		municipality: "DONJI GRAD",
	},
	{
		code: "555000005",
		name: "P.O.Ogledni dr.Ivan - ginekolog",
		office: "PU Zagreb",
		settlement: "ZAGREB",
		street: "PRIMJERNI TRG",
		number: "1",
		municipality: "TREŠNJEVKA-SJEVER",
	},
	{
		code: "555000006",
		name: "O.DZ Primjer lok.Umag-ped.",
		office: "PU Pazin",
		settlement: "UMAG",
		street: "UZORNA ULICA",
		number: "4",
		municipality: "UMAG",
	},
	{
		code: "555000007",
		name: "Ordinacija opće medicine Uzorak",
		office: "PU Rijeka",
		settlement: "RIJEKA",
		street: "OGLEDNI PUT",
		number: "21",
		municipality: "RIJEKA",
	},
];

const SURNAMES = [
	"PRIMJER",
	"UZORAK",
	"OGLEDNI",
	"PRIMJERNIĆ",
	"UZORNIĆ",
	"OGLEDIĆ",
	"PRIMJEROVIĆ",
];
const FIRST_NAMES = ["ANA", "IVAN", "MARIJA", "LUKA", "PETRA", "JOSIP", "NIKOLINA", "ĐURO", "ŠIME"];

/** A row of a list: institution, doctor code, last and first names (empty: a team). */
export type HrFixtureRow = {
	institution: HrFixtureInstitution;
	doctor: string;
	last: string;
	first: string;
};

const FIRST_INSTITUTION = HR_FIXTURE_INSTITUTIONS[0] as HrFixtureInstitution;

const institution = (code: string) =>
	HR_FIXTURE_INSTITUTIONS.find((item) => item.code === code) ?? FIRST_INSTITUTION;

export type HrFixtureOptions = {
	/** Doctor codes left out of every list (a doctor who left). */
	without?: readonly string[];
	/** Rows changed by doctor code. */
	change?: Readonly<Record<string, Partial<HrFixtureRow>>>;
};

/** The lists' keys. */
export type HrFixtureList = "opca" | "ped" | "gin" | "dent";

/**
 * The rows of each list. Hand-written doctors first (codes 5550001–5550010), then fillers above
 * the floors of the guards (720 family doctors, 100 paediatricians, 100 gynaecologists, 680
 * dentists).
 */
export function fixtureRows(options: HrFixtureOptions = {}): Record<HrFixtureList, HrFixtureRow[]> {
	const hand: Record<HrFixtureList, HrFixtureRow[]> = {
		opca: [
			{ institution: institution("555000001"), doctor: "5550001", last: " PRIMJER", first: "ANA " },
			{ institution: institution("555000002"), doctor: "5550002", last: " UZORAK", first: "ANA " },
			// A team of the health centre without a named doctor: no page.
			{
				institution: institution("555000001"),
				doctor: "5559901",
				last: "OPĆA MEDICINA1 DZ PRIMJER",
				first: "",
			},
			{
				institution: institution("555000007"),
				doctor: "5550003",
				last: " OGLEDNI-PRIMJERNIĆ",
				first: "MARIJA ",
			},
		],
		ped: [
			{
				institution: institution("555000006"),
				doctor: "5550004",
				last: " UZORNIĆ",
				first: "LUKA ",
			},
			{ institution: institution("555000004"), doctor: "5550005", last: " ĐURIĆ", first: "PETRA " },
		],
		gin: [
			{
				institution: institution("555000005"),
				doctor: "5550006",
				last: " OGLEDNI",
				first: "IVAN ",
			},
		],
		dent: [
			{
				institution: institution("555000003"),
				doctor: "5550007",
				last: " PRIMJEROVIĆ",
				first: "ŠIME ",
			},
			{
				institution: institution("555000004"),
				doctor: "0555008",
				last: " OGLEDIĆ",
				first: "NIKOLINA ",
			},
		],
	};
	const fill = (count: number, start: number) =>
		Array.from({ length: count }, (_, index): HrFixtureRow => {
			const surname = SURNAMES[index % SURNAMES.length] ?? "PRIMJER";
			const first = FIRST_NAMES[Math.floor(index / SURNAMES.length) % FIRST_NAMES.length] ?? "ANA";
			return {
				institution:
					HR_FIXTURE_INSTITUTIONS[index % HR_FIXTURE_INSTITUTIONS.length] ?? FIRST_INSTITUTION,
				doctor: String(start + index),
				last: ` ${surname}`,
				first: `${first} `,
			};
		});
	const lists = {
		opca: [...hand.opca, ...fill(720, 5560000)],
		ped: [...hand.ped, ...fill(100, 5570000)],
		gin: [...hand.gin, ...fill(100, 5580000)],
		dent: [...hand.dent, ...fill(680, 5590000)],
	};
	const without = new Set(options.without ?? []);
	for (const key of ["opca", "ped", "gin", "dent"] as const) {
		lists[key] = lists[key]
			.filter((row) => !without.has(row.doctor))
			.map((row) => ({ ...row, ...(options.change?.[row.doctor] ?? {}) }));
	}
	return lists;
}

const ACTIVITY: Readonly<Record<HrFixtureList, string>> = {
	opca: "Opća/obiteljska medicina",
	ped: "Zdravstvena zaštita predškolske djece",
	gin: "Zdravstvena zaštita žena",
	dent: "Dentalna zdravstvena zaštita (polivalentna)",
};

const HEADER = [
	[
		"Naziv PU",
		"DZ / Koncesionari",
		"",
		"Naziv djelat.",
		"DOKTOR",
		"",
		"",
		"Status ordinacije (DZ, zakupac, vlastiti prostor )",
		"Tip vlasništva (Javno/ Privatno) ",
		"Broj  osig. osoba",
		"ADRESA ORDINACIJE",
		"",
		"",
		"",
	],
	[
		"",
		"Šifra",
		"Naziv",
		"",
		"Šifra ",
		"Prezime",
		"Ime",
		"",
		"",
		"",
		"Naselje",
		" Ulica",
		"Br.",
		"Grad/ općina/ gradska četvrt Grada Zagreba",
	],
];

/** One list's workbook, in the insurer's layout. */
export function listWorkbook(list: HrFixtureList, rows: readonly HrFixtureRow[]): Buffer {
	const data = rows.map((row) => [
		row.institution.office,
		row.institution.code,
		row.institution.name,
		ACTIVITY[list],
		row.doctor,
		row.last,
		row.first,
		"zakup",
		"Privatno",
		"1000",
		row.institution.settlement,
		row.institution.street,
		row.institution.number,
		row.institution.municipality,
	]);
	return writeXlsx([...HEADER, ...data], { deflate: true });
}

/** The insurer's page of contracted providers, linking the four lists and others it does not read. */
export function listsPage(): string {
	const item = (title: string, href: string) => `<li>${title} (<a href="${href}">.xls</a>)</li>`;
	return `<!DOCTYPE html><html lang="hr"><body><main>
<p>Zdravstvena djelatnost na primarnoj razini obuhvaća <a href="/primarna">primarnu zaštitu</a>.</p>
<h3>Ugovoreni sadržaji primarne zdravstvene zaštite</h3><ul>
${item("Popis doktora ugovorenih u djelatnosti opće obiteljske medicine", "/sites/default/files/web_opca_102026.xlsx")}
${item("Popis doktora ugovorenih u djelatnosti zdravstvene zaštite predškolske djece", "/sites/default/files/web_ped_102026.xlsx")}
${item("Popis doktora ugovorenih u djelatnosti zdravstvene zaštite žena", "/sites/default/files/web_gin_102026.xlsx")}
${item("Popis doktora ugovorenih u djelatnosti dentalne zdravstvene zaštite (polivalentne)", "/sites/default/files/web_dent_102026.xlsx")}
${item("Mreža javne zdravstvene službe u djelatnosti opće obiteljske medicine", "/sites/default/files/Mreza_opca_31.10.2026.xlsx")}
${item("Popis ugovorenih zdravstvenih njega u RH", "/sites/default/files/_Popis%20ugovorenih%20zdravstvenih%20njega%20u%20RH_102026.xlsx")}
${item("Popis ugovorene laboratorijske dijagnostike na primarnoj razini zdravstvene zaštite", "/sites/default/files/Popis%20ugovorenih%20laboratorija%20PZZ-a%20u%20RH_102026.xlsx")}
${item("Popis ugovorenih ljekarni u RH", "/sites/default/files/inline-files/Popis%20ugovorenih%20ljekarni%20u%20RH_1.xls")}
${item("Popis dežurnih ljekarni u RH", "/sites/default/files/inline-files/Popis%20de%C5%BEurnih%20ljekarni%20u%20RH.xls")}
${item("Adresar bolnica", "/sites/default/files/inline-files/adresar%20bolnica.xls")}
${item("Postelje, specijalističke ordinacije, dijagnostičke jedinice, mjesta dnevne bolnice - veljača 2026.", "/sites/default/files/Postelje%2C%20specijalisti%C4%8Dke%20ordinacije.xlsx")}
${item("Ugovoreni sadržaji izvanbolničke specijalističko-konzilijarne zdravstvene zaštite s adresama - listopad 2026.", "/sites/default/files/Ugovoreni%20sadr%C5%BEaji%20izvanbolni%C4%8Dke%20specijalisti%C4%8Dko-konzilijarne%20zdravstvene%20za%C5%A1tite%20s%20adresama%20-%20listopad%202026._2.xlsx")}
</ul></main></body></html>
`;
}

/**
 * Towns the institutions' fillers are spread over, with the insurer's office for each (the
 * outpatient list names the office without `PU`).
 */
const FILLER_TOWNS: readonly [string, string][] = [
	["Bjelovar", "Bjelovar"],
	["Split", "Split"],
	["Rijeka", "Rijeka"],
	["Osijek", "Osijek"],
	["Zadar", "Zadar"],
	["Pula", "Pazin"],
	["Varaždin", "Varaždin"],
	["Karlovac", "Karlovac"],
];

const FILLER_TOWN = (index: number) =>
	FILLER_TOWNS[index % FILLER_TOWNS.length] ?? ["Split", "Split"];

/** A row of the outpatient list's sheets, cell by cell as the workbook holds them. */
export type HrFixtureOutpatientRow = readonly string[];

export type HrInstitutionFixtureOptions = {
	/** Institution codes left out of every list of institutions (one that closed). */
	without?: readonly string[];
};

const keep = (options: HrInstitutionFixtureOptions) => {
	const without = new Set(options.without ?? []);
	return (row: readonly string[], codeColumn: number) => !without.has(row[codeColumn] ?? "");
};

const OUTPATIENT_HEADER = [
	"Regionalni ured",
	"Područni ured",
	"tip",
	"Šifra ustanove/ privatne prakse",
	"Ustanova/privatna praksa",
	"Lokacija rada",
	"Ulica i kućni broj",
	"Šifra djelatnosti",
	"Djelatnost",
	"Broj ugovorenih ordinacija",
	"Napomena",
];

/**
 * The outpatient specialist list's three sheets. Hand-written institutions first (codes
 * 555100001–555100009): a polyclinic in two towns, a specialist's private practice named after
 * its (made-up) doctor with the list's footnote mark, a health centre whose row names two towns
 * with an address each (split), a health centre whose row names two towns without telling their
 * addresses apart (quarantined), a public health institute, a row without a code (quarantined),
 * then fillers above the guards' floor (240 polyclinics) and the list's notes.
 */
export function outpatientSheets(options: HrInstitutionFixtureOptions = {}) {
	const kept = keep(options);
	const specialist: string[][] = [
		[
			"Split",
			"Split",
			"pol",
			"555100001",
			"Poliklinika Primjer",
			"Split",
			"Ogledna obala 3",
			"2500000",
			"radiologija",
			"2",
			"",
		],
		[
			"Rijeka",
			"Rijeka",
			"pol",
			"555100001",
			"Poliklinika Primjer",
			"Rijeka",
			"Ogledni put 5",
			"2410000",
			"oftalmologija",
			"1",
			"",
		],
		[
			"Zagreb",
			"Bjelovar",
			"ppv",
			"555100002",
			"Specijalistička ordinacija dentalne medicine za ortodonciju Ana Uzorak, dr. med. dent.",
			"Bjelovar",
			"Primjerna ulica 10",
			"2310000",
			"ortodoncija20",
			"1",
			"pogledati napomenu na kraju tablice",
		],
		[
			"Zagreb",
			"Bjelovar",
			"dz",
			"555100003",
			"Dom zdravlja Primjer",
			"Bjelovar, Grubišno Polje",
			"Primjerna ulica 8, Bjelovar; Uzorna ulica 1, Grubišno Polje",
			"2050000",
			"fizikalna medicina i rehabilitacija",
			"2",
			"",
		],
		[
			"Split",
			"Split",
			"dz",
			"555100004",
			"Dom zdravlja Uzorak",
			"Split, Zadar",
			"Ogledna 1, Ogledna 2",
			"2400000",
			"interna medicina",
			"1",
			"",
		],
		[
			"Osijek",
			"Osijek",
			"zjz",
			"555100005",
			'"Zavod za javno zdravstvo Primjer"',
			"Osijek",
			"Uzorna 8",
			"2540000",
			"mikrobiologija s parazitologijom",
			"3.5",
			"",
		],
		[
			"Osijek",
			"Osijek",
			"dz",
			"",
			"Dom zdravlja bez šifre",
			"Osijek",
			"Uzorna 9",
			"2400000",
			"interna medicina",
			"1",
			"",
		],
		...Array.from({ length: 240 }, (_, index) => {
			const [town, office] = FILLER_TOWN(index);
			return [
				"Zagreb",
				office,
				index % 2 === 0 ? "pol" : "ppv",
				String(555110000 + index),
				`Poliklinika Uzorak ${index + 1}`,
				town,
				`Primjerna ulica ${index + 1}`,
				"2400000",
				"interna medicina",
				"1",
				"",
			];
		}),
	];
	const diagnostics: string[][] = [
		[
			"Split",
			"Split",
			"pol",
			"555100001",
			"Poliklinika Primjer",
			"Split",
			"Ogledna obala 3",
			"2500000",
			"radiologija (MR)",
			"MG001",
			"MR po anatomskoj regiji",
		],
	];
	const physiotherapy: string[][] = [
		[
			"Zagreb",
			"Bjelovar",
			"ftu",
			"555100006",
			'Ustanova za zdravstvenu njegu u kući "Primjer"',
			"Bjelovar, Grubišno Polje",
			"ftk001,002",
			"2050200",
			"fizikalna terapija u kući",
			"2",
		],
		[
			"Split",
			"Split",
			"ftpp",
			"555100007",
			"Privatna praksa fizikalne terapije Petra Ogledić, fizioterapeut",
			"Split",
			"ftk090",
			"2050200",
			"fizikalna terapija u kući",
			"1",
		],
	];
	const notes = [
		["ortodoncija20 ugovorni partner za osigurane osobe s područja Primjerne županije"],
		["*Ugovoreni sadržaji prikazani su prema stanju na dan 31. listopada 2026."],
	];
	return [
		{
			name: "izvanbolnički skzz",
			rows: [OUTPATIENT_HEADER, [], [], ...specialist.filter((row) => kept(row, 3)), [], ...notes],
		},
		{
			name: "dijagnostika MR, CT, UZV",
			rows: [
				[...OUTPATIENT_HEADER.slice(0, 9), "Šifra DTP", "Naziv DTP"],
				[],
				[],
				...diagnostics.filter((row) => kept(row, 3)),
			],
		},
		{
			name: "fizikalna u kući",
			rows: [
				[
					...OUTPATIENT_HEADER.slice(0, 6),
					"Šifra lokacije",
					"Šifra djelatnosti",
					"Djelatnost",
					"Broj ugovorenih fizioterapeuta",
				],
				[],
				[],
				...physiotherapy.filter((row) => kept(row, 3)),
			],
		},
	];
}

/** The outpatient specialist list's workbook. */
export function outpatientWorkbook(options: HrInstitutionFixtureOptions = {}): Buffer {
	return writeXlsxSheets(outpatientSheets(options), { deflate: true });
}

/**
 * The list of contracted home nursing: one row per provider and municipality it serves, a total
 * per provider, the list's total. Two hand-written providers (555200001, named after its made-up
 * nurse; 555200002, a health centre), then 110 fillers serving two towns each.
 */
export function nursingRows(options: HrInstitutionFixtureOptions = {}): string[][] {
	const kept = keep(options);
	const provider = (
		code: string,
		name: string,
		status: string,
		seat: [string, string, string, string, string],
		areas: readonly [string, string][],
	) => [
		...areas.map(([area, county]) => [
			"PU Bjelovar",
			code,
			name,
			status,
			"Privatno",
			...seat,
			area,
			county,
			"1",
		]),
		[
			"PU Bjelovar",
			code,
			`${name} UKUPNO`,
			status,
			"Privatno",
			...seat,
			"",
			"",
			String(areas.length),
		],
	];
	const rows = [
		...provider(
			"555200001",
			"Z.nj.Uzorak Ana",
			"UST",
			["43000", "BJELOVAR", "BJELOVAR", "PRIMJERNA ULICA", "5"],
			[
				["BJELOVAR", "ŽUPANIJA BJELOVARSKO-BILOGORSKA"],
				["GRUBIŠNO POLJE", "ŽUPANIJA BJELOVARSKO-BILOGORSKA"],
			],
		),
		...provider(
			"555200002",
			"DOM ZDRAVLJA PRIMJER",
			"DZ",
			["43293", "VELIKI ZDENCI", "VELIKI ZDENCI", "UZORNA ULICA", "BB"],
			[["GRUBIŠNO POLJE", "ŽUPANIJA BJELOVARSKO-BILOGORSKA"]],
		),
		...Array.from({ length: 110 }, (_, index) =>
			provider(
				String(555210000 + index),
				`UST.ZA ZDR.NJEGU PRIMJER ${index + 1}`,
				"UST",
				["43000", "BJELOVAR", "BJELOVAR", "OGLEDNA ULICA", String(index + 1)],
				[
					["BJELOVAR", "ŽUPANIJA BJELOVARSKO-BILOGORSKA"],
					["GRUBIŠNO POLJE", "ŽUPANIJA BJELOVARSKO-BILOGORSKA"],
				],
			),
		).flat(),
	].filter((row) => kept(row, 1));
	return [
		[],
		[
			"Područni ured  ustanove/pp",
			"Šifra ustanove/  privatne prakse",
			"Naziv ustanove/privatne prakse",
			"Status                       (DZ/ UST/  PP)",
			"Vlasništvo\r\n(Državno / Privatno /\r\nŽupanijsko )",
			"Adresa sjedišta ustanove / privatne prakse",
			"",
			"",
			"",
			"",
			"Općina / grad sukladno Mreži na području kojeg se obavlja zdravstvena njega",
			"Županija na području koje se obavlja zdravstvena njega ",
			"Broj ugovorenih medicinskih sestara ",
		],
		["", "", "", "", "", "HPT broj", "HPT naziv", "Naselje", "Ulica", "Kućni broj"],
		...rows,
		["", "", "SVEUKUPNO", "", "", "", "", "", "", "", "", "", "999"],
	];
}

/** The list of contracted primary-care laboratories: two hand-written ones, then 45 fillers. */
export function laboratoryRows(options: HrInstitutionFixtureOptions = {}): string[][] {
	const kept = keep(options);
	return [
		[
			"POPIS UGOVORENIH MEDICINSKO-BIOKEMIJSKIH LABORATORIJA NA PRIMARNOJ RAZINI ZDRAVSTVENE ZAŠTITE",
		],
		[
			"Područni ured",
			"Šifra ustanove/  laboratorija privatne prakse",
			"Naziv ustanove/ laboratorija privatne prakse",
			"Adresa laboratorija",
			"",
			"",
			"",
			"Tip laboratorija ",
		],
		["", "", "", "Naselje", "Općina", "Ulica", "Kućni broj"],
		...[
			[
				"PU Bjelovar",
				"555300001",
				"MED.BIO.LAB.DZ PRIMJER",
				"BJELOVAR",
				"BJELOVAR",
				"PRIMJERNA ULICA",
				"8",
				"DOM ZDRAVLJA",
			],
			[
				"PU Split",
				"555300002",
				"Med.lab.Uzorak Petra",
				"SPLIT",
				"SPLIT",
				"OGLEDNA OBALA",
				"13A",
				"PRIVATNA PRAKSA MEDICINSKO-BIOKEMIJSKI LABORATORIJ",
			],
			...Array.from({ length: 45 }, (_, index) => {
				const [town, office] = FILLER_TOWN(index);
				return [
					`PU ${office}`,
					String(555310000 + index),
					`MED.BIO.LAB. PRIMJER ${index + 1}`,
					town.toLocaleUpperCase("hr"),
					town.toLocaleUpperCase("hr"),
					"UZORNA ULICA",
					String(index + 1),
					"DOM ZDRAVLJA",
				];
			}),
		].filter((row) => kept(row, 1)),
	];
}

/**
 * The list of contracted pharmacies (`.xls`): a title, its header, then one row per seat, pharmacy
 * and depot. Hand-written: an institution with its seat and a pharmacy at the same address, a
 * pharmacy in another town and a depot (`Ljekarna Primjer`); a private pharmacy named after its
 * made-up pharmacist; a health centre listed by its seat alone (kept: its pharmacy); then 420
 * fillers above the guards' floor, and the list's note.
 */
export function pharmacyRows(options: HrInstitutionFixtureOptions = {}): XlsCell[][] {
	const without = new Set(options.without ?? []);
	const row = (
		office: string,
		name: string,
		status: string,
		form: string,
		postcode: number,
		post: string,
		street: string,
		number: string,
	): XlsCell[] => [office, name, status, form, postcode, post, street, number, office];
	const rows = [
		row(
			"Bjelovar",
			"Ljekarna Primjer",
			"ustanova",
			"sjedište",
			43000,
			"Bjelovar",
			"Primjerna ulica",
			"9",
		),
		row(
			"Bjelovar",
			"Ljekarna Primjer",
			"ustanova",
			"ljekarnička jedinica",
			43000,
			"Bjelovar",
			"Primjerna ulica",
			"9",
		),
		row(
			"Bjelovar",
			"Ljekarna Primjer",
			"ustanova",
			"ljekarnička jedinica",
			43290,
			"Grubišno Polje",
			"Uzorna ulica",
			"2",
		),
		row(
			"Bjelovar",
			"Ljekarna Primjer",
			"ustanova",
			"ljek. depo",
			43293,
			"Veliki Zdenci",
			"Ogledna ulica",
			"bb",
		),
		row(
			"Split",
			"Ljekarna Petra Uzorak, mag. pharm.",
			"privatna ljekarna",
			"ljekarna",
			21000,
			"Split",
			"Ogledna obala",
			"7",
		),
		// Zagreb's pharmacies, all at post office 10000 "Zagreb": placed in the district of their
		// street and number, or in the city as a whole for a street the register lacks; and one
		// whose list wrote its street's last words as its town, in Zagreb County.
		...(
			[
				[10000, "Zagreb", "Primjerna ulica", "3"],
				[10000, "Zagreb", "Primjerna ulica", "14"],
				[10000, "Zagreb", "Nepoznata ulica", "1"],
				[10410, "Velika Gorica", "Avenija Velika Gorica", "5"],
			] as const
		).map(([postcode, post, street, number]) =>
			row(
				"Zagreb",
				"Ljekarna Ogledna",
				"ustanova",
				"ljekarnička jedinica",
				postcode,
				post,
				street,
				number,
			),
		),
		row("Zagreb", "DZ Primjer", "ustanova", "sjedište", 10000, "Zagreb", "Uzorna cesta", "4"),
		...Array.from({ length: 420 }, (_, index) => {
			const [town, office] = FILLER_TOWN(index);
			return row(
				office,
				`Ljekarna Uzorak ${index + 1}`,
				"ustanova",
				"ljekarnička jedinica",
				0,
				town,
				"Ogledna ulica",
				String(index + 1),
			);
		}),
	].filter((cells) => !without.has(String(cells[1])));
	return [
		["POPIS UGOVORENIH LJEKARNI"],
		[
			"Regionalni ured/područna služba sjedišta ljekarne      (naziv)",
			"Naziv ustanove / privatne prakse",
			"Status (ustanova/ privatna ljekarna / zakup)",
			"organizacijski oblik (sjedište, ljekarnička jedinica, ljek. depo, ljekarna)",
			"HPT broj",
			"HPT naziv",
			"Ulica",
			"Kućni broj",
			"Regionalni ured/područna služba ljekarničke jedinice/ depoa/ ljekarne",
		],
		...rows,
		["*Primjerna županija"],
	];
}

/**
 * HZZO's directory of hospitals (`.xls`): its header, then three hand-written hospitals (one in
 * the City of Zagreb, whose place the directory writes `Grad Zagreb`) and 22 fillers.
 */
export function hospitalRows(options: HrInstitutionFixtureOptions = {}): XlsCell[][] {
	const without = new Set(options.without ?? []);
	const rows: XlsCell[][] = [
		["KLINIČKI BOLNIČKI CENTAR PRIMJER", 21000, "SPLIT", "OGLEDNA 1"],
		["OPĆA BOLNICA UZORAK", 43000, "BJELOVAR", "PRIMJERNA ULICA 12"],
		["SPECIJALNA BOLNICA PRIMJER", 10000, "Grad Zagreb", "Uzorna cesta 3"],
		...Array.from({ length: 22 }, (_, index): XlsCell[] => {
			const [town] = FILLER_TOWN(index);
			return [
				`OPĆA BOLNICA PRIMJER ${index + 1}`,
				0,
				town.toLocaleUpperCase("hr"),
				`UZORNA ${index + 1}`,
			];
		}),
	].filter((cells) => !without.has(String(cells[0])));
	return [
		["RB", "Ustanova", "Pošta", "Mjesto", "Adresa"],
		...rows.map((cells, index) => [index + 1, ...cells.map((cell) => (cell === 0 ? null : cell))]),
	];
}

/** Writes the fixtures to `dir` (by default `fixtures/hr/`). */
export function writeHrFixtures(
	dir = HR_FIXTURES,
	options: HrFixtureOptions = {},
	institutions: HrInstitutionFixtureOptions = {},
) {
	mkdirSync(dir, { recursive: true });
	const rows = fixtureRows(options);
	for (const list of ["opca", "ped", "gin", "dent"] as const) {
		writeFileSync(join(dir, `hzzo-${list}.xlsx`), listWorkbook(list, rows[list]));
	}
	writeFileSync(join(dir, "hzzo-skzz.xlsx"), outpatientWorkbook(institutions));
	writeFileSync(
		join(dir, "hzzo-njega.xlsx"),
		writeXlsxSheets([{ name: "NjegaUgovorena_102026", rows: nursingRows(institutions) }], {
			deflate: true,
		}),
	);
	writeFileSync(
		join(dir, "hzzo-lab.xlsx"),
		writeXlsxSheets([{ name: "31.10.2026", rows: laboratoryRows(institutions) }], {
			deflate: true,
		}),
	);
	writeFileSync(
		join(dir, "hzzo-ljekarne.xls"),
		writeXls([{ name: "LJEKARNE", rows: pharmacyRows(institutions) }], { sstLimit: 2048 }),
	);
	writeFileSync(
		join(dir, "hzzo-bolnice.xls"),
		writeXls([{ name: "2021", rows: hospitalRows(institutions) }], { mini: true }),
	);
	writeFileSync(join(dir, "hzzo-ugovoreni.html"), listsPage());
	writeFileSync(join(dir, "hr-geonames.txt"), geonamesExtract());
	writeFileSync(join(dir, "hr-postcodes.txt"), postcodesFile());
	writeFileSync(join(dir, "hr-places-state.json"), `{ "date": "${HR_FIXTURE_PLACES_DATE}" }\n`);
	writeFileSync(join(dir, "hr-dgu-addresses.zip"), addressesArchive());
	writeFileSync(join(dir, "hr-zagreb-districts.zip"), districtsArchive());
}

if (import.meta.main) {
	writeHrFixtures();
	console.log(`Croatian fixtures written to ${HR_FIXTURES}`);
}
