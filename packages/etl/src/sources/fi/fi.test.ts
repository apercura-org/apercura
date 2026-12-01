import { describe, expect, it } from "vitest";
import {
	FI_LOCATIONS,
	fixtureKey,
	municipalitiesGeojson,
	ptvSnapshot,
} from "../../../fixtures/generate-fi";
import { groupHospitalUnits, hospitalOf } from "./hospitals";
import { buildFiPlaceRows, parseFiPlaces } from "./places";
import { isHealthClass, parsePtv, postOfficeName, serviceClassCode } from "./ptv";
import { inFinland, tm35finToWgs84, wgs84ToTm35fin } from "./tm35fin";
import { emptyResult, type FiLocation } from "./types";

const correspondence = (target: string, rows: [string, string, string, string][]) =>
	Buffer.from(
		JSON.stringify(
			rows.map(([code, name, targetCode, targetName]) => ({
				sourceItem: { code, classificationItemNames: [{ name }] },
				targetItem: { code: targetCode, classificationItemNames: [{ name: targetName }] },
				target,
			})),
		),
	);

describe("ETRS-TM35FIN", () => {
	it("converts the catalogue's points to WGS 84 and back", () => {
		// Lapua's health centre as the catalogue gives it (northing, easting).
		const lapua = tm35finToWgs84(6988237.637, 299501.513);
		expect(lapua?.latitude).toBeCloseTo(62.9684, 3);
		expect(lapua?.longitude).toBeCloseTo(23.0441, 3);
		const helsinki = tm35finToWgs84(6672000, 385700);
		expect(helsinki?.latitude).toBeCloseTo(60.1689, 3);
		expect(helsinki?.longitude).toBeCloseTo(24.9401, 3);
		const back = wgs84ToTm35fin({ latitude: 68.9054, longitude: 27.0288 });
		const again = tm35finToWgs84(back.northing, back.easting);
		expect(again?.latitude).toBeCloseTo(68.9054, 7);
		expect(again?.longitude).toBeCloseTo(27.0288, 7);
	});

	it("refuses points that are not in Finland", () => {
		expect(tm35finToWgs84(0, 0)).toBeNull();
		expect(tm35finToWgs84(Number.NaN, 300000)).toBeNull();
		expect(inFinland({ latitude: 59.3293, longitude: 18.0686 })).toBe(false);
		expect(inFinland({ latitude: 60.0973, longitude: 19.9348 })).toBe(true);
	});
});

