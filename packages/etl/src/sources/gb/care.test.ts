import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	GB_CARE_HOME,
	GB_DENTAL_PRACTICE,
	GB_HOSPICE,
	GB_HOSPITAL,
	GB_URGENT_CARE,
} from "@apercura/core/taxonomy";
import { describe, expect, it } from "vitest";
import { GB_FIXTURES } from "../../../fixtures/generate-gb";
import { cqcDentalPractices } from "../../merge-gb";
import { pageLink } from "../../run-gb";
import {
	niPharmacyTradingName,
	parseBsoOpticians,
	parseBsoPharmacies,
	splitOneLineAddress,
} from "./bso";
import { parseCareInspectorate, parsePhsHospitals, parseRqia } from "./care";
import { cqcKind, cqcPhone, parseCqc } from "./cqc";
import { namesAPersonStrictly, serviceDisplayName } from "./names";
import { parseOdsPractices } from "./ods";
import { latestResourceUrl } from "./phs";

const fixture = (name: string) => readFileSync(join(GB_FIXTURES, name));

describe("the names of care services and opticians (#325)", () => {
	const name = (published: string, strict = false) =>
		serviceDisplayName(published, ["12 Example Road"], "Exampleton", "Care home", { strict }).name;

	it("leave out a company's legal form and the company before a trading name", () => {
		expect(name("Ebury Court Residential Home Limited")).toBe("Ebury Court Residential Home");
		expect(name("PRIDE IN CARE LTD GLANDOVERY HOUSE")).toBe("Glandovery House");
		expect(name("Imagine Optical Ltd, Trading As Inner Vision Opticians")).toBe(
			"Inner Vision Opticians",
		);
		expect(name("H & AM EXAMPLE T/A VILLAGE PHARMACY")).toBe("Village Pharmacy");
		expect(name("Leightons Limited-Putney")).toBe("Leightons, Putney");
		expect(name("Moore Care (Registered) Limited, Woodsmoore")).toBe("Moore Care, Woodsmoore");
		expect(name("Allenbrook Home (Halesowen)Ltd")).toBe("Allenbrook Home (Halesowen)");
		expect(name("TREMORA COTTAGE (CARE HOME)")).toBe("Tremora Cottage");
		expect(name("BRYN EXAMPLE ( CARE BY SAMPLE LTD )")).toBe("Bryn Example");
		expect(name("Mydentist - Church Street - Eccles")).toBe("Mydentist, Church Street, Eccles");
	});

	it("never name a person: the service is shown under its address", () => {
		expect(
			serviceDisplayName("Mrs A and Mr R Example - 5 Sample Road", [], null, "Care home"),
		).toEqual({ name: "Care home, 5 Sample Road", minimised: true });
		expect(name("Dr.Example Dental Clinic")).toBe("Care home, 12 Example Road");
		expect(name("Dr S Example - DSE Dental Practice")).toBe("DSE Dental Practice");
		expect(serviceDisplayName("I O EXAMPLE LTD - SAMPLETON", [], null, "Optician")).toEqual({
			name: "Optician, Sampleton",
			minimised: true,
		});
		expect(name("SPECSAVERS - POTTERS BAR", true)).toBe("Specsavers, Potters Bar");
	});

	it("read an optician's name strictly: a forename and a surname name a person", () => {
		for (const personal of [
			"ROBERT EXAMPLE",
			"Sample, Kenneth",
			"Example, G",
			"PATRICIA SAMPLE (DOUGLAS)",
			"R EXAMPLE (SAMPLE STREET)",
		]) {
			expect(namesAPersonStrictly(personal), personal).toBe(true);
		}
		for (const trade of [
			"SPECSAVERS",
			"Barbour",
			"VISION EXPRESS",
			"ASDA OPTICAL",
			"THE SPECTACLE SHOP",
			"EXAMPLETON EXTRA",
			"Carmel Example Optometrist",
		]) {
			expect(namesAPersonStrictly(trade), trade).toBe(false);
		}
	});
});

describe("NHS England's optical and care home sites (#325)", () => {
	it("keep the open opticians of England and Wales, never a person's name", () => {
		const result = parseOdsPractices("ods-opt", fixture("eoptsite.csv"));
		expect(result.rows).toHaveLength(302);
		expect(result.rows[0]).toMatchObject({
			idScheme: "GB-ODS-OPT",
			nationalId: "TX001",
			name: "Example Opticians",
			professionCode: "GB_OPTICIAN",
			source: "gb-ods-opt",
		});
		expect(result.rows[1]).toMatchObject({
			name: "Optician, 16 Placeholder Road",
			minimised: true,
		});
		expect(result.skipped).toMatchObject({
			"domiciliary or mobile service": 1,
			"not active": 1,
			"in Scotland or Northern Ireland (their own lists)": 1,
		});
	});

	it("keep the Welsh care homes only", () => {
		const result = parseOdsPractices("ods-care", fixture("ecarehomesite.csv"));
		expect(result.rows).toHaveLength(51);
		expect(result.rows[0]).toMatchObject({
			nationalId: "VX001",
			name: "Example House Care Home",
			professionCode: GB_CARE_HOME,
		});
		expect(result.rows[1]?.name).toBe("Filler Example House 00");
		expect(result.skipped).toEqual({ "not in Wales (England's care homes come from the CQC)": 1 });
	});
});

