import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DK_MUNICIPALITIES } from "@apercura/core/country";
import { DK_PHARMACY, DK_PHARMACY_BRANCH } from "@apercura/core/taxonomy";
import { describe, expect, it } from "vitest";
import {
	DK_FIXTURE_LIST_DATE,
	DK_FIXTURES,
	listRows,
	pageHtml,
} from "../../../fixtures/generate-dk";
import { checkDkPlaces, checkDkSource } from "../../guards";
import { writeXlsxSheets } from "../../lib/xlsx";
import { buildDkBatch } from "../../merge-dk";
import { editionOfTitle, kindOfRole, listLink, parseDkList } from "./pharmacies";
import {
	buildDkLocator,
	buildDkPlacementIndex,
	buildDkPlaceRows,
	dkPlaceNameRows,
	placeDkPharmacy,
	townKey,
} from "./places";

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

const workbook = (rows: string[][]) =>
	writeXlsxSheets([{ name: "Rapport 1", rows: [[], HEADER, ...rows] }]);

const fixtureLocator = () =>
	buildDkLocator({
		date: "2026-11-30",
		geonames: readFileSync(join(DK_FIXTURES, "dk-geonames.txt"), "utf8"),
		postcodes: readFileSync(join(DK_FIXTURES, "dk-postcodes.txt"), "utf8"),
	});

describe("the Medicines Agency's page", () => {
	it("links the list and dates its edition", () => {
		const link = listLink(pageHtml(), "https://laegemiddelstyrelsen.dk/da/apoteker/apoteker/");
		expect(link).toEqual({
			url: "https://laegemiddelstyrelsen.dk/~/media/FIXTURE0000000000000000000000000.ashx".replace(
				"~/",
				"",
			),
			title: "Liste over receptekspederende enheder pr. 1. oktober 2026.",
			edition: DK_FIXTURE_LIST_DATE,
		});
	});

	it("reads the dates the agency writes", () => {
		expect(editionOfTitle("Liste over receptekspederende enheder pr. 1. oktober 2026.")).toBe(
			"2026-10-01",
		);
		expect(editionOfTitle("Liste … pr. 15. marts 2027")).toBe("2027-03-15");
		expect(editionOfTitle("Liste over receptekspederende enheder.xlsx")).toBeNull();
	});

	it("links nothing when the list is gone", () => {
		expect(listLink("<p><a href='/x'>Apoteker</a></p>", "https://example.invalid/")).toBeNull();
	});
});

describe("the Medicines Agency's list", () => {
	it("tells each role's kind, and leaves online-only pharmacies out", () => {
		expect(kindOfRole("Apotek")).toBe(DK_PHARMACY);
		expect(kindOfRole("Apotek-tillægsbevilling")).toBe(DK_PHARMACY);
		expect(kindOfRole("Filial")).toBe(DK_PHARMACY_BRANCH);
		expect(kindOfRole("Filial frivillig")).toBe(DK_PHARMACY_BRANCH);
		expect(kindOfRole("Påbudt filial under tilskudsnedtrapning")).toBe(DK_PHARMACY_BRANCH);
		expect(kindOfRole("Internet-apotek")).toBe("online");
		expect(kindOfRole("Apoteksudsalg")).toBeNull();
	});

	it("reads the fixture: pharmacies, branches, and the online pharmacy skipped", async () => {
		const result = await parseDkList(
			readFileSync(join(DK_FIXTURES, "lmst-receptekspederende-enheder.xlsx")),
		);
		const rows = listRows();
		expect(result.lines).toBe(rows.length);
		expect(result.quarantined).toEqual([]);
		expect(result.skipped).toEqual({ online: 1 });
		expect(result.rows).toHaveLength(rows.length - 1);
		expect(result.counters.kinds[DK_PHARMACY]).toBeGreaterThan(100);
		expect(result.counters.kinds[DK_PHARMACY_BRANCH]).toBeGreaterThan(100);
		const branch = result.rows.find((row) => row.nationalId === "9002f1");
		expect(branch?.professionCode).toBe(DK_PHARMACY_BRANCH);
		expect(result.rows.find((row) => row.nationalId === "9001")?.professionCode).toBe(DK_PHARMACY);
	});

	it("quarantines an unknown role, numbers that disagree with it, and a missing postcode", async () => {
		const result = await parseDkList(
			workbook([
				["", "3", "", "Viborg Eksempel Apotek", "Eksempelvej 1", "8800", "Viborg", "Apotek"],
				["", "3", "1", "Prøve Apotek", "Prøvegade 2", "8830", "Tjele", "Filial frivillig"],
				["", "4", "", "Eksempel Udsalg", "Testallé 3", "8800", "Viborg", "Apoteksudsalg"],
				["", "5", "2", "Eksempel Apotek", "Testallé 4", "8800", "Viborg", "Apotek"],
				["", "6", "", "Eksempel Apotek", "Testallé 5", "", "Viborg", "Apotek"],
				["", "7.0", "", "Tal Apotek", "Testallé 6", "8800.0", "Viborg", "Apotek"],
			]),
		);
		expect(result.rows.map((row) => row.nationalId)).toEqual(["3", "3f1", "7"]);
		expect(result.rows.at(-1)?.postcode).toBe("8800");
		expect(result.quarantined.map((line) => line.reason)).toEqual([
			"unknown role",
			"role and numbers disagree",
			"postcode",
		]);
		// A quarantined row's sample keeps its numbers, never a name.
		expect(result.quarantined.map((line) => line.sample)).toEqual(["4|", "5|2", "6|"]);
	});

	it("refuses a workbook without the list's header", async () => {
		await expect(
			parseDkList(writeXlsxSheets([{ name: "Ark1", rows: [["Navn", "Adresse"]] }])),
		).rejects.toThrow(/no header row/);
	});
});

