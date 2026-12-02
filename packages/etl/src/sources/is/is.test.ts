import { readFileSync } from "node:fs";
import { join } from "node:path";
import { IS_MEDICAL_CENTRE, IS_PHARMACY, IS_PHARMACY_BRANCH } from "@apercura/core/taxonomy";
import { describe, expect, it } from "vitest";
import {
	IS_FIXTURE_PHARMACIST,
	IS_FIXTURES,
	medicalCentres,
	pharmacies,
} from "../../../fixtures/generate-is";
import { checkIsPlaces, checkIsSource } from "../../guards";
import { buildIsBatch } from "../../merge-is";
import {
	displayName,
	isPlaceKey,
	nameKey,
	parseIsMedicalCentres,
	parseIsPharmacies,
} from "./lists";
import {
	buildIsLocator,
	buildIsPlacementIndex,
	buildIsPlaceRows,
	isPlaceNameRows,
	placeIsPlace,
	postTownOf,
} from "./places";

const geonames = () => readFileSync(join(IS_FIXTURES, "is-geonames.txt"), "utf8");

const fixtureLocator = () =>
	buildIsLocator({
		date: "2026-12-01",
		geonames: geonames(),
		postcodes: readFileSync(join(IS_FIXTURES, "is-postcodes.txt"), "utf8"),
	});

describe("the Medicines Agency's lists", () => {
	it("reads every pharmacy and each of its branches, never the pharmacist, the fax or the e-mail", () => {
		const result = parseIsPharmacies(JSON.stringify(pharmacies()));
		expect(result.lines).toBe(94);
		expect(result.counters.kinds).toEqual({ [IS_PHARMACY]: 66, [IS_PHARMACY_BRANCH]: 26 });
		expect(result.counters.classes).toEqual({
			"Lyfjaútibú A": 8,
			"Lyfjaútibú B": 9,
			"Lyfjaútibú C": 9,
		});
		expect(result.quarantined).toEqual([
			{
				lineNo: 93,
				reason: "postcode",
				sample: isPlaceKey(IS_PHARMACY, "Dæmaapótek án póstnúmers"),
			},
		]);
		expect(result.skipped).toEqual({ duplicate: 1 });
		const text = JSON.stringify(result);
		expect(text).not.toContain(IS_FIXTURE_PHARMACIST);
		expect(text).not.toContain("example.invalid");
		expect(text).not.toContain("000000-0000");
		expect(text).not.toContain("430 9500");
		const [first] = result.rows;
		expect(first).toEqual({
			lineNo: 1,
			source: "apotek",
			idScheme: "IS-APOTEK",
			nationalId: isPlaceKey(IS_PHARMACY, "Dæmaapótek Reykjavík 1"),
			professionCode: IS_PHARMACY,
			name: "Dæmaapótek Reykjavík 1",
			street: "Dæmagata 1",
			postcode: "101",
			town: "Reykjavík",
			phone: "+3544109000",
		});
		const branch = result.rows.find((row) => row.professionCode === IS_PHARMACY_BRANCH);
		expect(branch?.idScheme).toBe("IS-UTIBU");
		expect(branch?.name).toMatch(/ - lyfjaútibú [ABC] /);
		// A post town written in the dative is printed in the nominative; a dash is no phone.
		expect(result.rows.find((row) => row.postcode === "203")?.town).toBe("Kópavogur");
		expect(result.rows.find((row) => row.postcode === "800")?.town).toBe("Selfoss");
		expect(result.rows.find((row) => row.name === "Prófunarlyf Kópavogur 6")?.phone).toBeNull();
	});

	it("reads the medical centres without their company form, and a list's first phone", () => {
		const result = parseIsMedicalCentres(JSON.stringify(medicalCentres()));
		expect(result.lines).toBe(9);
		expect(result.rows.map((row) => row.name)).toEqual([
			"Dæmalæknastöðin",
			"Prófunarklíníkin",
			"Læknasetur Dæmis",
			"Sýnislæknastofur Akureyrar",
			"Dæmavaktin",
			"Prófunarskurðstofan",
			"Dæmamyndgreining",
			"Læknastofur Prófunar",
			"Sveitalæknastöð Dæmis",
		]);
		expect(result.rows.every((row) => row.professionCode === IS_MEDICAL_CENTRE)).toBe(true);
		expect(result.rows[4]?.phone).toBe("+3544749704");
		expect(result.rows[6]?.phone).toBeNull();
		expect(JSON.stringify(result)).not.toContain("example.invalid");
	});

	it("refuses an answer that is not the list", () => {
		expect(() => parseIsPharmacies("<html>")).toThrow(/not JSON/);
		expect(() => parseIsPharmacies("{}")).toThrow(/not a JSON array/);
		expect(() => parseIsMedicalCentres('[{"name":"x"}]')).toThrow(/nafn/);
		expect(parseIsMedicalCentres("[]").rows).toEqual([]);
	});

	it("keys a place by its kind and name, whatever its spaces, case or accents", () => {
		expect(nameKey("Apótekarinn  Höfða")).toBe("apotekarinnhofda");
		expect(nameKey("Lyfja Ísafirði")).toBe("lyfjaisafirdi");
		expect(nameKey("Þórshöfn - Æ")).toBe("thorshofnae");
		expect(isPlaceKey(IS_PHARMACY, "Lyfja Hafnarstræti")).toMatch(/^[0-9a-f]{10}$/);
		expect(isPlaceKey(IS_PHARMACY, "LYFJA  hafnarstræti")).toBe(
			isPlaceKey(IS_PHARMACY, "Lyfja Hafnarstræti"),
		);
		expect(isPlaceKey(IS_PHARMACY_BRANCH, "Lyfja Hafnarstræti")).not.toBe(
			isPlaceKey(IS_PHARMACY, "Lyfja Hafnarstræti"),
		);
		expect(displayName("Corpus Medica ehf.", IS_MEDICAL_CENTRE)).toBe("Corpus Medica");
		expect(displayName("Læknisfræðileg myndgreining ehf", IS_MEDICAL_CENTRE)).toBe(
			"Læknisfræðileg myndgreining",
		);
		expect(displayName("Lyfjaver ehf.", IS_PHARMACY)).toBe("Lyfjaver ehf.");
	});
});

