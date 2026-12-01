import { describe, expect, it } from "vitest";
import {
	geonamesExtract,
	HR_FIXTURE_PLACES_DATE,
	hospitalRows,
	laboratoryRows,
	nursingRows,
	outpatientWorkbook,
	pharmacyRows,
	postcodesFile,
} from "../../../fixtures/generate-hr";
import { writeXls } from "../../lib/xls";
import { writeXlsx, writeXlsxSheets } from "../../lib/xlsx";
import {
	buildHrBatch,
	HR_ACTIVITY_QUALIFICATION,
	HR_AREA_QUALIFICATION,
	hrFacilitySiteKey,
} from "../../merge-hr";
import {
	activityLabel,
	derivedKey,
	outpatientLocations,
	parseHospitalDirectory,
	parseLaboratoryList,
	parseNursingList,
	parseOutpatientWorkbook,
	parsePharmacyList,
	streetOfCell,
	tidy,
	townsOf,
} from "./facilities";
import { HrLocatorIndex } from "./locate";
import { buildHrLocator } from "./places";

const index = () =>
	new HrLocatorIndex(
		buildHrLocator({
			date: HR_FIXTURE_PLACES_DATE,
			geonames: geonamesExtract(),
			postcodes: postcodesFile(),
		}),
	);

const nursing = () =>
	writeXlsxSheets([{ name: "NjegaUgovorena_102026", rows: nursingRows() }], { deflate: true });
const laboratories = () => writeXlsx(laboratoryRows());