describe("the Finnish Service Catalogue", () => {
	it("reads service classes and the health care class", () => {
		expect(
			serviceClassCode({ uri: "http://uri.suomi.fi/codelist/ptv/ptvserclass2/code/P5.10" }),
		).toBe("P5.10");
		expect(serviceClassCode({ code: "P5.1" })).toBe("P5.1");
		expect(isHealthClass("P5")).toBe(true);
		expect(isHealthClass("P5.20")).toBe(true);
		expect(isHealthClass("P5.21")).toBe(false);
		expect(isHealthClass("P50")).toBe(false);
		expect(postOfficeName("ETELÄ-POHJANMAA")).toBe("Etelä-Pohjanmaa");
		expect(postOfficeName("Mariehamn")).toBe("Mariehamn");
		expect(postOfficeName(null)).toBeNull();
	});

	it("keeps the health locations of public organisers, placed by their municipality", () => {
		const result = parsePtv(Buffer.from(ptvSnapshot()));
		expect(result.edition).toBe(20261127);
		expect(result.lines).toBe(FI_LOCATIONS.locations.length);
		expect(result.skipped).toEqual({
			// A school, a library and a child welfare unit.
			"no kind": 3,
			"organisation:Company": 1,
			// An association; not the county the catalogue types as one (#277).
			"organisation:Organization": 1,
			abroad: 1,
			unpublished: 1,
			"hospital unit": 4,
		});
		expect(result.quarantined).toEqual([
			{ lineNo: FI_LOCATIONS.locations.length, reason: "name", sample: fixtureKey(3, 906) },
		]);
		const hospital = result.rows.find((row) => row.nationalId === fixtureKey(3, 1));
		expect(hospital).toMatchObject({
			professionCode: "FI_HOSPITAL",
			name: "Esimerkkilän keskussairaala",
			street: "Esimerkkisairaalantie 1",
			postcode: "33520",
			city: "Tampere",
			municipality: "837",
			phone: "+35839900001",
		});
		expect(hospital?.qualifications).toEqual([
			{
				source: "palvelu",
				code: fixtureKey(1, 8),
				label: "Erikoissairaanhoidon poliklinikka",
			},
			{ source: "palvelu", code: fixtureKey(1, 11), label: "Laboratoriopalvelut" },
			{ source: "jarjestaja", code: fixtureKey(2, 3), label: "Esimerkkilän sairaanhoitopiiri" },
		]);
		// The hospital's wards and clinics are its page, not pages of their own.
		for (const index of [8, 9, 10, 12]) {
			expect(
				result.rows.some((row) => row.nationalId === fixtureKey(3, index)),
				String(index),
			).toBe(false);
		}
		// A hospital described by its units only: one page, named after it, without a ward's phone.
		expect(result.rows.find((row) => row.nationalId === fixtureKey(3, 11))).toMatchObject({
			professionCode: "FI_HOSPITAL",
			name: "Esimerkkilän yliopistollinen sairaala",
			street: "Esimerkkisairaalankatu 2",
			phone: null,
		});
		// No e-mail address is ever read.
		expect(JSON.stringify(result.rows)).not.toContain("example.test");
		// A name that says nothing: its specialised care tells a hospital's unit.
		expect(result.rows.find((row) => row.nationalId === fixtureKey(3, 7))?.professionCode).toBe(
			"FI_HOSPITAL",
		);
		// No point in the catalogue: placed at the municipality's centre later.
		expect(result.rows.find((row) => row.nationalId === fixtureKey(3, 4))).toMatchObject({
			professionCode: "FI_REHABILITATION",
			latitude: null,
			longitude: null,
		});
		// A booking line shared by many locations is a public service number: kept.
		expect(result.rows.filter((row) => row.phone === "+35829902000").length).toBe(40);
		// The national helpline is no subscriber number.
		expect(result.counters.invalidPhones).toBe(1);
		expect(result.rows.find((row) => row.nationalId === fixtureKey(3, 6))?.city).toBe("Mariehamn");
		// A wellbeing services county the catalogue types as an association, as Keski-Suomi (#277).
		expect(result.rows.find((row) => row.nationalId === fixtureKey(3, 13))).toMatchObject({
			professionCode: "FI_HEALTH_CENTRE",
			name: "Esimerkki-Suomen sosiaali- ja terveysasema",
			municipality: "408",
		});
		// Child welfare is no health service, though filed under the emergency class.
		expect(result.rows.some((row) => row.nationalId === fixtureKey(3, 908))).toBe(false);
	});

	it("keeps a wellbeing services county by its business id, whatever its type (#277)", () => {
		const snapshot = (organization: Record<string, unknown>) =>
			Buffer.from(
				JSON.stringify({
					format: "apercura-ptv-snapshot/1",
					api: "https://api.palvelutietovaranto.suomi.fi/api/v11",
					takenOn: "2026-12-01",
					services: [
						{
							id: "022276dc-0000-4000-8000-000000000001",
							names: [{ language: "fi", value: "Lääkärin vastaanotto", type: "Name" }],
							classes: ["P5", "P5.1"],
							generalDescriptionId: null,
							channelIds: [],
						},
					],
					organizations: [
						{
							id: "0cfad893-5322-487d-bb96-2dc1945ba26b",
							names: [{ language: "fi", value: "Keski-Suomen hyvinvointialue", type: "Name" }],
							parentId: null,
							...organization,
						},
					],
					channels: [
						{
							id: "022276dc-ccb0-478f-bf0c-4df777348412",
							organizationId: "0cfad893-5322-487d-bb96-2dc1945ba26b",
							names: [{ language: "fi", value: "Kyllön sosiaali- ja terveysasema", type: "Name" }],
							addresses: [
								{
									type: "Location",
									country: "FI",
									streetAddress: {
										street: [{ language: "fi", value: "Keskussairaalantie" }],
										streetNumber: "20",
										postalCode: "40620",
										postOffice: [{ language: "fi", value: "JYVÄSKYLÄ" }],
										municipality: { code: "179" },
									},
								},
							],
							phoneNumbers: [],
							services: [{ id: "022276dc-0000-4000-8000-000000000001", name: null }],
							publishingStatus: "Published",
						},
					],
				}),
			);
		// The catalogue's own type for Keski-Suomen hyvinvointialue (business id 3221318-2).
		const kept = parsePtv(snapshot({ type: "Organization", businessCode: "3221318-2" }));
		expect(kept.rows.map((row) => [row.name, row.professionCode, row.municipality])).toEqual([
			["Kyllön sosiaali- ja terveysasema", "FI_HEALTH_CENTRE", "179"],
		]);
		// An association of that type, or a snapshot taken before business ids were kept: left out.
		for (const organization of [
			{ type: "Organization", businessCode: "0000001-9" },
			{ type: "Organization" },
		]) {
			const left = parsePtv(snapshot(organization));
			expect(left.rows).toEqual([]);
			expect(left.skipped).toEqual({ "organisation:Organization": 1 });
		}
	});

	it("refuses a file that is not a snapshot", () => {
		expect(() => parsePtv(Buffer.from("{}"))).toThrow(/apercura-ptv-snapshot/);
	});
});

