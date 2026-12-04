import { describe, expect, it } from "vitest";
import {
	fixtureRows,
	LOCATIONS_HEADER,
	listsPage,
	listWorkbook,
	locationsWorkbook,
	registerLayers,
	SI_FIXTURE_PLACES_DATE,
} from "../../../fixtures/generate-si";
import { buildSiOptions, parseSiSources, SI_LOCATIONS_FILE, SI_SOURCE_FILES } from "../../config";
import { checkSiPlaces, checkSiSource } from "../../guards";
import { AreaIndex, bboxCentre, contains, type PolygonGeometry } from "../../lib/geometry";
import { writeXlsx } from "../../lib/xlsx";
import { buildSiBatch, siPracticeKind, siSiteKey } from "../../merge-si";
import { SiLocatorIndex } from "./locate";
import {
	listAddress,
	locationPhone,
	parseZzzsLocations,
	SiLocations,
	ZZZS_LOCATIONS_URL,
} from "./lokacije";
import { caseLabel, houseNumber, splitDoctorName, splitStreet } from "./names";
import {
	buildSiPlaceRows,
	buildSiPlaces,
	layerUrl,
	parseSiPlaceSources,
	SI_PLACE_LAYERS,
} from "./places";
import { SI_LIST_SOURCE, type SiLocationRow, type SiRow } from "./types";
import { codeOf, listLinks, listOfTitle, parseZzzsList, sheetDate, splitPlace } from "./zzzs";

/** The fixtures' register, read as the places import reads it. */
function fixturePlaces() {
	const layers = registerLayers();
	const json = Object.fromEntries(
		Object.entries(SI_PLACE_LAYERS).map(([layer, { file }]) => [
			layer,
			JSON.parse(layers[file] ?? "{}"),
		]),
	) as Record<keyof typeof SI_PLACE_LAYERS, unknown>;
	return parseSiPlaceSources(json, SI_FIXTURE_PLACES_DATE);
}

describe("the insurer's page", () => {
	it("links the three lists that name doctors, and the run reads only those", () => {
		const links = listLinks(listsPage());
		expect(Object.keys(links).sort()).toEqual(["gin", "sa", "zob"]);
		expect(links.sa).toBe(
			"https://zavarovanec.zzzs.si/izbira-in-zamenjava-osebnega-zdravnika/seznami-zdravnikov?stdatoteke=90803&tx_agzzzsapi_izvajalcidownloadfile%5Baction%5D=downloadfile&type=1249058992&cHash=90803abc",
		);
		expect(listOfTitle("Število opredeljenih v dodatnih ambulantah")).toBeNull();
		expect(listOfTitle("Število opredeljenih pri ginekologih")).toBe("gin");
		expect(() => listLinks("<html></html>")).toThrow(/no sa list/);
		const twice = listsPage().replace("pri ginekologih", "pri zobozdravnikih");
		expect(() => listLinks(twice)).toThrow(/twice/);
	});
});