describe("the CQC's care directory (#325)", () => {
	it("files a location under its most specific kind", () => {
		expect(cqcKind("Hospice|Residential homes")).toBe(GB_HOSPICE);
		expect(cqcKind("Hospital|Urgent care centres")).toBe(GB_HOSPITAL);
		expect(cqcKind("Hospitals - Mental health/capacity")).toBe(GB_HOSPITAL);
		expect(cqcKind("Doctors/GPs|Urgent care centres")).toBe(GB_URGENT_CARE);
		expect(cqcKind("Nursing homes")).toBe(GB_CARE_HOME);
		expect(cqcKind("Dentist")).toBe(GB_DENTAL_PRACTICE);
		expect(cqcKind("Homecare agencies|Supported living")).toBeNull();
		expect(cqcKind("Doctors/GPs")).toBeNull();
	});

	it("reads a phone written without its leading zero, as since the file of 2 December 2026 (#364)", () => {
		expect(cqcPhone("1244350500")).toBe("+441244350500");
		expect(cqcPhone("2081910095")).toBe("+442081910095");
		expect(cqcPhone("169772345")).toBe("+44169772345");
		expect(cqcPhone("01244 350500")).toBe("+441244350500");
		expect(cqcPhone("02476 647000")).toBe("+442476647000");
		// Still not a UK number: too short, too long, or an exponent from a spreadsheet.
		expect(cqcPhone("30012323")).toBeNull();
		expect(cqcPhone("20812345678")).toBeNull();
		expect(cqcPhone("7.9499E+20")).toBeNull();
		expect(cqcPhone("")).toBeNull();
		expect(cqcPhone(null)).toBeNull();
	});

	it("reads past the preamble, without the provider, a person's name or a mobile", () => {
		const result = parseCqc(fixture("cqc-directory.csv"));
		expect(result.rows).toHaveLength(509);
		const byId = new Map(result.rows.map((row) => [row.nationalId, row]));
		expect(byId.get("990000001")).toMatchObject({
			name: "Example Lodge Care Home",
			street: "20 Sample Street",
			town: "Stockton-on-Tees",
			phone: "+441632960201",
		});
		expect(byId.get("RX901")?.professionCode).toBe(GB_HOSPITAL);
		expect(byId.get("990000002")).toMatchObject({
			name: "Care home, 21 Placeholder Road",
			minimised: true,
		});
		expect(byId.get("990000009")?.phone).toBeNull();
		expect(JSON.stringify(result)).not.toMatch(/Provider Example/);
	});

	it("gives an NHS England dental practice no twin, and the phone of its only CQC dentist", () => {
		const nhs = parseOdsPractices("ods-dent", fixture("egdpprac.csv"));
		const cqc = parseCqc(fixture("cqc-directory.csv"));
		const merged = cqcDentalPractices([nhs, cqc]);
		expect([...merged.dropped].sort()).toEqual(["990000007", "990000008"]);
		expect(merged.phones).toEqual(new Map([["V99004", "+441632960208"]]));
		expect(merged.stats).toEqual({ listed: 1, onNhsPage: 2, phones: 1 });
		// Without NHS England's list, no CQC dentist can be told apart: none is listed.
		expect(cqcDentalPractices([cqc]).stats).toEqual({ listed: 0, onNhsPage: 3, phones: 0 });
	});
});