describe("the outpatient specialist list", () => {
	it("reads its three sheets: specialist care, diagnostics and home physiotherapy", async () => {
		const result = await parseOutpatientWorkbook(outpatientWorkbook());
		expect(result.source).toBe("skzz");
		// 247 specialist lines, 1 diagnostic, 2 of home physiotherapy; two notes skipped.
		expect(result.lines).toBe(250);
		expect(result.skipped).toEqual({ note: 2 });
		expect(result.quarantined.map((line) => [line.reason, line.sample])).toEqual([
			["several locations", '["555100004"]'],
			["institution code", '[""]'],
		]);
		expect(result.rows).toHaveLength(248);
		const practice = result.rows.find((row) => row.nationalId === "555100002");
		expect(practice).toMatchObject({
			idScheme: "HR-HZZO-SKZZ",
			professionCode: "HR_SPECIALIST_PRACTICE",
			office: "Bjelovar",
			name: "Specijalistička ordinacija dentalne medicine za ortodonciju Ana Uzorak, dr. med. dent.",
			activity: { code: "2310000", label: "ortodoncija" },
			locations: [
				{
					settlement: "Bjelovar",
					municipality: "Bjelovar",
					line: "Primjerna ulica 10",
					street: null,
					number: null,
					postcode: null,
				},
			],
		});
		// Quotes around a name are the list's, not the name's.
		expect(result.rows.find((row) => row.nationalId === "555100005")?.name).toBe(
			"Zavod za javno zdravstvo Primjer",
		);
		expect(
			result.rows.filter((row) => row.nationalId === "555100001").map((row) => row.sheet),
		).toEqual(["izvanbolnički skzz", "izvanbolnički skzz", "dijagnostika MR, CT, UZV"]);
		const physiotherapy = result.rows.filter((row) => row.idScheme === "HR-HZZO-FIZIO");
		expect(physiotherapy.map((row) => [row.nationalId, row.professionCode])).toEqual([
			["555100006", "HR_HOME_PHYSIOTHERAPY"],
			["555100007", "HR_HOME_PHYSIOTHERAPY"],
		]);
		expect(
			physiotherapy[0]?.locations.map((location) => [location.settlement, location.line]),
		).toEqual([
			["Bjelovar", null],
			["Grubišno Polje", null],
		]);
		// Never the number of surgeries, the notes or the procedures' codes.
		expect(JSON.stringify(result.rows)).not.toMatch(/napomenu|MG001|"3\.5"/);
	});

	it("splits a row of several towns only when each town has its address", () => {
		expect(townsOf("Split, Makarska; Imotski")).toEqual(["Split", "Makarska", "Imotski"]);
		expect(townsOf("Pag i Novalja")).toEqual(["Pag", "Novalja"]);
		expect(townsOf("Trogir/Šolta")).toEqual(["Trogir", "Šolta"]);
		expect(townsOf("Split (Solin)")).toEqual(["Split"]);
		expect(
			outpatientLocations("Otočac, Senj", "Vladimira Nazora 21, Otočac; Stara cesta 43, Senj")?.map(
				(location) => [location.settlement, location.line],
			),
		).toEqual([
			["Otočac", "Vladimira Nazora 21"],
			["Senj", "Stara cesta 43"],
		]);
		// Addresses not told apart by town, a town without its address, a town given twice.
		expect(
			outpatientLocations("Korčula, Metković", "Ul. 57. kb. 5, Ante Starčevića 12"),
		).toBeNull();
		expect(
			outpatientLocations("Otočac, Senj, Novalja", "Nazora 21, Otočac; Stara 43, Senj"),
		).toBeNull();
		expect(outpatientLocations("Otočac, Senj", "Nazora 21, Otočac; Stara 43, Otočac")).toBeNull();
		expect(outpatientLocations("", "Ulica 1")).toBeNull();
		// No street column: the towns a provider works in.
		expect(outpatientLocations("Vrbovsko, Čabar", null)?.map((location) => location.line)).toEqual([
			null,
			null,
		]);
		expect(streetOfCell("Nazorova ulica 23, Pula", "Pula")).toBe("Nazorova ulica 23");
		expect(streetOfCell("Park Kralja Petra Krešimira IV  broj 6", "Osijek")).toBe(
			"Park Kralja Petra Krešimira IV broj 6",
		);
	});

	it("drops the list's footnote marks from an activity, and the quotes around a cell", () => {
		expect(activityLabel("ortodoncija20")).toBe("ortodoncija");
		expect(activityLabel("oralna kirurgija*")).toBe("oralna kirurgija");
		expect(activityLabel("klinička citologija**")).toBe("klinička citologija");
		expect(activityLabel("ortodoncija/ ortodoncija18")).toBe("ortodoncija");
		expect(activityLabel("radiologija (MR)")).toBe("radiologija (MR)");
		expect(activityLabel("hiperbarična oksigenoterapija ")).toBe("hiperbarična oksigenoterapija");
		expect(tidy('"Dermatovenerološka  ordinacija"')).toBe("Dermatovenerološka ordinacija");
	});

	it("refuses a workbook without the list's columns", async () => {
		await expect(parseOutpatientWorkbook(writeXlsx([["Popis"], ["nothing"]]))).rejects.toThrow(
			/no sheet/,
		);
	});
});

