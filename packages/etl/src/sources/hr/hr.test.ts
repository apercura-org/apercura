import { describe, expect, it } from "vitest";
import {
	addressesArchive,
	districtsArchive,
	fixtureRows,
	geonamesExtract,
	HR_FIXTURE_PLACES_DATE,
	listsPage,
	listWorkbook,
	postcodesFile,
} from "../../../fixtures/generate-hr";
import { writeXlsx } from "../../lib/xlsx";
import { buildHrBatch, hrPracticeKind, hrSiteKey } from "../../merge-hr";
import { codeOf, editionOfUrl, listLinks, listOfTitle, parseHzzoList } from "./hzzo";
import { countiesOfOffice, HrLocatorIndex } from "./locate";
import { caseLabel, houseNumber, personName } from "./names";
import {
	applyRegisterPostcodes,
	buildHrLocator,
	buildHrLocatorStreets,
	buildHrPlaceRows,
	communeName,
	hrPlaceNameRows,
} from "./places";
import type { HrRegisterSettlement } from "./streets";

const locator = () =>
	buildHrLocator({
		date: HR_FIXTURE_PLACES_DATE,
		geonames: geonamesExtract(),
		postcodes: postcodesFile(),
	});

describe("the insurer's page", () => {
	it("links the lists of contracted doctors and institutions, by the title before each link", () => {
		const links = listLinks(listsPage(), "https://hzzo.hr/zdravstvena-zastita/ugovoreni");
		expect(links).toEqual({
			opca: "https://hzzo.hr/sites/default/files/web_opca_102026.xlsx",
			ped: "https://hzzo.hr/sites/default/files/web_ped_102026.xlsx",
			gin: "https://hzzo.hr/sites/default/files/web_gin_102026.xlsx",
			dent: "https://hzzo.hr/sites/default/files/web_dent_102026.xlsx",
			njega:
				"https://hzzo.hr/sites/default/files/_Popis%20ugovorenih%20zdravstvenih%20njega%20u%20RH_102026.xlsx",
			lab: "https://hzzo.hr/sites/default/files/Popis%20ugovorenih%20laboratorija%20PZZ-a%20u%20RH_102026.xlsx",
			skzz: "https://hzzo.hr/sites/default/files/Ugovoreni%20sadr%C5%BEaji%20izvanbolni%C4%8Dke%20specijalisti%C4%8Dko-konzilijarne%20zdravstvene%20za%C5%A1tite%20s%20adresama%20-%20listopad%202026._2.xlsx",
			ljekarne:
				"https://hzzo.hr/sites/default/files/inline-files/Popis%20ugovorenih%20ljekarni%20u%20RH_1.xls",
			bolnice: "https://hzzo.hr/sites/default/files/inline-files/adresar%20bolnica.xls",
		});
		expect(editionOfUrl(links.opca ?? "")).toBe("2026-10");
		expect(editionOfUrl(links.njega ?? "")).toBe("2026-10");
		expect(editionOfUrl(links.skzz ?? "")).toBeNull();
		expect(editionOfUrl("https://hzzo.hr/x/adresar%20bolnica.xls")).toBeNull();
	});

	it("reads only the lists it imports, and leaves out a list the page no longer links", () => {
		expect(
			listOfTitle("Mreža javne zdravstvene službe u djelatnosti opće obiteljske medicine"),
		).toBe(null);
		expect(listOfTitle("Popis ugovorenih ljekarni u RH")).toBe("ljekarne");
		expect(listOfTitle("Popis dežurnih ljekarni u RH")).toBeNull();
		expect(listOfTitle("Adresar bolnica")).toBe("bolnice");
		expect(
			listOfTitle("Postelje, specijalističke ordinacije, dijagnostičke jedinice - veljača 2026."),
		).toBeNull();
		expect(
			listOfTitle(
				"Popis doktora ugovorenih u djelatnosti dentalne zdravstvene zaštite (polivalentne)",
			),
		).toBe("dent");
		expect(
			listOfTitle(
				"Ugovoreni sadržaji izvanbolničke specijalističko-konzilijarne zdravstvene zaštite s adresama - listopad 2026.",
			),
		).toBe("skzz");
		expect(listOfTitle("Popis ugovorenih zdravstvenih njega u RH")).toBe("njega");
		expect(listOfTitle("Popis ugovorenih laboratorija PZZ-a u RH")).toBe("lab");
		const withoutGin = listLinks(listsPage().replace("web_gin_102026.xlsx", "x.pdf"));
		expect(withoutGin.gin).toBeUndefined();
		expect(withoutGin.opca).toBeDefined();
		const twice = listsPage().replace(
			"</main>",
			`<p>Popis doktora ugovorenih u djelatnosti zdravstvene zaštite žena (<a href="/b.xlsx">.xls</a>)</p></main>`,
		);
		expect(() => listLinks(twice)).toThrow(/twice/);
	});
});