describe("Danish places", () => {
	it("builds the four regions of 2027 and the fixture's municipalities with their postcodes", () => {
		const locator = fixtureLocator();
		expect(locator.municipalities.map((unit) => unit.code)).toEqual([
			"101",
			"147",
			"157",
			"259",
			"461",
			"561",
			"621",
			"751",
			"791",
			"851",
		]);
		// The Capital Region's and Region Zealand's municipalities are Region Østdanmark's.
		expect(locator.municipalities.find((unit) => unit.code === "259")?.region).toBe("1086");
		expect(locator.municipalities.find((unit) => unit.code === "101")?.region).toBe("1086");
		expect(locator.municipalities.find((unit) => unit.code === "851")?.name).toBe("Aalborg");
		const rows = buildDkPlaceRows(locator, []);
		expect(rows.filter((row) => row.kind === "department").map((row) => row.slug)).toEqual([
			"nordjylland",
			"midtjylland",
			"syddanmark",
			"oestdanmark",
		]);
		const koege = rows.find((row) => row.kind === "commune" && row.code === "259");
		expect(koege).toMatchObject({ slug: "koege", name: "Køge", parent_code: "1086" });
		expect(koege?.postcodes).toEqual(["4600", "4681"]);
	});

	it("names the localities and the regions merged into Østdanmark for the search", () => {
		const names = dkPlaceNameRows(fixtureLocator());
		expect(names).toContainEqual({ kind: "commune", code: "157", name: "Hellerup", lang: null });
		expect(names).toContainEqual({
			kind: "department",
			code: "1086",
			name: "Region Hovedstaden",
			lang: "da",
		});
	});

	it("knows every municipality by its code", () => {
		expect(Object.keys(DK_MUNICIPALITIES)).toHaveLength(98);
	});

	it("places a unit by its postcode, else by its town's one municipality", () => {
		const index = buildDkPlacementIndex(fixtureLocator());
		expect(placeDkPharmacy({ postcode: "2900", town: "Hellerup" }, index)).toMatchObject({
			code: "157",
			placedBy: "postcode",
		});
		// A postcode GeoNames does not give: its town, in its one municipality.
		expect(placeDkPharmacy({ postcode: "8831", town: "Hammershøj" }, index)).toMatchObject({
			code: "791",
			placedBy: "town",
		});
		expect(placeDkPharmacy({ postcode: "9999", town: "Ukendt" }, index)).toBeNull();
		expect(townKey("Århus C")).toBe("aarhus");
		expect(townKey("Viby Jylland")).toBe("viby");
	});
});

describe("the Danish batch and its checks", () => {
	it("places every fixture unit, keyed by its numbers, at its postcode's point", async () => {
		const result = await parseDkList(
			readFileSync(join(DK_FIXTURES, "lmst-receptekspederende-enheder.xlsx")),
		);
		const batch = buildDkBatch(result, buildDkPlacementIndex(fixtureLocator()));
		expect(batch.placement).toEqual({ byPostcode: result.rows.length, byTown: 0, unplaced: 0 });
		const site = batch.sites.find((row) => row.source_key === "9001");
		expect(site).toMatchObject({ source: "dk-lmst-apoteker", postcode: "1050" });
		expect(batch.people.find((row) => row.national_id === "9002f1")?.slug).toMatch(/-ap9002f1$/);
		expect(batch.people.every((row) => row.listing_slug === "apoteker")).toBe(true);
		// The postal district the list writes is the address's town, in its spelling.
		expect(batch.sites.find((row) => row.postcode === "8000")?.city).toBe("Århus C");
		expect(checkDkPlaces(batch.placement).every((check) => check.ok)).toBe(true);
	});

	it("blocks a much shorter list, and fails an older edition", () => {
		const current = {
			lines: 544,
			rows: 300,
			people: 300,
			quarantined: 0,
			bytes: 33_000,
			listDate: "2026-07-01",
		};
		const previous = { ...current, rows: 542, people: 542, listDate: "2026-10-01" };
		const checks = checkDkSource("apoteker", current, previous);
		const failed = checks.filter((check) => !check.ok);
		expect(failed.map((check) => [check.name, check.approvable])).toEqual([
			["apoteker.edition", false],
			["apoteker.pharmacies", true],
		]);
	});
});
