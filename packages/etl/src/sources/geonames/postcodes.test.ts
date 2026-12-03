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