describe("a list's workbook", () => {
	it("reads one row per named doctor, and never a team, a count or an ownership", async () => {
		const rows = fixtureRows();
		const result = await parseHzzoList("opca", listWorkbook("opca", rows.opca));
		expect(result.lines).toBe(rows.opca.length);
		expect(result.rows).toHaveLength(rows.opca.length - 1);
		expect(result.skipped).toEqual({ "team without a named doctor": 1 });
		expect(result.quarantined).toEqual([]);
		expect(result.rows[1]).toEqual({
			source: "opca",
			lineNo: 4,
			nationalId: "5550002",
			lastNameSource: "UZORAK",
			firstNameSource: "ANA",
			office: "PU Bjelovar",
			institutionCode: "555000002",
			institutionName: "P.O.Uzorak dr.Ana - opća medicina",
			settlement: "VELIKI ZDENCI",
			street: null,
			number: null,
			municipality: "GRUBIŠNO POLJE",
		});
		expect(JSON.stringify(result.rows)).not.toMatch(/zakup|Privatno|"1000"/);
	});

	it("quarantines unreadable codes with the codes only, and skips another activity", async () => {
		const rows = fixtureRows().gin.slice(0, 1);
		const workbook = await parseHzzoList("gin", listWorkbook("gin", rows));
		expect(workbook.rows).toHaveLength(1);
		const header = [
			["Naziv PU", "DZ / Koncesionari", "", "Naziv djelat.", "DOKTOR", "", "", "ADRESA ORDINACIJE"],
			[
				"",
				"Šifra",
				"Naziv",
				"",
				"Šifra",
				"Prezime",
				"Ime",
				"Naselje",
				"Ulica",
				"Br.",
				"Grad/ općina",
			],
		];
		const line = (activity: string, doctor: string) => [
			"PU Split",
			"555000003",
			"Ordinacija",
			activity,
			doctor,
			"PRIMJER",
			"ANA",
			"SPLIT",
			"ULICA",
			"1",
			"SPLIT",
		];
		const result = await parseHzzoList(
			"gin",
			writeXlsx([
				...header,
				line("Zdravstvena zaštita žena", "ABC"),
				line("Opća/obiteljska medicina", "5550001"),
				line("Zdravstvena zaštita žena", "12345678"),
			]),
		);
		expect(result.rows).toEqual([]);
		expect(result.skipped).toEqual({ "another activity": 1 });
		expect(result.quarantined.map((line) => [line.reason, line.sample])).toEqual([
			["doctor code", '["555000003",""]'],
			["doctor code", '["555000003",""]'],
		]);
		await expect(parseHzzoList("gin", writeXlsx([["Popis"], ["nothing"]]))).rejects.toThrow(
			/header/,
		);
	});

	it("keeps a code's leading zeros, even when the workbook stores it as a number", () => {
		expect(codeOf("0185671", 7)).toBe("0185671");
		expect(codeOf("185671", 7)).toBe("0185671");
		expect(codeOf("185671.0", 7)).toBe("0185671");
		expect(codeOf("12345678", 7)).toBeNull();
		expect(codeOf("", 7)).toBeNull();
	});
});

describe("names and addresses", () => {
	it("writes the lists' capitals the Croatian way", () => {
		expect(personName(" ORLOVIĆ - POLJAK")).toBe("Orlović-Poljak");
		expect(personName("ŠELOVIĆ BOBONJ")).toBe("Šelović Bobonj");
		expect(personName("ĐURO ")).toBe("Đuro");
		const proper = new Map<string, string | null>();
		expect(caseLabel("ANTUNA MIHANOVIĆA", proper)).toBe("Antuna Mihanovića");
		expect(caseLabel("VUKOVARSKA CESTA", proper)).toBe("Vukovarska cesta");
		expect(caseLabel("DOM ZDRAVLJA DZ PRIMJER D.O.O.", proper)).toBe(
			"Dom zdravlja DZ Primjer d.o.o.",
		);
		// A name already written in small letters is kept as published.
		expect(caseLabel("O.DZ Bjel.-Bilog.žup. lok.Daruvar-om.", proper)).toBe(
			"O.DZ Bjel.-Bilog.žup. lok.Daruvar-om.",
		);
		expect(houseNumber("13A")).toBe("13a");
		expect(houseNumber("8.0")).toBe("8");
		expect(houseNumber("")).toBeNull();
	});

	it("tells a health centre from a practice, and keys a practice by its institution and address", () => {
		expect(hrPracticeKind("O.DZ Bjel.-Bilog.žup. lok.Daruvar-om.")).toBe("health_center");
		expect(hrPracticeKind("Dom zdravlja Zagreb - Centar")).toBe("health_center");
		expect(hrPracticeKind("P.O.Šelović dr.Alen - ginekolog")).toBe("office");
		const row = {
			institutionCode: "555000001",
			street: "ULICA",
			number: "1",
			settlement: "SPLIT",
			municipality: "SPLIT",
		};
		expect(hrSiteKey(row)).toMatch(/^555000001-[0-9a-f]{8}$/);
		expect(hrSiteKey({ ...row, street: "Ulica" })).toBe(hrSiteKey(row));
		expect(hrSiteKey({ ...row, number: "2" })).not.toBe(hrSiteKey(row));
	});
});