describe("a list's workbook", () => {
	it("reads the sheet's cells the way the insurer writes them", () => {
		expect(sheetDate("26.11.2026")).toBe("2026-11-26");
		expect(sheetDate("27.11.2026 ob 07.00")).toBe("2026-11-27");
		expect(sheetDate("31.02.2026")).toBeNull();
		expect(codeOf("31225.0")).toBe("31225");
		expect(codeOf("0.0")).toBe("0");
		expect(codeOf("")).toBeNull();
		expect(codeOf("12a")).toBeNull();
		expect(splitPlace("3211 ŠKOFJA VAS")).toEqual({ postcode: "3211", postOffice: "ŠKOFJA VAS" });
		expect(splitPlace("6000 KOPER - CAPODISTRIA")).toEqual({
			postcode: "6000",
			postOffice: "KOPER - CAPODISTRIA",
		});
	});

	it("gives one row per doctor, practice and activity, without totals, with the list's date", async () => {
		const rows = fixtureRows();
		const sa = await parseZzzsList("sa", listWorkbook("sa", rows.sa));
		expect(sa.dataDate).toBe("2026-11-26");
		expect(sa.rows).toHaveLength(rows.sa.length);
		expect(sa.quarantined).toEqual([]);
		expect(sa.skipped).toEqual({ total: 1 });
		const first = sa.rows[0];
		expect(first).toMatchObject({
			nationalId: "90001",
			nameSource: "PRIMER  ANA",
			providerCode: "90001",
			street: "PRIMERNA ULICA 12",
			postcode: "1000",
			postOffice: "LJUBLJANA",
			activityCode: "302001",
			acceptance: "accepting",
		});
		// Never read: the employment share, the patient counts, the trainee column.
		expect(Object.keys(first ?? {})).not.toContain("workShare");
		expect(sa.rows.find((row) => row.nationalId === "90005")?.acceptance).toBeNull();
		const gin = await parseZzzsList("gin", listWorkbook("gin", rows.gin));
		expect(gin.dataDate).toBe("2026-11-27");
		expect(gin.skipped).toEqual({ total: 1 });
	});

	it("quarantines a line it cannot read, with codes only, and skips other activities", async () => {
		const [row] = fixtureRows().sa;
		if (!row) throw new Error("no fixture row");
		const workbook = listWorkbook("sa", [
			row,
			{ ...row, doctor: "x" },
			{ ...row, doctor: "90100", activity: "302069" },
			{ ...row, doctor: "90101", acceptance: "MORDA" as never },
		]);
		const result = await parseZzzsList("sa", workbook);
		expect(result.rows).toHaveLength(1);
		expect(result.quarantined.map((line) => line.reason)).toEqual(["doctor code", "acceptance"]);
		expect(result.quarantined[0]?.sample).not.toMatch(/PRIMER/);
		expect(result.skipped).toEqual({ total: 1, "activity 302069": 1 });
		await expect(parseZzzsList("sa", Buffer.from("not a workbook"))).rejects.toThrow();
	});
});