describe("the list of home nursing", () => {
	it("reads one row per provider and municipality served, never a total", async () => {
		const result = await parseNursingList(nursing());
		expect(result.lines).toBe(223);
		expect(result.rows).toHaveLength(223);
		// A total per provider (112), and the list's.
		expect(result.skipped).toEqual({ total: 113 });
		expect(result.quarantined).toEqual([]);
		expect(result.rows[0]).toEqual({
			source: "njega",
			lineNo: 4,
			sheet: "",
			idScheme: "HR-HZZO-NJEGA",
			nationalId: "555200001",
			name: "Z.nj.Uzorak Ana",
			professionCode: "HR_HOME_NURSING",
			office: "PU Bjelovar",
			locations: [
				{
					settlement: "BJELOVAR",
					municipality: "BJELOVAR",
					line: null,
					street: "PRIMJERNA ULICA",
					number: "5",
					postcode: "43000",
				},
			],
			activity: null,
			area: "BJELOVAR",
		});
		expect(JSON.stringify(result.rows)).not.toMatch(/Privatno|UST"|ŽUPANIJA/);
	});
});

describe("the list of laboratories", () => {
	it("reads one row per laboratory at its address", async () => {
		const result = await parseLaboratoryList(laboratories());
		expect(result.lines).toBe(47);
		expect(result.quarantined).toEqual([]);
		expect(result.rows[1]).toMatchObject({
			idScheme: "HR-HZZO-LAB",
			nationalId: "555300002",
			name: "Med.lab.Uzorak Petra",
			professionCode: "HR_LABORATORY",
			office: "PU Split",
			locations: [
				{ settlement: "SPLIT", municipality: "SPLIT", street: "OGLEDNA OBALA", number: "13A" },
			],
		});
		const broken = laboratoryRows();
		broken.push(["PU Split", "12", "Laboratorij", "SPLIT", "SPLIT", "ULICA", "1", "DOM ZDRAVLJA"]);
		broken.push(["PU Split", "555399999", "Laboratorij", "", "", "ULICA", "1", "DOM ZDRAVLJA"]);
		const quarantined = await parseLaboratoryList(writeXlsx(broken));
		expect(quarantined.quarantined.map((line) => [line.reason, line.sample])).toEqual([
			// A short code is padded (the workbooks store codes as numbers); none is lost.
			["address", '["555399999"]'],
		]);
		expect(quarantined.rows.at(-1)?.nationalId).toBe("000000012");
	});
});

describe("an institution's page", () => {
	it("groups an institution's rows into one page with a site per location", async () => {
		const results = [
			await parseOutpatientWorkbook(outpatientWorkbook()),
			await parseNursingList(nursing()),
			await parseLaboratoryList(laboratories()),
		];
		const batch = buildHrBatch([], index(), results);
		expect(batch.unplaced).toEqual({});
		const page = (scheme: string, id: string) =>
			batch.people.find((person) => person.id_scheme === scheme && person.national_id === id);
		expect(page("HR-HZZO-SKZZ", "555100001")).toEqual({
			id_scheme: "HR-HZZO-SKZZ",
			national_id: "555100001",
			first_name: "",
			last_name: "Poliklinika Primjer",
			first_name_source: "",
			last_name_source: "Poliklinika Primjer",
			profession_code: "HR_POLYCLINIC",
			primary_specialty_code: null,
			listing_slug: "specijalisticka-zastita",
			slug: "poliklinika-primjer-hrs555100001",
		});
		expect(page("HR-HZZO-NJEGA", "555200001")?.slug).toBe("z-nj-uzorak-ana-hrn555200001");
		expect(page("HR-HZZO-LAB", "555300001")?.last_name).toBe("Med.bio.lab.DZ Primjer");
		expect(page("HR-HZZO-FIZIO", "555100006")?.listing_slug).toBe("fizikalna-terapija-u-kuci");
		// One polyclinic in two towns: two sites, one activity each, the diagnostics' row on its
		// Split site.
		const polyclinic = batch.activities.filter((activity) =>
			activity.source_key.startsWith("hrs555100001@"),
		);
		expect(polyclinic.map((activity) => [activity.source, activity.activity_code])).toEqual([
			["hr-hzzo-skzz", "skzz"],
			["hr-hzzo-skzz", "skzz"],
		]);
		const sites = batch.sites.filter((site) => site.source_key.startsWith("hrs555100001-"));
		expect(
			sites.map((site) => [site.address_line, site.settlement, site.postcode, site.name]),
		).toEqual([
			["Ogledna obala 3", "Split", "21000", null],
			["Ogledni put 5", "Rijeka", "51000", null],
		]);
		// The health centre's row of two towns, split.
		expect(
			batch.sites
				.filter((site) => site.source_key.startsWith("hrs555100003-"))
				.map((site) => [site.settlement, site.kind]),
		).toEqual([
			["Bjelovar", "health_center"],
			["Grubišno Polje", "health_center"],
		]);
		// Its activities and the municipalities a nursing provider serves, in the list's words.
		const qualifications = (id: string) =>
			batch.qualifications
				.filter((item) => item.national_id === id)
				.map((item) => [item.source, item.code, item.label]);
		// One activity code, one qualification: the diagnostics' `radiologija (MR)` is radiology.
		expect(qualifications("555100001")).toEqual([
			[HR_ACTIVITY_QUALIFICATION, "2500000", "radiologija"],
			[HR_ACTIVITY_QUALIFICATION, "2410000", "oftalmologija"],
		]);
		expect(qualifications("555200001")).toEqual([
			[HR_AREA_QUALIFICATION, "bjelovar", "Bjelovar"],
			[HR_AREA_QUALIFICATION, "grubisno-polje", "Grubišno Polje"],
		]);
		expect(qualifications("555300001")).toEqual([]);
		// Never a doctor's practice's key, nor another list's.
		const location = {
			settlement: "Split",
			municipality: "Split",
			line: "Ulica 1",
			street: null,
			number: null,
			postcode: null,
		};
		expect(hrFacilitySiteKey("HR-HZZO-SKZZ", "555100001", location)).toMatch(
			/^hrs555100001-[0-9a-f]{8}$/,
		);
		expect(hrFacilitySiteKey("HR-HZZO-LAB", "555100001", location)).toMatch(/^hrl555100001-/);
	});
});

describe("the lists published as .xls", () => {
	it("reads a pharmacy per pharmacy and depot, never an institution's seat beside them", () => {
		const result = parsePharmacyList(writeXls([{ name: "LJEKARNE", rows: pharmacyRows() }]));
		expect(result.lines).toBe(430);
		expect(result.skipped).toEqual({ note: 1, seat: 1 });
		expect(result.quarantined).toEqual([]);
		expect(result.rows).toHaveLength(429);
		const own = result.rows.filter((row) => row.name === "Ljekarna Primjer");
		expect(own.map((row) => [row.professionCode, row.locations[0]?.settlement])).toEqual([
			["HR_PHARMACY", "Bjelovar"],
			["HR_PHARMACY", "Grubišno Polje"],
			["HR_PHARMACY_DEPOT", "Veliki Zdenci"],
		]);
		expect(own[0]).toMatchObject({
			idScheme: "HR-HZZO-LJEK",
			nationalId: derivedKey("Ljekarna Primjer", "43000", "Primjerna ulica", "9"),
			office: "Bjelovar",
			locations: [{ street: "Primjerna ulica", number: "9", postcode: "43000" }],
		});
		expect(own[0]?.nationalId).toMatch(/^[0-9a-f]{10}$/);
		// A health centre listed by its seat alone: its pharmacy is there.
		expect(result.rows.find((row) => row.name === "DZ Primjer")?.professionCode).toBe(
			"HR_PHARMACY",
		);
		// Never the status (ustanova, privatna ljekarna, zakup).
		expect(JSON.stringify(result.rows)).not.toMatch(/privatna ljekarna|ustanova"/);
	});

	it("reads a hospital per row of the directory, keyed by its name", () => {
		const result = parseHospitalDirectory(
			writeXls([{ name: "2021", rows: hospitalRows() }], { mini: true }),
		);
		expect(result.lines).toBe(25);
		expect(result.quarantined).toEqual([]);
		expect(result.rows[2]).toMatchObject({
			idScheme: "HR-HZZO-BOL",
			nationalId: derivedKey("SPECIJALNA BOLNICA PRIMJER"),
			professionCode: "HR_HOSPITAL",
			locations: [{ settlement: "Grad Zagreb", line: "Uzorna cesta 3", postcode: "10000" }],
		});
		expect(() => parseHospitalDirectory(writeXls([{ name: "x", rows: [["a"]] }]))).toThrow(
			/header/,
		);
	});

	it("places a hospital of `Grad Zagreb` in the city as a whole without Zagreb's streets", () => {
		const batch = buildHrBatch([], index(), [
			parseHospitalDirectory(writeXls([{ name: "2021", rows: hospitalRows() }])),
		]);
		expect(batch.unplaced).toEqual({});
		const zagreb = batch.sites.find((site) => site.address_line === "Uzorna cesta 3");
		// Never a district picked by default: the City of Zagreb, its post office the list's.
		expect(zagreb).toMatchObject({
			kind: "hospital",
			settlement: "Zagreb",
			postcode: "10000",
			commune: null,
			county: "21",
		});
		expect(batch.placedBy.city).toBe(1);
		expect(batch.people.find((person) => person.last_name.startsWith("Specijalna"))?.slug).toMatch(
			/^specijalna-bolnica-primjer-hrb[0-9a-f]{10}$/,
		);
	});
});