describe("Scotland's and Northern Ireland's care registers and hospitals (#325)", () => {
	it("keep the Care Inspectorate's public care homes for adults, never the manager", () => {
		const result = parseCareInspectorate(fixture("ci-datastore.csv"));
		expect(result.rows).toHaveLength(51);
		expect(result.rows[0]).toMatchObject({
			nationalId: "CS2099000001",
			name: "Example Court Care Home",
			town: "Glasgow",
			phone: "+441414960301",
		});
		expect(result.skipped).toEqual({
			"children and young people's care home": 1,
			"not active": 1,
		});
		expect(JSON.stringify(result)).not.toMatch(/Manager Example|Provider Example|@example/);
	});

	it("keep the RQIA's care homes, once each, never the manager", async () => {
		const result = await parseRqia(fixture("rqia.xlsx"));
		expect(result.rows).toHaveLength(26);
		expect(result.rows[0]).toMatchObject({
			nationalId: "99001",
			name: "Example Care Home",
			town: "Belfast",
			phone: "+442896496301",
		});
		expect(result.skipped).toEqual({
			"same home registered twice (nursing and residential)": 1,
			"not a care home (agency, day care, independent hospital or clinic)": 1,
		});
		expect(JSON.stringify(result)).not.toMatch(/Manager Example|Provider Example/);
	});

	it("read Scotland's NHS hospitals with their council area", () => {
		const result = parsePhsHospitals(fixture("phs-hospitals.csv"));
		expect(result.rows[0]).toMatchObject({
			nationalId: "Z901H",
			name: "Example Royal Infirmary",
			town: "Glasgow",
			postcode: "G1 1ZZ",
			ladCode: "S12000049",
		});
	});

	it("split a one-line Northern Irish address at its street", () => {
		expect(splitOneLineAddress("263 Example Rd Belfast")).toEqual({
			street: "263 Example Rd",
			locality: "Belfast",
		});
		expect(splitOneLineAddress("13 Sample Ave Lurgan Craigavon")).toEqual({
			street: "13 Sample Ave",
			locality: "Lurgan Craigavon",
		});
		expect(splitOneLineAddress("Unit 15D Exampleside Upper Sample Belfast").locality).toBe(
			"Belfast",
		);
	});

	it("keep the BSO's opticians in Northern Ireland, never a person's name", () => {
		const result = parseBsoOpticians(fixture("bso-opticians.csv"));
		expect(result.rows).toHaveLength(17);
		expect(result.rows[0]).toMatchObject({
			name: "Example Opticians",
			street: "11 Sample Ave",
			town: "Belfast",
			ladName: "Belfast",
		});
		expect(result.rows[1]).toMatchObject({ name: "Optician, 12 Placeholder Rd", minimised: true });
		expect(result.skipped).toEqual({ "outside Northern Ireland": 1 });
	});

	it("name a Northern Irish pharmacy by its trading name, never its contractor's", () => {
		expect(niPharmacyTradingName("A SAMPLE T/A SAMPLE ROAD PHARMACY")).toBe("SAMPLE ROAD PHARMACY");
		expect(niPharmacyTradingName("N&R EXAMPLE LTD EXAMPLES CHEMISTS")).toBe("EXAMPLES CHEMISTS");
		expect(niPharmacyTradingName("EXAMPLE PHARMACY LTD T/A A & B SAMPLE")).toBe(
			"EXAMPLE PHARMACY LTD",
		);
		const result = parseBsoPharmacies(fixture("bso-pharmacies.csv"));
		expect(result.rows).toHaveLength(27);
		expect(result.rows[0]).toMatchObject({ nationalId: "9901", name: "Sample Road Pharmacy" });
		expect(result.rows[1]).toMatchObject({ name: "Pharmacy, Carryduff", town: "Carryduff" });
		expect(result.skipped).toEqual({ "dispensing doctor (a GP practice)": 1 });
		// The GP practices' columns name partners: never read.
		expect(JSON.stringify(result)).not.toMatch(/PARTNERS|Partners/);
	});
});

describe("the UK lists' web pages (#325)", () => {
	it("lead to the latest file by their links", () => {
		const html = `<a href="/library/datastore-31-oct-2026">Latest</a>
			<a href="/library/datastore-30-sep-2026">Before</a>
			<a href="https://example.org/files/2026-11/25_November_2026_CQC_directory.csv?a=1&amp;b=2">CSV</a>`;
		expect(pageLink(html, "https://example.org/data", /\/library\/datastore-[a-z0-9-]+$/i)).toBe(
			"https://example.org/library/datastore-31-oct-2026",
		);
		expect(pageLink(html, "https://example.org/data", /_CQC_directory\.csv$/i)).toBe(
			"https://example.org/files/2026-11/25_November_2026_CQC_directory.csv?a=1&b=2",
		);
		expect(() => pageLink(html, "https://example.org/data", /\.ods$/)).toThrow(/no link/);
	});

	it("take a dataset's latest workbook when the list is one", () => {
		const show = {
			result: {
				resources: [
					{ name: "Registered Services", format: "XLSX", created: "2026-11-01", url: "x.xlsx" },
					{ name: "Registered Services", format: "CSV", created: "2026-12-01", url: "x.csv" },
				],
			},
		};
		expect(latestResourceUrl(show, /registered services/i, "XLSX").url).toBe("x.xlsx");
		expect(latestResourceUrl(show, /registered services/i).url).toBe("x.csv");
	});
});