describe("names and addresses in capitals", () => {
	it("split a doctor's name on the two spaces after a family name, else by its words", () => {
		expect(splitDoctorName("KOLAR  MIRAN ")).toEqual({ firstName: "Miran", lastName: "Kolar" });
		expect(splitDoctorName("NOWAKOWSKA PREZELJ ANNA MARIA")).toEqual({
			firstName: "Anna Maria",
			lastName: "Nowakowska Prezelj",
		});
		expect(splitDoctorName("ŽITKO MASTNAK MILJANA")).toEqual({
			firstName: "Miljana",
			lastName: "Žitko Mastnak",
		});
		expect(splitDoctorName("ĐORĐEVIĆ  STEVAN")).toEqual({
			firstName: "Stevan",
			lastName: "Đorđević",
		});
		expect(splitDoctorName("NOVAK-KOS  ANA")).toEqual({ firstName: "Ana", lastName: "Novak-Kos" });
		expect(splitDoctorName("KRANJC MAJA")).toEqual({ firstName: "Maja", lastName: "Kranjc" });
	});

	it("write a provider's name with its proper names capitalised, the rest the Slovenian way", () => {
		const proper = new Map<string, string | null>([
			["celje", "Celje"],
			["koper", "Koper"],
			["muamer", "Muamer"],
			["music", "Mušić"],
			["dom", "Dom"],
		]);
		expect(caseLabel("ZDRAVSTVENI DOM CELJE", proper)).toBe("Zdravstveni dom Celje");
		expect(
			caseLabel(
				"ZASEBNA ORDINACIJA DRUŽINSKE MEDICINE MUAMER MUŠIĆ, DR. MED., SPECIALIST DRUŽINSKE MEDICINE",
				proper,
			),
		).toBe(
			"Zasebna ordinacija družinske medicine Muamer Mušić, dr. med., specialist družinske medicine",
		);
		expect(caseLabel("MEDIKMIKO, STORITVE IN SVETOVANJE D.O.O.", proper)).toBe(
			"Medikmiko, storitve in svetovanje d.o.o.",
		);
		expect(caseLabel("UKC MARIBOR", proper)).toBe("UKC maribor");
		expect(caseLabel("AMBULANTA EMIR ČOLIĆ DR.MED.SPEC.", proper)).toBe(
			"Ambulanta emir čolić dr.med.spec.",
		);
	});

	it("write a person's name after a title, a name after a dash and a bilingual name's other half (#356)", () => {
		const proper = new Map<string, string | null>([
			["maribor", "Maribor"],
			["ljubljana", "Ljubljana"],
			["lendava", "Lendava"],
			["lendva", "Lendva"],
			["koper", "Koper"],
			["capodistria", "Capodistria"],
			["izola", "Izola"],
			["isola", "Isola"],
			["muamer", "Muamer"],
			["music", "Mušić"],
		]);
		expect(caseLabel("ZDRAVSTVENI DOM DR. ADOLFA DROLCA MARIBOR", proper)).toBe(
			"Zdravstveni dom dr. Adolfa Drolca Maribor",
		);
		expect(caseLabel("SPLOŠNA BOLNIŠNICA DR. JOŽETA POTRČA PTUJ", proper)).toBe(
			"Splošna bolnišnica dr. Jožeta Potrča Ptuj",
		);
		expect(caseLabel("ZDRAVSTVENI DOM LENDAVA - EGESZSEGHAZ LENDVA", proper)).toBe(
			"Zdravstveni dom Lendava - Egészségház Lendva",
		);
		expect(caseLabel("ZDRAVSTVENI DOM KOPER CASA DELLA SANITA CAPODISTRIA", proper)).toBe(
			"Zdravstveni dom Koper Casa della sanità Capodistria",
		);
		expect(caseLabel("SPLOŠNA BOLNIŠNICA IZOLA OSPEDALE GENERALE ISOLA", proper)).toBe(
			"Splošna bolnišnica Izola Ospedale generale Isola",
		);
		expect(caseLabel("ZD LJUBLJANA - BEŽIGRAD", proper)).toBe("ZD Ljubljana - Bežigrad");
		// After the title, an abbreviation ends the name; a common word after a dash stays small.
		expect(caseLabel("ALENKA NADLER ŽAGAR, DR. MED. SPLOŠNA MEDICINA", proper)).toBe(
			"Alenka nadler žagar, dr. med. splošna medicina",
		);
		expect(caseLabel("AMBROŽIČ SELINA - ZASEBNA ZOBNA ORDINACIJA", proper)).toBe(
			"Ambrožič selina - zasebna zobna ordinacija",
		);
		// Only a public provider's unit after a dash is a place; a title's own words stay small.
		expect(caseLabel("CIGLER MARIJA - DOKTOR STOMATOLOGIJE", proper)).toBe(
			"Cigler marija - doktor stomatologije",
		);
		expect(caseLabel("ZOBNA AMBULANTA TREIBER PLEH ESTERA, DR. DENT.MED.", proper)).toBe(
			"Zobna ambulanta treiber pleh estera, dr. dent.med.",
		);
		expect(caseLabel("BEDENE ZVEZDANA - DR. DENTALNE MEDICINE", proper)).toBe(
			"Bedene zvezdana - dr. dentalne medicine",
		);
		expect(caseLabel("ZASEBNA ORDINACIJA DR. JADEK D.O.O.", proper)).toBe(
			"Zasebna ordinacija dr. Jadek d.o.o.",
		);
		expect(
			caseLabel(
				"ZASEBNA ORDINACIJA DRUŽINSKE MEDICINE MUAMER MUŠIĆ, DR. MED., SPECIALIST DRUŽINSKE MEDICINE",
				proper,
			),
		).toBe(
			"Zasebna ordinacija družinske medicine Muamer Mušić, dr. med., specialist družinske medicine",
		);
	});

	it("split a street from its house number", () => {
		expect(splitStreet("CELJSKA CESTA 24 B")).toEqual({ name: "CELJSKA CESTA", number: "24 B" });
		expect(splitStreet("ZADOBROVA 49B")).toEqual({ name: "ZADOBROVA", number: "49B" });
		expect(splitStreet("TRG 4. JULIJA 7")).toEqual({ name: "TRG 4. JULIJA", number: "7" });
		expect(splitStreet("VAS BREZ ŠTEVILKE")).toEqual({ name: "VAS BREZ ŠTEVILKE", number: null });
		expect(houseNumber("24 B")).toBe("24 b");
	});
});

