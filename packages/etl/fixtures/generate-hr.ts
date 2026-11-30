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
import { writeXlsx } from "../src/lib/xlsx";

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
	["43293", "Veliki Zdenci", "01", "Grubišno Polje", 45.65, 17.1167],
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
${item("Popis ugovorenih ljekarni u RH", "/sites/default/files/inline-files/Popis%20ugovorenih%20ljekarni%20u%20RH_1.xls")}
</ul></main></body></html>
`;
}

/** Writes the fixtures to `dir` (by default `fixtures/hr/`). */
export function writeHrFixtures(dir = HR_FIXTURES, options: HrFixtureOptions = {}) {
	mkdirSync(dir, { recursive: true });
	const rows = fixtureRows(options);
	for (const list of ["opca", "ped", "gin", "dent"] as const) {
		writeFileSync(join(dir, `hzzo-${list}.xlsx`), listWorkbook(list, rows[list]));
	}
	writeFileSync(join(dir, "hzzo-ugovoreni.html"), listsPage());
	writeFileSync(join(dir, "hr-geonames.txt"), geonamesExtract());
	writeFileSync(join(dir, "hr-postcodes.txt"), postcodesFile());
	writeFileSync(join(dir, "hr-places-state.json"), `{ "date": "${HR_FIXTURE_PLACES_DATE}" }\n`);
}

if (import.meta.main) {
	writeHrFixtures();
	console.log(`Croatian fixtures written to ${HR_FIXTURES}`);
}