describe("the catalogue's hospitals", () => {
	it("reads the hospital a ward or a clinic names", () => {
		expect(hospitalOf("Lapin keskussairaala")).toEqual({
			hospital: "Lapin keskussairaala",
			itself: true,
		});
		expect(hospitalOf("Kirurgian osasto 3ABD, Ahveniston sairaala")).toEqual({
			hospital: "Ahveniston sairaala",
			itself: false,
		});
		expect(
			hospitalOf("Tyks Orto poliklinikka, Tyks Orto Kirurginen sairaala, Turku")?.hospital,
		).toBe("Tyks Orto Kirurginen sairaala");
		expect(hospitalOf("Endokrinologian poliklinikka, Tays Keskussairaala")?.hospital).toBe(
			"Tays Keskussairaala",
		);
		expect(hospitalOf("Seksitautien poliklinikka, Tyks")?.hospital).toBe("Tyks");
		expect(hospitalOf("OYSin Dialyysiyksikkö")?.hospital).toBe("OYS");
		// In the genitive, only a hospital the catalogue names in the nominative.
		const known = new Set(["lapin keskussairaala"]);
		expect(hospitalOf("Lapin keskussairaalan äitiyspoliklinikka", known)?.hospital).toBe(
			"Lapin keskussairaala",
		);
		expect(hospitalOf("Uuden lastensairaalan magneetti", known)).toBeNull();
		// A hospital's team in another town, a day ward, a ward naming no hospital: none.
		expect(hospitalOf("Psykoosityöryhmä, Tyks, Salo")).toBeNull();
		expect(hospitalOf("Operatiivinen päiväsairaala 2N", known)).toBeNull();
		expect(hospitalOf("Kirurgian osasto 2")).toBeNull();
		// A hospital named `Sairaala` and a name: Central Finland's central hospital (#277).
		expect(hospitalOf("Sairaala Nova")).toEqual({ hospital: "Sairaala Nova", itself: true });
		expect(hospitalOf("Patologian osasto, Sairaala Nova")).toEqual({
			hospital: "Sairaala Nova",
			itself: false,
		});
		expect(
			hospitalOf("Sairaala Novan äidinmaitokeskus", new Set(["sairaala nova"]))?.hospital,
		).toBe("Sairaala Nova");
		expect(hospitalOf("Sydänsairaala Nova")).toBeNull();
	});

	it("makes one page of Sairaala Nova and the units at its address (#277)", () => {
		const unit = (id: string, name: string, street = "Hoitajantie 3") =>
			({
				source: "ptv",
				lineNo: Number.parseInt(id, 16),
				nationalId: id.padStart(32, "0"),
				professionCode: "FI_HOSPITAL",
				name,
				street,
				postcode: "40620",
				city: "Jyväskylä",
				municipality: "179",
				longitude: 25.7,
				latitude: 62.2,
				phone: null,
				qualifications: [
					{ source: "jarjestaja", code: "org", label: "Keski-Suomen hyvinvointialue" },
				],
			}) satisfies FiLocation;
		const result = emptyResult("ptv");
		const rows = groupHospitalUnits(
			[
				unit("1", "Sydänvalvonta Nova"),
				unit("2", "Patologian osasto, Sairaala Nova"),
				unit("3", "Sairaala Novan äidinmaitokeskus"),
				unit("4", "Lastenosasto"),
				unit("5", "Kyllö – osasto 2", "Keskussairaalantie 20"),
			],
			result,
		);
		expect(rows.map((row) => [row.nationalId.replace(/^0+/, ""), row.name])).toEqual([
			["1", "Sairaala Nova"],
			["5", "Kyllö – osasto 2"],
		]);
		expect(result.skipped).toEqual({ "hospital unit": 3 });
	});

	it("makes one page of a hospital and its units", () => {
		const location = (id: string, name: string, street: string, phone: string | null = null) =>
			({
				source: "ptv",
				lineNo: Number.parseInt(id, 16),
				nationalId: id.padStart(32, "0"),
				professionCode: "FI_HOSPITAL",
				name,
				street,
				postcode: "33520",
				city: "Tampere",
				municipality: "837",
				longitude: 23.8,
				latitude: 61.5,
				phone,
				qualifications: [
					{ source: "palvelu", code: `s${id}`, label: `Palvelu ${id}` },
					{ source: "jarjestaja", code: "org", label: "Pirkanmaan hyvinvointialue" },
				],
			}) satisfies FiLocation;
		const result = emptyResult("ptv");
		const rows = groupHospitalUnits(
			[
				location("3", "Kriisiosasto, Tays Keskussairaala", "Arkkiatrinkuja 1", "+358331165000"),
				location("2", "Endokrinologian poliklinikka, Tays Keskussairaala", "Elämänaukio 2"),
				location("4", "Neurologian poliklinikka, Tays Keskussairaala", "Elämänaukio 2"),
				location("5", "Teho-osasto", "Elämänaukio 2"),
				location("6", "Lapin keskussairaala", "Ounasrinteentie 22", "+358163281"),
				location("7", "Lapin keskussairaalan kirurgian poliklinikka", "Ounasrinteentie 22"),
				location("8", "Seksitautien poliklinikka", "Hatanpäänkatu 3"),
			],
			result,
		);
		expect(rows.map((row) => [row.nationalId.replace(/^0+/, ""), row.name, row.phone])).toEqual([
			// No location for Tays itself: its unit with the lowest id where most of them are.
			["2", "Tays Keskussairaala", null],
			["6", "Lapin keskussairaala", "+358163281"],
			["8", "Seksitautien poliklinikka", null],
		]);
		expect(rows[0]?.qualifications.map((item) => item.label)).toEqual([
			"Palvelu 2",
			"Palvelu 3",
			"Palvelu 4",
			"Palvelu 5",
			"Pirkanmaan hyvinvointialue",
		]);
		expect(rows[0]?.street).toBe("Elämänaukio 2");
		expect(result.skipped).toEqual({ "hospital unit": 4 });
	});
});