describe("the register's places", () => {
	it("asks the web feature service for every feature, in WGS 84, without outlines where none is needed", () => {
		const url = new URL(layerUrl("settlements"));
		expect(url.searchParams.get("typeNames")).toBe("SI.GURS.RPE:NASELJA");
		expect(url.searchParams.get("srsName")).toBe("EPSG:4326");
		expect(url.searchParams.get("propertyName")).toContain("SESTAVLJENA_SIFRA");
		expect(new URL(layerUrl("regions")).searchParams.get("propertyName")).toBeNull();
	});

	it("tells inside from outside, holes and boxes included", () => {
		const square: PolygonGeometry = {
			type: "Polygon",
			coordinates: [
				[
					[0, 0],
					[10, 0],
					[10, 10],
					[0, 10],
					[0, 0],
				],
				[
					[4, 4],
					[6, 4],
					[6, 6],
					[4, 6],
					[4, 4],
				],
			],
		};
		expect(contains(square, { longitude: 2, latitude: 2 })).toBe(true);
		expect(contains(square, { longitude: 5, latitude: 5 })).toBe(false);
		expect(contains(square, { longitude: 12, latitude: 2 })).toBe(false);
		expect(bboxCentre([0, 0, 2, 4])).toEqual({ longitude: 1, latitude: 2 });
		expect(
			new AreaIndex([{ item: "a", geometry: square }]).find({ longitude: 3, latitude: 3 }),
		).toBe("a");
	});

	it("put each municipality in its region, with its settlements' postcodes, and keep slugs", () => {
		const built = buildSiPlaces(fixturePlaces());
		const celje = built.municipalities.find((municipality) => municipality.name === "Celje");
		expect(celje).toMatchObject({ code: "11", region: "4", postcodes: ["3000", "3211"] });
		expect(built.locator.date).toBe(SI_FIXTURE_PLACES_DATE);
		expect(
			built.locator.settlements.find((settlement) => settlement.name === "Zadobrova"),
		).toMatchObject({ municipality: "11", postcodes: ["3211"] });
		const rows = buildSiPlaceRows(built.municipalities, []);
		expect(rows.filter((row) => row.kind === "department")).toHaveLength(12);
		expect(rows.find((row) => row.code === "12" && row.kind === "department")?.slug).toBe(
			"obalno-kraska",
		);
		expect(rows.find((row) => row.kind === "commune" && row.code === "103")).toMatchObject({
			kind: "commune",
			slug: "ravne-na-koroskem",
			department_code: "3",
		});
		const again = buildSiPlaceRows(built.municipalities, [
			{ kind: "commune", code: "11", name: "Celje", slug: "celje-old", departmentCode: "4" },
		]);
		expect(again.find((row) => row.kind === "commune" && row.code === "11")?.slug).toBe(
			"celje-old",
		);
	});
});