describe("Croatia's places", () => {
	it("names the towns and municipalities without their title, in Croatian", () => {
		expect(communeName("Grad Split")).toBe("Split");
		expect(communeName("Općina Gvozd")).toBe("Gvozd");
		expect(communeName("Town of Vis")).toBe("Vis");
		expect(communeName("Rogoznica Općina")).toBe("Rogoznica");
		expect(communeName("Umag-Umago")).toBe("Umag");
		expect(communeName("Trešnjevka – sjever")).toBe("Trešnjevka - sjever");
		expect(communeName("Grad Ivanić-Grad")).toBe("Ivanić-Grad");
	});

	it("builds the counties, the communes with their postcodes, and the settlements' names", () => {
		const built = locator();
		const rows = buildHrPlaceRows(built, []);
		expect(rows.filter((row) => row.kind === "department")).toHaveLength(21);
		expect(rows.find((row) => row.kind === "department" && row.code === "21")?.slug).toBe(
			"grad-zagreb",
		);
		expect(rows.find((row) => row.code === "3199514")).toMatchObject({
			name: "Grubišno Polje",
			slug: "grubisno-polje",
			department_code: "7",
			// GeoNames' postal file alone: Veliki Zdenci under its head office (see below, #350).
			postcodes: ["43282", "43290"],
		});
		expect(rows.find((row) => row.code === "8531826")?.department_code).toBe("21");
		// A village of the postal file GeoNames lacks is put in its municipality.
		expect(built.settlements.find((s) => s.name === "Primjerno Selo")?.commune).toBe("3199514");
		const names = hrPlaceNameRows(built);
		expect(names).toContainEqual({ kind: "department", code: "21", name: "Zagreb", lang: "hr" });
		expect(names).toContainEqual({
			kind: "commune",
			code: "3199514",
			name: "Veliki Zdenci",
			lang: "hr",
		});
	});

	it("locates a practice at its settlement in its municipality, by the office's counties", () => {
		const index = new HrLocatorIndex(locator());
		expect(countiesOfOffice("PU Slavonski Brod")).toEqual(["12"]);
		expect(countiesOfOffice("PU Nigdje")).toBeNull();
		expect(
			index.locate({
				office: "PU Bjelovar",
				settlement: "VELIKI ZDENCI",
				municipality: "GRUBIŠNO POLJE",
			}),
		).toMatchObject({
			commune: "3199514",
			by: "settlement",
			settlement: "Veliki Zdenci",
			// Without the register's addresses, GeoNames' head office (#350).
			postcode: "43290",
		});
		// Zagreb's districts: the capital's point, no postcode of its several.
		expect(
			index.locate({
				office: "PU Zagreb",
				settlement: "ZAGREB",
				municipality: "TREŠNJEVKA-SJEVER",
			}),
		).toMatchObject({ commune: "8531826", by: "settlement", settlement: "Zagreb", postcode: null });
		// An unknown settlement: the municipality's seat.
		expect(
			index.locate({ office: "PU Split", settlement: "NEPOZNATO", municipality: "SPLIT" }),
		).toMatchObject({ commune: "3190259", by: "commune", settlement: "Nepoznato" });
		// The City of Zagreb as a whole, without its streets: the city, never a district by default.
		expect(
			index.locate({ office: "PU Zagreb", settlement: "ZAGREB", municipality: "GRAD ZAGREB" }),
		).toMatchObject({ commune: null, county: "21", by: "city", settlement: "Zagreb" });
		expect(index.locateByPostcode("10000")).toMatchObject({
			commune: null,
			county: "21",
			by: "city",
			postcode: "10000",
		});
		expect(
			index.locate({ office: "PU Split", settlement: "STOBREČ", municipality: "NEPOZNATO" }),
		).toMatchObject({ commune: "3190259", by: "countySettlement" });
		// Another county's municipality of that name is not taken.
		expect(
			index.locate({ office: "PU Split", settlement: null, municipality: "BJELOVAR" }),
		).toBeNull();
	});

	it("groups the rows into doctors, practices and activities", async () => {
		const rows = fixtureRows();
		const results = await Promise.all(
			(["opca", "ped", "gin", "dent"] as const).map((list) =>
				parseHzzoList(list, listWorkbook(list, rows[list])),
			),
		);
		const batch = buildHrBatch(results, new HrLocatorIndex(locator()));
		expect(batch.people).toHaveLength(1608);
		expect(batch.qualifications).toEqual([]);
		expect(new Set(batch.people.map((person) => person.id_scheme))).toEqual(new Set(["HR-HZZO"]));
		expect(batch.sites).toHaveLength(7);
		expect(batch.unplaced).toEqual({});
		expect(batch.people.find((person) => person.national_id === "5550003")).toMatchObject({
			first_name: "Marija",
			last_name: "Ogledni-Primjernić",
			first_name_source: "MARIJA",
			last_name_source: "OGLEDNI-PRIMJERNIĆ",
			profession_code: "HR_FAMILY_DOCTOR",
			primary_specialty_code: "opca",
			listing_slug: "obiteljska-medicina",
			slug: "marija-ogledni-primjernic-hr5550003",
		});
		expect(batch.sites.find((site) => site.settlement === "Veliki Zdenci")).toMatchObject({
			address_line: null,
			postcode: "43290",
			commune: "3199514",
			kind: "office",
			// `P.O.Uzorak dr.Ana - opća medicina`, written as a name (#350).
			name: "Privatna ordinacija dr. Ana Uzorak",
		});
		expect(
			batch.sites.find((site) => site.settlement === "Bjelovar" && site.kind === "health_center")
				?.name,
		).toBe("Dom zdravlja Primjer, Bjelovar");
	});

	it("gives each settlement the post office of its addresses in the register (#350)", async () => {
		const built = locator();
		const register = await buildHrLocatorStreets(built, {
			addresses: addressesArchive(),
			districts: districtsArchive(),
		});
		// Veliki Zdenci: 24 addresses at 43293, one at 43290 (under 5%: not the village's).
		expect(register.settlements.find((s) => s.name === "Veliki Zdenci")).toMatchObject({
			addresses: 25,
			postcodes: { "43290": 1, "43293": 24 },
		});
		expect(applyRegisterPostcodes(built, register.settlements)).toEqual({
			matched: 3,
			changed: 3,
		});
		expect(built.settlements.find((s) => s.name === "Veliki Zdenci")?.postcodes).toEqual(["43293"]);
		// Zagreb, of several post offices none of which is GeoNames' 10010: the register's.
		expect(
			built.settlements.find((s) => s.name === "Zagreb" && s.county === "21")?.postcodes,
		).toEqual(["10000", "10020", "10110"]);
		const index = new HrLocatorIndex(built);
		expect(
			index.locate({
				office: "PU Bjelovar",
				settlement: "VELIKI ZDENCI",
				municipality: "GRUBIŠNO POLJE",
			})?.postcode,
		).toBe("43293");
		expect(buildHrPlaceRows(built, []).find((row) => row.code === "3199514")?.postcodes).toEqual([
			"43282",
			"43290",
			"43293",
		]);
	});

	it("takes the register's post office of a village, keeps GeoNames' office of a town of several", () => {
		// As GeoNames and the register gave them on 29 November 2026.
		const built = {
			date: "2026-11-29",
			communes: [],
			settlements: [
				{
					name: "Josipdol",
					county: "4",
					commune: null,
					postcodes: ["47300"],
					longitude: 15.29,
					latitude: 45.2,
					population: 900,
				},
				{
					name: "Ogulin",
					county: "4",
					commune: null,
					postcodes: ["47300"],
					longitude: 15.23,
					latitude: 45.27,
					population: 8000,
				},
				{
					name: "Sesvete",
					county: "21",
					commune: null,
					postcodes: ["10360"],
					longitude: 16.11,
					latitude: 45.83,
					population: 54000,
				},
				{
					name: "Josipdol",
					county: "3",
					commune: null,
					postcodes: [],
					longitude: 16.2,
					latitude: 45.5,
					population: 50,
				},
			],
		};
		const register: HrRegisterSettlement[] = [
			{
				name: "Josipdol",
				longitude: 15.291,
				latitude: 45.205,
				addresses: 523,
				postcodes: { "47303": 523 },
			},
			{
				name: "Ogulin",
				longitude: 15.228,
				latitude: 45.268,
				addresses: 2928,
				postcodes: { "47300": 2928 },
			},
			{
				name: "Sesvete",
				longitude: 16.115,
				latitude: 45.828,
				addresses: 11271,
				postcodes: { "10040": 689, "10360": 8000, "10361": 2582 },
			},
		];
		expect(applyRegisterPostcodes(built, register)).toEqual({ matched: 3, changed: 1 });
		expect(built.settlements.map((s) => s.postcodes)).toEqual([
			["47303"],
			["47300"],
			["10360"],
			[],
		]);
	});
});
