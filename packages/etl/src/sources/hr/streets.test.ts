import { describe, expect, it } from "vitest";
import {
	addressesArchive,
	districtsArchive,
	geonamesExtract,
	HR_FIXTURE_PLACES_DATE,
	pharmacyRows,
	postcodesFile,
} from "../../../fixtures/generate-hr";
import { HTRS96_TM, laeaEuropeToLonLat, transverseMercatorToLonLat } from "../../lib/utm";
import { writeXls } from "../../lib/xls";
import { buildHrBatch } from "../../merge-hr";
import { parsePharmacyList } from "./facilities";
import { HrLocatorIndex } from "./locate";
import { buildHrLocator, buildHrLocatorStreets } from "./places";
import {
	districtOfNumber,
	HrStreetIndex,
	splitStreetLine,
	streetMatch,
	streetWords,
} from "./streets";

const DONJI_GRAD = "8531816";
const TRESNJEVKA_SJEVER = "8531826";
const NOVI_ZAGREB_ZAPAD = "8531825";

const locatorWithStreets = async () => {
	const locator = buildHrLocator({
		date: HR_FIXTURE_PLACES_DATE,
		geonames: geonamesExtract(),
		postcodes: postcodesFile(),
	});
	const register = await buildHrLocatorStreets(locator, {
		addresses: addressesArchive(),
		districts: districtsArchive(),
	});
	locator.streets = register.streets;
	return locator;
};

describe("the projections of the registers' coordinates", () => {
	it("reads ETRS89-LAEA and HTRS96/TM as longitudes and latitudes", () => {
		// EPSG's worked example for ETRS89-LAEA (Guidance Note 7-2): 50° N, 5° E.
		const laea = laeaEuropeToLonLat(3_962_799.45, 2_999_718.85);
		expect(laea.longitude).toBeCloseTo(5, 6);
		expect(laea.latitude).toBeCloseTo(50, 6);
		// HTRS96/TM's central meridian, on the equator's false northing.
		const tm = transverseMercatorToLonLat(500_000, 5_073_000, HTRS96_TM);
		expect(tm.longitude).toBeCloseTo(16.5, 9);
		expect(tm.latitude).toBeCloseTo(45.8, 1);
	});
});

describe("Zagreb's streets", () => {
	it("keeps each street's district, and the house numbers of a street across districts", async () => {
		const { streets } = await locatorWithStreets();
		expect([...(streets?.districts ?? [])].sort()).toEqual(
			[DONJI_GRAD, TRESNJEVKA_SJEVER, NOVI_ZAGREB_ZAPAD].sort(),
		);
		const zagreb = streets?.zagreb.Zagreb ?? {};
		const district = (value: number | number[] | undefined) =>
			typeof value === "number" ? streets?.districts[value] : value;
		expect(district(zagreb["Uzorna cesta"])).toBe(NOVI_ZAGREB_ZAPAD);
		expect(district(zagreb["Ulica Ivana Uzorka"])).toBe(DONJI_GRAD);
		expect(Array.isArray(zagreb["Primjerna ulica"])).toBe(true);
		// Zagreb County's settlements keep their streets' names, not their numbers.
		expect(streets?.around["velika gorica"]).toEqual(["Zagrebačka ulica"]);
		// Never a point: a practice stays at its district's.
		expect(JSON.stringify(streets)).not.toMatch(/45\.\d{3}/);
	});

	it("reads a house number's district, or none it cannot tell", () => {
		const districts = ["a", "b"];
		// Odd numbers in a, even in b, up to 20.
		const pairs = [1, 0, 2, 1, 3, 0, 4, 1, 19, 0, 20, 1];
		expect(districtOfNumber(1, null, districts)).toBe("b");
		expect(districtOfNumber(pairs, 3, districts)).toBe("a");
		expect(districtOfNumber(pairs, 4, districts)).toBe("b");
		// A number the register lacks, between two of its side in one district.
		expect(districtOfNumber(pairs, 11, districts)).toBe("a");
		// Past the street's end, within reach; then too far.
		expect(districtOfNumber(pairs, 24, districts)).toBe("b");
		expect(districtOfNumber(pairs, 60, districts)).toBeNull();
		// No number on a street across districts, or a number in both.
		expect(districtOfNumber(pairs, null, districts)).toBeNull();
		expect(districtOfNumber([5, 0, 5, 1], 5, districts)).toBeNull();
	});

	it("reads the lists' ways of writing a street", () => {
		const match = (written: string, register: string) =>
			streetMatch(streetWords(written), streetWords(register));
		expect(match("Avenija Gojka Šuška", "Avenija Gojka Šuška")).toBe(0);
		expect(match("KIŠPATIĆEVA", "Kišpatićeva ulica")).toBe(0);
		expect(match("Av. G. Šuška", "Avenija Gojka Šuška")).toBe(1);
		expect(match("Kišpatićeva", "Ulica Mije Kišpatića")).toBe(2);
		expect(match("Slavenskog", "Slavenskoga ulica")).toBe(1);
		expect(match("Trg bana Jelačića", "Trg bana Josipa Jelačića")).toBe(2);
		expect(match("Ilica", "Ulica Ivana Uzorka")).toBeNull();
		expect(
			streetMatch(streetWords("Mirogojska", true), streetWords("Mirogojska cesta", true)),
		).toBe(0);
		expect(splitStreetLine("KIŠPATIĆEVA 12")).toEqual({ street: "KIŠPATIĆEVA", number: "12" });
		expect(splitStreetLine("Fra Grge Martića 63/a")).toEqual({
			street: "Fra Grge Martića",
			number: "63/a",
		});
		expect(splitStreetLine("Sveti Duh")).toEqual({ street: "Sveti Duh", number: null });
	});

	it("finds a street of Zagreb as a list writes it, and tells when a town lacks one", async () => {
		const locator = await locatorWithStreets();
		const index = new HrStreetIndex(locator.streets ?? { districts: [], zagreb: {}, around: {} });
		expect(index.district("UZORKOVA", "2")).toEqual({ code: DONJI_GRAD, exact: false });
		expect(index.district("Primjerna ulica", "14")).toEqual({
			code: TRESNJEVKA_SJEVER,
			exact: true,
		});
		expect(index.district("Primjerna ulica", null)).toBeNull();
		expect(index.district("Nepoznata ulica", "1")).toBeNull();
		expect(index.lacksStreet("Velika Gorica", "Avenija Velika Gorica")).toBe(true);
		expect(index.lacksStreet("Velika Gorica", "Zagrebačka")).toBe(false);
		// A town the register lists no street in: nothing to tell.
		expect(index.lacksStreet("Bjelovar", "Avenija Velika Gorica")).toBe(false);
	});
});