describe("locating a practice", () => {
	const index = new SiLocatorIndex(buildSiPlaces(fixturePlaces()).locator);

	it("finds the register's street, then a village, then the post office, then the postal area", () => {
		expect(
			index.locate({ street: "CELJSKA CESTA 24 B", postcode: "3212", postOffice: "VOJNIK" }),
		).toMatchObject({
			municipality: "133",
			by: "street",
			street: "Celjska cesta 24 b",
			postOffice: "Vojnik",
		});
		expect(
			index.locate({ street: "ZADOBROVA 49 B", postcode: "3211", postOffice: "ŠKOFJA VAS" }),
		).toMatchObject({
			municipality: "11",
			by: "settlement",
			street: "Zadobrova 49 b",
			postOffice: "Škofja vas",
		});
		expect(
			index.locate({ street: "NEZNANA ULICA 1", postcode: "2000", postOffice: "MARIBOR" }),
		).toMatchObject({ municipality: "70", by: "postOffice" });
		expect(
			index.locate({
				street: "ULICA PRIMER 5",
				postcode: "6000",
				postOffice: "KOPER - CAPODISTRIA",
			}),
		).toMatchObject({ municipality: "50", postOffice: "Koper - Capodistria" });
		expect(index.locate({ street: "X 1", postcode: "9999", postOffice: "NIKJER" })).toBeNull();
	});

	it("prefers the settlement an address names, as ZZZS's workbook of locations names it", () => {
		const unknownStreet = { street: "NEZNANA POT 7", postcode: "3211", postOffice: "ŠKOFJA VAS" };
		expect(index.locate(unknownStreet)).toMatchObject({ settlement: "11040", by: "postOffice" });
		expect(index.locate({ ...unknownStreet, settlement: "ZADOBROVA" })).toMatchObject({
			municipality: "11",
			settlement: "11055",
			by: "settlement",
			street: "Neznana pot 7",
			postOffice: "Škofja vas",
		});
		// A settlement the postal area does not hold changes nothing.
		expect(index.locate({ ...unknownStreet, settlement: "KRANJ" })).toMatchObject({
			settlement: "11040",
			by: "postOffice",
		});
		expect(
			index.locate({
				street: "CELJSKA CESTA 5",
				postcode: "3212",
				postOffice: "VOJNIK",
				settlement: "VOJNIK",
			}),
		).toMatchObject({ municipality: "133", by: "street", street: "Celjska cesta 5" });
	});
});

/** A list's row of the fixtures' kind, for matching. */
const listRow = (row: Partial<SiRow>): SiRow => ({
	source: "sa",
	lineNo: 1,
	nationalId: "91001",
	nameSource: "PRIMER  ANA",
	providerCode: "90001",
	providerName: "ZDRAVSTVENI DOM PRIMER LJUBLJANA",
	street: "PRIMERNA ULICA 12",
	postcode: "1000",
	postOffice: "LJUBLJANA",
	activityCode: "302001",
	acceptance: "accepting",
	...row,
});

/** A row of the workbook of locations. */
const locationRow = (row: Partial<SiLocationRow>): SiLocationRow => ({
	lineNo: 7,
	activityCode: "302001",
	contractCode: "90001",
	doctorCode: "91001",
	providerCode: "90001",
	locationNo: "0",
	street: "PRIMERNA ULICA 12",
	settlement: "LJUBLJANA",
	postcode: "1000",
	postOffice: "LJUBLJANA",
	phone: null,
	...row,
});