describe("Finland's places", () => {
	it("makes counties departments, regions regions and municipalities their communes", () => {
		const sources = parseFiPlaces({
			municipalities: Buffer.from(municipalitiesGeojson()),
			counties: correspondence("hyvinvointialue", [
				["091", "Helsinki", "90", "Helsingin kaupunki"],
				["049", "Espoo", "03", "Länsi-Uudenmaan hyvinvointialue"],
				["837", "Tampere", "08", "Pirkanmaan hyvinvointialue"],
				["853", "Turku", "05", "Varsinais-Suomen hyvinvointialue"],
				["564", "Oulu", "19", "Pohjois-Pohjanmaan hyvinvointialue"],
				["408", "Lapua", "16", "Etelä-Pohjanmaan hyvinvointialue"],
				["148", "Inari", "21", "Lapin hyvinvointialue"],
				["478", "Maarianhamina", "91", "Ahvenanmaa"],
			]),
			regions: correspondence("maakunta", [
				["091", "Helsinki", "01", "Uusimaa"],
				["049", "Espoo", "01", "Uusimaa"],
				["837", "Tampere", "06", "Pirkanmaa"],
				["853", "Turku", "02", "Varsinais-Suomi"],
				["564", "Oulu", "17", "Pohjois-Pohjanmaa"],
				["408", "Lapua", "14", "Etelä-Pohjanmaa"],
				["148", "Inari", "19", "Lappi"],
				["478", "Maarianhamina", "21", "Ahvenanmaa"],
			]),
		});
		expect(sources.year).toBe(2026);
		expect(sources.counties.find((county) => county.code === "90")?.name).toBe("Helsinki");
		const rows = buildFiPlaceRows(sources, []);
		const of = (kind: string, code: string) =>
			rows.find((row) => row.kind === kind && row.code === code);
		expect(of("department", "08")).toMatchObject({
			slug: "pirkanmaan-hyvinvointialue",
			region_code: "06",
			parent_kind: "region",
		});
		expect(of("department", "90")?.slug).toBe("helsinki");
		expect(of("commune", "091")).toMatchObject({ slug: "helsinki", department_code: "90" });
		expect(of("commune", "837")?.latitude).toBeCloseTo(61.4978, 2);
		// A region and a county of the same name share the slug space: the county keeps it.
		expect(of("department", "91")?.slug).toBe("ahvenanmaa");
		expect(of("region", "21")?.slug).toBe("ahvenanmaa-21");
	});

	it("refuses a municipality without its county", () => {
		expect(() =>
			parseFiPlaces({
				municipalities: Buffer.from(municipalitiesGeojson()),
				counties: correspondence("hyvinvointialue", [["091", "Helsinki", "90", "Helsinki"]]),
				regions: correspondence("maakunta", [["091", "Helsinki", "01", "Uusimaa"]]),
			}),
		).toThrow(/has no wellbeing services county/);
	});
});