describe("Zagreb's institutions", () => {
	it("puts each in the district of its street, else in the City of Zagreb", async () => {
		const index = new HrLocatorIndex(await locatorWithStreets());
		const zagreb = (line: string, settlement = "ZAGREB") =>
			index.locate({ office: "", settlement, municipality: settlement, line, postcode: "10000" });
		expect(zagreb("Primjerna ulica 3")).toMatchObject({
			commune: DONJI_GRAD,
			county: "21",
			by: "street",
			settlement: "Zagreb",
		});
		expect(zagreb("PRIMJERNA ULICA 14", "GRAD ZAGREB")).toMatchObject({
			commune: TRESNJEVKA_SJEVER,
			by: "street",
		});
		expect(zagreb("Nepoznata ulica 1")).toMatchObject({ commune: null, county: "21", by: "city" });
		// A doctor's list names the district: it stays the list's.
		expect(
			index.locate({
				office: "PU Zagreb",
				settlement: "ZAGREB",
				municipality: "DONJI GRAD",
				street: "Primjerna ulica",
				number: "14",
			}),
		).toMatchObject({ commune: DONJI_GRAD, by: "settlement" });
		// The same street outside the Zagreb office's counties is not Zagreb's.
		expect(
			index.locate({
				office: "PU Split",
				settlement: "SPLIT",
				municipality: "SPLIT",
				street: "Primjerna ulica",
				number: "3",
			}),
		).toMatchObject({ commune: "3190259" });
	});

	it("moves a pharmacy whose list wrote its street's words as its town into Zagreb", async () => {
		const index = new HrLocatorIndex(await locatorWithStreets());
		const pharmacies = parsePharmacyList(
			writeXls([{ name: "LJEKARNE", rows: pharmacyRows() }], { sstLimit: 2048 }),
		);
		const batch = buildHrBatch([], index, [pharmacies]);
		const site = (line: string) => batch.sites.find((item) => item.address_line === line);
		expect(site("Primjerna ulica 3")).toMatchObject({
			commune: DONJI_GRAD,
			county: "21",
			postcode: "10000",
		});
		expect(site("Primjerna ulica 14")).toMatchObject({ commune: TRESNJEVKA_SJEVER });
		expect(site("Nepoznata ulica 1")).toMatchObject({ commune: null, county: "21" });
		// Avenija Velika Gorica 5 is a Zagreb street: not Velika Gorica's, nor its post office.
		expect(site("Avenija Velika Gorica 5")).toMatchObject({
			commune: TRESNJEVKA_SJEVER,
			county: "21",
			settlement: "Zagreb",
			postcode: null,
		});
		// A pharmacy at a street Velika Gorica has stays there.
		expect(
			index.locate({
				office: "Zagreb",
				settlement: "Velika Gorica",
				municipality: "Velika Gorica",
				street: "Zagrebačka",
				number: "2",
			}),
		).toMatchObject({ commune: "3188243", county: "1" });
	});
});