describe("ZZZS's workbook of locations", () => {
	it("reads a slice in the workbook's layout: its date, its header with line breaks, its rows", async () => {
		const slice = writeXlsx([
			["", "", "", "", "", ""],
			["Datum in čas priprave: 03.12.2026 07:30:02"],
			LOCATIONS_HEADER,
			[
				"302001",
				"302001Z0031 Splošne ambulante, hišni obiski in zdravljenje na domu / količnik skupaj",
				"Z0031 količnik skupaj",
				"90014",
				"",
				"91234",
				"dr. med., spec. družinske medicine",
				"90014",
				"3",
				"KOT  85",
				"PRIMERNA VAS",
				"6230 POSTOJNA",
				"(05) 620-33-20",
			],
			// A dentist at another provider's location, without a phone.
			[
				"404101",
				"404101Z0030 Zobozdravstvena dejavnost za odrasle - zdravljenje / točke skupaj",
				"Z0030 točke skupaj",
				"350",
				"",
				"13548",
				"",
				"8626",
				"0",
				"VZORČNA CESTA 4",
				"MARIBOR",
				"2000 MARIBOR",
				"",
			],
			// A care home's practice: no list has the activity.
			[
				"302002",
				"",
				"",
				"2371",
				"",
				"6690",
				"",
				"2371",
				"2",
				"ARTO 13",
				"ARTO",
				"8293 STUDENEC",
				"",
			],
			// No location's number, then no address.
			[
				"302001",
				"",
				"",
				"5750",
				"",
				"39",
				"",
				"5750",
				"",
				"TRG 8",
				"MIRNA PEČ",
				"8216 MIRNA PEČ",
				"",
			],
			["327009", "", "", "1239", "", "64", "", "1239", "0", "", "", "", "02 729 18 33"],
		]);
		const parsed = await parseZzzsLocations(slice);
		expect(parsed.dataDate).toBe("2026-12-03");
		expect(parsed.lines).toBe(5);
		expect(parsed.rows).toEqual([
			{
				lineNo: 4,
				activityCode: "302001",
				contractCode: "90014",
				doctorCode: "91234",
				providerCode: "90014",
				locationNo: "3",
				street: "KOT 85",
				settlement: "PRIMERNA VAS",
				postcode: "6230",
				postOffice: "POSTOJNA",
				phone: "+38656203320",
			},
			expect.objectContaining({
				contractCode: "350",
				doctorCode: "13548",
				providerCode: "8626",
				phone: null,
			}),
		]);
		expect(parsed.skipped).toEqual({ "activity 302002": 1 });
		expect(parsed.quarantined.map((line) => [line.lineNo, line.reason])).toEqual([
			[7, "provider code"],
			[8, "address"],
		]);
		// A quarantined sample holds codes only.
		expect(parsed.quarantined[0]?.sample).toBe('["302001","5750","39","5750",""]');
		await expect(parseZzzsLocations(writeXlsx([["Šifra ZZZS dejavnosti"]]))).rejects.toThrow(
			/no header/,
		);
		expect(ZZZS_LOCATIONS_URL).toBe("https://api.zzzs.si/lokacijeOC/LokacijeZdrDelavcevOC.xlsx");
	});

	it("reads the fixtures' workbook: every list's row but one, a phone it cannot read counted", async () => {
		const rows = fixtureRows();
		const parsed = await parseZzzsLocations(locationsWorkbook(rows));
		const listed = rows.sa.length + rows.gin.length + rows.zob.length;
		// 90003 is left out, 90010 is at two locations, a doctor of no list is read.
		expect(parsed.rows).toHaveLength(listed - 1 + 1 + 1);
		expect(parsed.skipped).toEqual({ "activity 302002": 1 });
		expect(parsed.quarantined.map((line) => line.reason)).toEqual(["doctor code"]);
		expect(parsed.unreadablePhones).toBe(1);
		expect(parsed.rows.find((row) => row.doctorCode === "90006")).toMatchObject({
			street: "CELJSKA CESTA 5",
			settlement: "VOJNIK",
			postcode: "3212",
			postOffice: "VOJNIK",
			phone: "+38637800006",
		});
	});

	it("takes the first number of a cell that gives two", () => {
		expect(locationPhone("(05) 33 83 456")).toBe("+38653383456");
		expect(locationPhone("01/70-50-162 01/70-50-100")).toBe("+38617050162");
		expect(locationPhone("(01) 70-50-100 (01) 70-50-180")).toBe("+38617050100");
		expect(locationPhone("017886817    051300415")).toBe("+38617886817");
		expect(locationPhone("08 200 30 22")).toBe("+38682003022");
		// A number without its area code, or with a digit too many, is no number.
		expect(locationPhone("33 83 369")).toBeNull();
		expect(locationPhone("02 870 05 200")).toBeNull();
	});

	it("matches a list's row by doctor, contract and activity, else by its very address", () => {
		const locations = new SiLocations([
			locationRow({ doctorCode: "91001", locationNo: "0", phone: "+38613000001" }),
			// The same doctor at a health station, and the seat again for another service.
			locationRow({
				doctorCode: "91001",
				locationNo: "4",
				street: "KOT 85",
				settlement: "PRIMERNA VAS",
				postcode: "1000",
			}),
			locationRow({ doctorCode: "91001", locationNo: "0" }),
			// Under another contract number, at the list's address: its phone only.
			locationRow({ doctorCode: "91002", contractCode: "17001", phone: "+38613000002" }),
			// Under another contract number, elsewhere: another job, not this row's.
			locationRow({ doctorCode: "91003", contractCode: "17001", street: "DRUGA ULICA 1" }),
		]);
		const both = locations.addressesOf(listRow({ nationalId: "91001" }));
		expect(both.map((address) => [address.street, address.phone, address.fromLocations])).toEqual([
			["PRIMERNA ULICA 12", "+38613000001", true],
			["KOT 85", null, true],
		]);
		expect(both[1]?.settlement).toBe("PRIMERNA VAS");
		expect(locations.addressesOf(listRow({ nationalId: "91002" }))[0]?.phone).toBe("+38613000002");
		const elsewhere = listRow({ nationalId: "91003" });
		expect(locations.addressesOf(elsewhere)).toEqual([listAddress(elsewhere)]);
		// Another activity of the same doctor is another row.
		expect(
			locations.addressesOf(listRow({ nationalId: "91001", activityCode: "327009" }))[0]
				?.fromLocations,
		).toBe(false);
	});
});