describe("Icelandic places", () => {
	it("reads the municipalities, a merged one as its survivor, and each postcode's municipality", () => {
		const locator = fixtureLocator();
		expect(locator.municipalities.map((unit) => unit.code)).toEqual([
			"0000",
			"1000",
			"1300",
			"1400",
			"2000",
			"3000",
			"4200",
			"4607",
			"5200",
			"6000",
			"6100",
			"7400",
			"7708",
			"8200",
		]);
		expect(locator.municipalities.find((unit) => unit.code === "0000")?.name).toBe("Reykjavík");
		expect(locator.municipalities.find((unit) => unit.code === "6000")?.region).toBe("6");
		const postal = new Map(
			locator.localities.filter((item) => item.postcode).map((item) => [item.postcode, item]),
		);
		expect(postal.get("225")).toMatchObject({ name: "Álftanes", municipality: "1300" });
		expect(postal.get("640")).toMatchObject({ name: "Húsavík", municipality: "6100" });
		// Tálknafjörður's municipality merged into Vesturbyggð in 2024.
		expect(postal.get("460")).toMatchObject({ name: "Tálknafjörður", municipality: "4607" });
		expect(postal.get("101")).toMatchObject({ name: "Reykjavík", municipality: "0000" });
		// A rural postcode whose point lies at no town tells no municipality.
		expect(postal.has("500")).toBe(false);
		expect(postTownOf("Borgarfirði (eystri)")).toBe("Borgarfirði eystri");
		expect(postTownOf("Kópavogi")).toBe("Kópavogur");
	});

	it("builds the eight regions and the municipalities with their postcodes", () => {
		const rows = buildIsPlaceRows(fixtureLocator(), []);
		const regions = rows.filter((row) => row.kind === "department");
		expect(regions.map((row) => row.slug)).toEqual([
			"hofudborgarsvaedid",
			"sudurnes",
			"vesturland",
			"vestfirdir",
			"nordurland-vestra",
			"nordurland-eystra",
			"austurland",
			"sudurland",
		]);
		const commune = (code: string) =>
			rows.find((row) => row.kind === "commune" && row.code === code);
		expect(commune("6100")).toMatchObject({ slug: "nordurthing", department_code: "6" });
		expect(commune("8200")).toMatchObject({ slug: "arborg", name: "Árborg", department_code: "8" });
		expect(commune("1300")?.postcodes).toEqual(["210", "225"]);
		const names = isPlaceNameRows(fixtureLocator(), geonames());
		expect(names).toContainEqual({
			kind: "commune",
			code: "0000",
			name: "Reykjavíkurborg",
			lang: null,
		});
		expect(names).toContainEqual({ kind: "commune", code: "6100", name: "Húsavík", lang: null });
		expect(names).toContainEqual({ kind: "commune", code: "8200", name: "Selfoss", lang: null });
		expect(names).not.toContainEqual({
			kind: "commune",
			code: "0000",
			name: "Reykjavík",
			lang: null,
		});
	});

	it("places a place by its postcode, else by its town, else nowhere", () => {
		const index = buildIsPlacementIndex(fixtureLocator());
		expect(placeIsPlace({ postcode: "640", town: "Húsavík" }, index)).toMatchObject({
			code: "6100",
			placedBy: "postcode",
		});
		expect(placeIsPlace({ postcode: "104", town: "Reykjavík" }, index)).toMatchObject({
			code: "0000",
			placedBy: "town",
		});
		expect(placeIsPlace({ postcode: "500", town: "Staður" }, index)).toBeNull();
	});

	it("groups both lists into places, sites and activities, and guards them", () => {
		const rows = [
			...parseIsPharmacies(JSON.stringify(pharmacies())).rows,
			...parseIsMedicalCentres(JSON.stringify(medicalCentres())).rows,
		];
		const batch = buildIsBatch(rows, buildIsPlacementIndex(fixtureLocator()));
		expect(batch.placement).toEqual({ byPostcode: 97, byTown: 3, unplaced: 1 });
		expect(new Set(batch.sites.map((site) => site.source))).toEqual(
			new Set(["is-lyfjastofnun-apotek", "is-lyfjastofnun-laeknastodvar"]),
		);
		const site = batch.sites.find((item) => item.postcode === "640");
		expect(site).toMatchObject({ city: "Húsavík", place_code: "6100" });
		expect(site?.source_key).toMatch(/^[aul][0-9a-f]{10}$/);
		expect(batch.people.find((person) => person.name === "Dæmalæknastöðin")?.slug).toMatch(
			/^daemalaeknastodin-l[0-9a-f]{10}$/,
		);
		expect(checkIsPlaces(batch.placement)[0]?.ok).toBe(true);
		expect(checkIsPlaces({ byPostcode: 90, byTown: 0, unplaced: 10 })[0]?.ok).toBe(false);
	});

	it("guards each list: floors on a first run, changes afterwards", () => {
		const stats = (people: number, bytes = 40_000) => ({
			lines: people,
			rows: people,
			people,
			quarantined: 0,
			bytes,
		});
		expect(checkIsSource("apotek", stats(107), null).every((check) => check.ok)).toBe(true);
		expect(checkIsSource("apotek", stats(40), null).find((check) => !check.ok)?.name).toBe(
			"apotek.lines",
		);
		const shrunk = checkIsSource("apotek", stats(80), stats(107));
		expect(shrunk.find((check) => check.name === "apotek.places")).toMatchObject({
			ok: false,
			approvable: true,
		});
		expect(
			checkIsSource("laeknastodvar", stats(12, 4000), stats(13, 4000)).every((check) => check.ok),
		).toBe(true);
	});
});
