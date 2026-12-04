import { describe, expect, it } from "vitest";
import { readCodePointAreas } from "../gb/postcode-areas";
import { parseGeonamesPostcodes, townOf, writtenPostcode } from "./postcodes";

/** A row of GeoNames' postal codes: country, code, place, five admin fields, lat, lon, accuracy. */
const row = (country: string, code: string, name: string, lat: number, lon: number) =>
	[country, code, name, "", "", "", "", "", "", String(lat), String(lon), "4"].join("\t");

describe("GeoNames' postal codes (#366)", () => {
	it("writes each code in its market's written form", () => {
		expect(writtenPostcode("LT", "01100")).toBe("LT-01100");
		expect(writtenPostcode("LV", "LV-1050")).toBe("LV-1050");
		expect(writtenPostcode("PL", "00-950")).toBe("00-950");
		expect(writtenPostcode("CZ", "110 00")).toBe("110 00");
		expect(writtenPostcode("SK", "811 01")).toBe("811 01");
		expect(writtenPostcode("NL", "1012")).toBe("1012");
		expect(writtenPostcode("IE", "D02")).toBe("D02");
		expect(writtenPostcode("GB", "BT35")).toBe("BT35");
		// Malta's codes are their letters alone (GeoNames publishes no more).
		expect(writtenPostcode("MT", "VLT")).toBe("VLT");
		expect(writtenPostcode("MT", "VLT1")).toBeNull();
		// A row no code of the market reads (another territory's, a typo): left out.
		expect(writtenPostcode("DE", "2014")).toBeNull();
		expect(writtenPostcode("FR", "")).toBeNull();
	});

	it("names a code shared by several localities after the town they share", () => {
		expect(townOf(["Hamburg Eimsbüttel", "Hamburg Rotherbaum", "Hamburg Harvestehude"])).toBe(
			"Hamburg",
		);
		expect(townOf(["Zagreb-Trnje", "Zagreb-Donji Grad"])).toBe("Zagreb");
		expect(townOf(["Vinohrady", "Josefov", "Vinohrady"])).toBe("Vinohrady");
		expect(townOf(["Paralimni"])).toBe("Paralimni");
		expect(townOf([])).toBeNull();
	});

	it("names a code after its postal town where GeoNames writes its districts (#378)", () => {
		/** A row with its admin names, as GeoNames' Croatian and Estonian files have them. */
		const admin = (fields: string[]) => fields.join("\t");
		const zagreb = (name: string, office: string) =>
			admin(["HR", "10000", name, "Grad Zagreb", "21", "", "", office, "", "45.83", "15.98", "4"]);
		const croatia = parseGeonamesPostcodes(
			"HR",
			[
				zagreb("Zagreb-Trnje", "Zagreb"),
				zagreb("Zagreb-Gornji Grad- Medveščak", "Zagreb"),
				// A locality that is no "Zagreb-…" no longer makes the code one district's.
				zagreb("Sljeme (Medvednica-Tomislavac)", "Zagreb"),
				admin([
					"HR",
					"10257",
					"Desprim",
					"Grad Zagreb",
					"21",
					"",
					"",
					"Brezovica",
					"",
					"45.7",
					"15.9",
					"4",
				]),
				admin([
					"HR",
					"21000",
					"Split",
					"Splitsko-Dalmatinska",
					"17",
					"",
					"",
					"Split",
					"",
					"43.5",
					"16.4",
					"4",
				]),
			].join("\n"),
		);
		expect(croatia.map((point) => [point.code, point.name])).toEqual([
			["10000", "Zagreb"],
			["10257", "Brezovica"],
			["21000", "Split"],
		]);
		const district = (code: string, name: string, city: string, unit: string) =>
			admin([
				"EE",
				code,
				name,
				"Harju maakond",
				"01",
				city,
				"0784",
				unit,
				"",
				"59.44",
				"24.75",
				"6",
			]);
		const estonia = parseGeonamesPostcodes(
			"EE",
			[
				district("10111", "Põhja-Tallinna", "Tallinn", "Põhja-Tallinna linnaosa"),
				district("10111", "Kesklinna", "Tallinn", "Kesklinna linnaosa"),
				district("30328", "Järve", "Kohtla-Järve linn", "Järve linnaosa"),
				district("50090", "Tartu", "Tartu linn", "Tartu linn"),
				district("75301", "Jüri", "Rae vald", "Jüri alevik"),
			].join("\n"),
		);
		expect(estonia.map((point) => [point.code, point.name])).toEqual([
			["10111", "Tallinn"],
			["30328", "Kohtla-Järve"],
			["50090", "Tartu"],
			["75301", "Jüri"],
		]);
		// Elsewhere the locality, as before: Lyon for 69003, whose arrondissement names it.
		const france = parseGeonamesPostcodes(
			"FR",
			[
				admin([
					"FR",
					"69003",
					"Lyon",
					"Auvergne-Rhône-Alpes",
					"84",
					"Rhône",
					"69",
					"Lyon",
					"691",
					"45.75",
					"4.85",
					"5",
				]),
				admin([
					"FR",
					"69003",
					"Lyon 03",
					"Auvergne-Rhône-Alpes",
					"84",
					"Rhône",
					"69",
					"Lyon",
					"691",
					"45.76",
					"4.85",
					"5",
				]),
			].join("\n"),
		);
		expect(france.map((point) => [point.code, point.name])).toEqual([["69003", "Lyon"]]);
	});

	it("gives each code the mean point of its localities", () => {
		const points = parseGeonamesPostcodes(
			"DE",
			[
				row("DE", "20144", "Hamburg Eimsbüttel", 53.57, 9.95),
				row("DE", "20144", "Hamburg Rotherbaum", 53.59, 9.99),
				row("DE", "07743", "Jena", 50.93, 11.59),
				// No point, another country, no code of the market: left out.
				row("DE", "10115", "Berlin", 0, 0),
				row("AT", "1010", "Wien", 48.2, 16.37),
				row("DE", "999", "Nowhere", 50, 10),
				"",
			].join("\n"),
		);
		expect(points).toEqual([
			{ code: "07743", name: "Jena", x: 11.59, y: 50.93, srid: 4326, source: "geonames" },
			{
				code: "20144",
				name: "Hamburg",
				x: expect.closeTo(9.97, 6),
				y: expect.closeTo(53.58, 6),
				srid: 4326,
				source: "geonames",
			},
		]);
	});

	it("keeps only the codes asked for (Northern Ireland's, in the UK)", () => {
		const points = parseGeonamesPostcodes(
			"GB",
			[row("GB", "BT1", "Belfast", 54.6, -5.93), row("GB", "SW1A", "London", 51.5, -0.13)].join(
				"\n",
			),
			(code) => code.startsWith("BT"),
		);
		expect(points.map((point) => point.code)).toEqual(["BT1"]);
	});
});

describe("Code-Point Open's sectors and outward codes (#366)", () => {
	it("averages the units of each sector and outward code, in British National Grid", () => {
		const csv = [
			'"SW1A 1AA",10,529000,179600,"E92000001","","","","E09000033",""',
			'"SW1A 1BB",10,529200,179800,"E92000001","","","","E09000033",""',
			'"SW1A 2AA",10,530000,180000,"E92000001","","","","E09000033",""',
			// Not located: left out.
			'"SW1A 2ZZ",90,0,0,"E92000001","","","","E09000033",""',
		].join("\n");
		expect(readCodePointAreas(Buffer.from(csv))).toEqual([
			{ code: "SW1A", name: null, x: 529400, y: 179800, srid: 27700, source: "gb-codepoint" },
			{ code: "SW1A 1", name: null, x: 529100, y: 179700, srid: 27700, source: "gb-codepoint" },
			{ code: "SW1A 2", name: null, x: 530000, y: 180000, srid: 27700, source: "gb-codepoint" },
		]);
	});
});