describe("the batch of a run", () => {
	it("groups rows into doctors, practices and activities, each practice located once", async () => {
		const rows = fixtureRows();
		const results = await Promise.all(
			(["sa", "gin", "zob"] as const).map(async (list) =>
				parseZzzsList(list, listWorkbook(list, rows[list])),
			),
		);
		const index = new SiLocatorIndex(buildSiPlaces(fixturePlaces()).locator);
		const batch = buildSiBatch(results, index);
		expect(batch.unplaced).toEqual({});
		expect(batch.sites).toHaveLength(16);
		const marko = batch.people.find((person) => person.national_id === "90002");
		expect(marko).toMatchObject({
			first_name: "Marko",
			last_name: "Zgled",
			profession_code: "SI_CHILDREN_DOCTOR",
			primary_specialty_code: "327009",
			listing_slug: "otroski-zdravnik",
			slug: "marko-zgled-si90002",
		});
		const dentist = batch.activities.filter((activity) => activity.national_id === "90008");
		expect(dentist.map((activity) => [activity.activity_code, activity.acceptance])).toEqual([
			["404101", "accepting"],
			["404103", "closed"],
		]);
		expect(dentist[0]?.source).toBe(SI_LIST_SOURCE.zob);
		expect(batch.sites.find((site) => site.source_key.startsWith("90003-"))).toMatchObject({
			name: "Ambulanta Vzorec, zdravstvene storitve d.o.o.",
			address_line: "Zadobrova 49 b",
			post_office: "Škofja vas",
			municipality: "11",
		});
		expect(siPracticeKind("ZDRAVSTVENI DOM CELJE")).toBe("health_center");
		expect(siPracticeKind("SPLOŠNA BOLNIŠNICA CELJE")).toBe("hospital");
		expect(siPracticeKind("UNIVERZITETNI KLINIČNI CENTER LJUBLJANA")).toBe("hospital");
		expect(siPracticeKind("ZASEBNA ORDINACIJA DR. JADEK D.O.O.")).toBe("office");
		expect(siSiteKey({ providerCode: "1", street: "A 1", postcode: "1000" })).toMatch(
			/^1-[0-9a-f]{8}$/,
		);
		expect(siSiteKey({ providerCode: "1", street: "a  1", postcode: "1000" })).toBe(
			siSiteKey({ providerCode: "1", street: "A 1", postcode: "1000" }),
		);
		expect(batch.locations).toBeNull();
		expect(batch.sites.every((site) => site.phone === null)).toBe(true);
	});

	it("practises each row where the workbook of locations says, with the location's phone", async () => {
		const rows = fixtureRows();
		const results = await Promise.all(
			(["sa", "gin", "zob"] as const).map(async (list) =>
				parseZzzsList(list, listWorkbook(list, rows[list])),
			),
		);
		const index = new SiLocatorIndex(buildSiPlaces(fixturePlaces()).locator);
		const locations = new SiLocations((await parseZzzsLocations(locationsWorkbook(rows))).rows);
		const plain = buildSiBatch(results, new SiLocatorIndex(buildSiPlaces(fixturePlaces()).locator));
		const batch = buildSiBatch(results, index, locations);
		expect(batch.unplaced).toEqual({});
		// The seats stay where the lists put them; a health station in Vojnik and a second
		// location in Kranj are new.
		expect(batch.sites).toHaveLength(18);
		const keys = new Set(batch.sites.map((site) => site.source_key));
		expect(plain.sites.every((site) => keys.has(site.source_key))).toBe(true);
		const siteOf = (id: string) =>
			batch.activities
				.filter((activity) => activity.national_id === id)
				.map((activity) => batch.sites.find((site) => site.source_key === activity.site_key));
		expect(siteOf("90006")).toEqual([
			expect.objectContaining({
				name: "Zasebna ambulanta Zgled d.o.o.",
				address_line: "Celjska cesta 5",
				postcode: "3212",
				post_office: "Vojnik",
				municipality: "133",
				phone: "+38637800006",
			}),
		]);
		expect(
			siteOf("90010").map((site) => [site?.address_line, site?.municipality, site?.phone]),
		).toEqual([
			["Cesta zgledov 13", "61", "+38613000010"],
			["Cesta primerov 3", "52", "+38642000010"],
		]);
		// Under another contract number at the list's address: the list's practice, with a phone.
		expect(siteOf("90008").map((site) => [site?.address_line, site?.phone])).toEqual([
			["Celjska cesta 24 b", "+38635770008"],
			["Celjska cesta 24 b", "+38635770008"],
		]);
		// Not in the workbook: the list's address, no phone.
		expect(siteOf("90003")[0]).toMatchObject({ address_line: "Zadobrova 49 b", phone: null });
		// Every list's row but 90003's is matched (90010's twice located row once); 90006's and
		// 90010's rows moved; five practices have a phone (90001's, 90006's, 90008's, 90010's two).
		expect(batch.locations).toEqual({
			matched: rows.sa.length + rows.gin.length + rows.zob.length - 1,
			unmatched: 1,
			moved: 2,
			several: 1,
			sitesWithPhone: 5,
		});
	});
});

