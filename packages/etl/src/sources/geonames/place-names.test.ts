import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fiPlaceNameRows } from "../fi/places";
import { iePlaceNameRows } from "../ie/places";
import {
	GEONAMES_MARKETS,
	type GeonamesLocality,
	geonamesNameRows,
	nameGroupKey,
	parseGeonames,
	readGeonames,
} from "./place-names";

const FIXTURES = join(import.meta.dirname, "..", "..", "..", "fixtures", "geonames");

/** A line of a GeoNames country extract. */
const feature = (
	id: number,
	name: string,
	code: string,
	admin: [string, string, string],
	population: number,
	featureClass = "P",
	country = "SE",
) =>
	[
		id,
		name,
		name,
		"",
		"57.6",
		"18.3",
		featureClass,
		code,
		country,
		"",
		...admin,
		"",
		population,
		"",
		"0",
		"Europe/Stockholm",
		"2026-11-01",
	].join("\t");

/** A line of a GeoNames alternate names file. */
const alternate = (id: number, lang: string, name: string, historic = "") =>
	[id * 10, id, lang, name, "", "", "", historic, "", ""].join("\t");

describe("GeoNames' localities", () => {
	const extract = [
		feature(1, "Visby", "PPLA", ["09", "0980", ""], 23_402),
		feature(2, "Södermalm", "PPLX", ["26", "0180", ""], 127_323),
		// A hamlet: under 500 people and no seat.
		feature(3, "Södermalm", "PPLX", ["22", "2281", ""], 0),
		// A seat is kept whatever its population.
		feature(4, "Mölnlycke", "PPLA2", ["28", "1401", ""], 0),
		// Not a populated place; another country's.
		feature(5, "Gotland", "ADM2", ["09", "0980", ""], 61_000, "A"),
		feature(6, "Mariehamn", "PPLA", ["", "", ""], 11_000, "P", "AX"),
	].join("\n");
	const names = [
		alternate(1, "ru", "Висбю"),
		alternate(1, "iata", "VBY"),
		alternate(1, "link", "https://en.wikipedia.org/wiki/Visby"),
		alternate(1, "de", "Wisby", "1"),
		alternate(1, "ja", "ヴィスビュー"),
		alternate(1, "", "VBY"),
		alternate(2, "sv", "Söder"),
		alternate(2, "sv", "Södermalm"),
	].join("\n");

	it("reads the populated places of 500 people or a seat, with their names in the languages kept", () => {
		const localities = parseGeonames("SE", extract, names);
		expect(localities.map((locality) => [locality.name, locality.admin[1]])).toEqual([
			["Visby", "0980"],
			["Södermalm", "0180"],
			["Mölnlycke", "1401"],
		]);
		// Codes, links, historic names and languages nobody types here are left out.
		expect(localities[0]?.names).toEqual([
			{ name: "Visby", lang: null },
			{ name: "Висбю", lang: "ru" },
		]);
		expect(localities[1]?.names.map((entry) => entry.name)).toEqual(["Södermalm", "Söder"]);
	});

	it("refuses an extract without a populated place", () => {
		expect(() =>
			parseGeonames("SE", feature(5, "Gotland", "ADM2", ["", "", ""], 1, "A"), ""),
		).toThrow(/no populated place/);
	});

	const locality = (id: number, name: string, population: number): GeonamesLocality => ({
		id,
		name,
		longitude: 0,
		latitude: 0,
		admin: ["", "", "", ""],
		population,
		names: [{ name, lang: null }],
	});

	it("gives a name several places share to the largest at ten times the next, else to each", () => {
		const localities = [
			locality(1, "Södermalm", 127_323),
			locality(2, "Södermalm", 1_200),
			locality(3, "Berg", 600),
			locality(4, "Berg", 550),
		];
		const targets = new Map([
			[1, { kind: "commune" as const, code: "0180" }],
			[2, { kind: "commune" as const, code: "1488" }],
			[3, { kind: "commune" as const, code: "1440" }],
			[4, { kind: "commune" as const, code: "1490" }],
		]);
		expect(geonamesNameRows(localities, targets, nameGroupKey)).toEqual([
			{ kind: "commune", code: "0180", name: "Södermalm", lang: null },
			{ kind: "commune", code: "1440", name: "Berg", lang: null },
			{ kind: "commune", code: "1490", name: "Berg", lang: null },
		]);
	});

	it("reads Norway's towns with their municipality's number, the code its places carry (#278)", async () => {
		expect(GEONAMES_MARKETS.NO).toEqual({ container: { admin: 2, kind: "commune" } });
		const localities = await readGeonames(FIXTURES, "NO");
		// A seat without a population is kept (Sandvika, Bærum's), a hamlet of its name is not.
		expect(localities.map((entry) => [entry.name, entry.admin[1]])).toEqual([
			["Jessheim", "3209"],
			["Sandvika", "3201"],
			["Kirkenes", "5605"],
		]);
		expect(localities[2]?.names.map((entry) => entry.name)).toEqual([
			"Kirkenes",
			"Kirkkoniemi",
			"Girkonjárga",
		]);
	});

	it("groups spellings by their letters, each script apart", () => {
		expect(nameGroupKey("Mölnlycke")).toBe(nameGroupKey("MOLNLYCKE"));
		expect(nameGroupKey("Нарва")).not.toBe(nameGroupKey("Narva"));
	});
});

describe("the other names the places imports give", () => {
	it("are Finland's Swedish names where they differ", () => {
		expect(
			fiPlaceNameRows({
				municipalities: [
					{
						code: "905",
						name: "Vaasa",
						nameSv: "Vasa",
						county: "",
						region: "",
						longitude: null,
						latitude: null,
					},
					{
						code: "091",
						name: "Helsinki",
						nameSv: "Helsingfors",
						county: "",
						region: "",
						longitude: null,
						latitude: null,
					},
					{
						code: "837",
						name: "Tampere",
						nameSv: "Tampere",
						county: "",
						region: "",
						longitude: null,
						latitude: null,
					},
				],
			} as never),
		).toEqual([
			{ kind: "commune", code: "905", name: "Vasa", lang: "sv" },
			{ kind: "commune", code: "091", name: "Helsingfors", lang: "sv" },
		]);
	});

	it("are Ireland's towns' localities", () => {
		expect(iePlaceNameRows([{ code: "02341", aliases: ["Tallaght", "Tamhlacht"] }])).toEqual([
			{ kind: "commune", code: "02341", name: "Tallaght", lang: null },
			{ kind: "commune", code: "02341", name: "Tamhlacht", lang: null },
		]);
	});
});