describe("the run's options and guards", () => {
	it("reads the lists to import and its sources", () => {
		expect(parseSiSources(null)).toEqual(["sa", "gin", "zob"]);
		expect(parseSiSources("zob, sa")).toEqual(["zob", "sa"]);
		expect(() => parseSiSources("dodatne")).toThrow(/Unknown Slovenian source/);
		const options = buildSiOptions(new Map([["offline", true]]), { DATABASE_URL: "postgres://x" });
		expect(options.pageUrl).toBe(
			"https://zavarovanec.zzzs.si/izbira-in-zamenjava-osebnega-zdravnika/seznami-zdravnikov/",
		);
		expect(options.appUrl).toBeNull();
		expect(SI_SOURCE_FILES.zob).toBe("zzzs-zob.xlsx");
		expect(SI_LOCATIONS_FILE).toBe("zzzs-lokacije.xlsx");
		expect(options.locationsUrl).toBe(ZZZS_LOCATIONS_URL);
		expect(
			buildSiOptions(new Map(), {
				DATABASE_URL: "postgres://x",
				ETL_SI_LOCATIONS_URL: "http://localhost/lok.xlsx",
			}).locationsUrl,
		).toBe("http://localhost/lok.xlsx");
	});

	it("stop a broken or shrinking list, and a run that places too few practices", () => {
		const current = { lines: 1000, rows: 1000, people: 900, quarantined: 0, bytes: 100_000 };
		expect(checkSiSource("sa", current, null).every((check) => check.ok)).toBe(true);
		expect(
			checkSiSource("sa", { ...current, rows: 10 }, null).find((check) => !check.ok),
		).toMatchObject({ name: "sa.rows", approvable: false });
		const shrunk = checkSiSource("sa", { ...current, people: 700 }, { ...current });
		expect(shrunk.find((check) => !check.ok)).toMatchObject({
			name: "sa.people",
			approvable: true,
		});
		// The workbook of locations has its own floor.
		expect(
			checkSiSource("lok", { ...current, rows: 800 }, null).find((check) => !check.ok),
		).toMatchObject({ name: "lok.rows", approvable: false });
		expect(checkSiPlaces({ sites: 100, placed: 97 })[0]?.ok).toBe(false);
		expect(checkSiPlaces({ sites: 100, placed: 99 })[0]?.ok).toBe(true);
	});
});
