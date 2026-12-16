import { describe, expect, it } from "vitest";
import {
	creditedSources,
	EDITION_PATTERN,
	type EstablishmentRow,
	editionOf,
	establishmentCsvHeader,
	establishmentCsvLine,
	establishmentFeature,
	OPEN_DATA_SOURCES,
	openDataCell,
	openDataPackage,
	publishedFields,
	publishedPointSources,
	redistributableSource,
} from "./index";

/** A fictitious establishment. */
const ROW: EstablishmentRow = {
	finess: "759999101",
	name: 'PHARMACIE "DU TEST", PARIS',
	kind: "pharmacie",
	category_code: "620",
	address: "1 RUE FICTIVE",
	postcode: "75013",
	town: "PARIS",
	commune_code: "75113",
	commune_name: "Paris 13e Arrondissement",
	department_code: "75",
	department_name: "Paris",
	region_code: "11",
	region_name: "Île-de-France",
	latitude: 48.831234,
	longitude: -1.5,
	location_precision: "establishment",
	care_offered: null,
	page_url: "https://apercura.example.org/fr/etablissement/pharmacie-du-test-759999101",
	source_date: "2026-12-02",
};

const names = (fields: readonly { name: string }[]) => fields.map((field) => field.name);

describe("the allow-list of sources", () => {
	it("is closed by default", () => {
		expect(redistributableSource("FR", "finess")?.licence.id).toBe("etalab-2.0");
		expect(redistributableSource("FR", "geocoder")).toBeNull();
		expect(redistributableSource("FR", "unknown")).toBeNull();
		// The same identifier in another market is another source.
		expect(redistributableSource("DE", "finess")).toBeNull();
		expect(redistributableSource("FR", "finess", [])).toBeNull();
	});

	it("refuses the lists of people, with a reason", () => {
		for (const id of ["annuaire-sante", "ameli"]) {
			expect(redistributableSource("FR", id), id).toBeNull();
			const source = OPEN_DATA_SOURCES.find((entry) => entry.id === id);
			expect(source && !source.redistributable && source.reason, id).toBeTruthy();
		}
	});

	it("says where each licence was read", () => {
		for (const source of OPEN_DATA_SOURCES) expect(source.reference, source.id).toMatch(/^docs\//);
	});

	it("takes the fields and the points of a source away with it", () => {
		const without = OPEN_DATA_SOURCES.filter((source) => source.id !== "geo-api");
		expect(names(publishedFields())).toContain("commune_name");
		expect(names(publishedFields(without))).not.toContain("commune_name");
		expect(names(publishedFields(without))).toContain("finess");
		expect(publishedPointSources("FR")).toEqual(["finess", "centroid"]);
		expect(publishedPointSources("FR", without)).toEqual(["finess"]);
		expect(names(publishedFields([]))).toEqual(["page_url", "source_date"]);
	});

	it("credits the sources the files use, and no other", () => {
		expect(creditedSources("FR", publishedFields()).map((source) => source.id)).toEqual([
			"finess",
			"ameli-cds",
			"geo-api",
		]);
	});

	it("gives no contact and no person", () => {
		expect(names(publishedFields()).join(" ")).not.toMatch(/phone|mail|siret|rpps|first|owner/);
	});
});

describe("the CSV file", () => {
	it("neutralises what a spreadsheet would run as a formula", () => {
		expect(openDataCell("=1+1")).toBe("'=1+1");
		expect(openDataCell('=HYPERLINK("https://example.org","x")')).toBe(
			`"'=HYPERLINK(""https://example.org"",""x"")"`,
		);
		for (const sign of ["+", "-", "@", "|", "%"]) {
			expect(openDataCell(`${sign}cmd`)).toBe(`'${sign}cmd`);
		}
		// Behind a blank a spreadsheet trims.
		expect(openDataCell("\t=1+1")).toBe("'=1+1");
		expect(openDataCell("\r\n@SUM(A1)")).toBe("'@SUM(A1)");
	});

	it("keeps numbers as numbers, and a row on one line", () => {
		expect(openDataCell(-61.5)).toBe("-61.5");
		expect(openDataCell(null)).toBe("");
		expect(openDataCell("A\r\nB")).toBe("A B");
		expect(openDataCell("01000")).toBe("01000");
	});

	it("writes the fields in the header's order", () => {
		const fields = publishedFields();
		expect(establishmentCsvHeader(fields).startsWith("finess,name,kind,")).toBe(true);
		const line = establishmentCsvLine(ROW, fields);
		expect(line.startsWith('759999101,"PHARMACIE ""DU TEST"", PARIS",pharmacie,620,')).toBe(true);
		expect(line).toContain(",48.831234,-1.5,establishment,,https://");
		expect(line.endsWith(",2026-12-02\r\n")).toBe(true);
	});
});

describe("the GeoJSON file", () => {
	it("puts the longitude first, and has no geometry without a point", () => {
		const fields = publishedFields();
		const feature = JSON.parse(establishmentFeature(ROW, fields));
		expect(feature.geometry).toEqual({ type: "Point", coordinates: [-1.5, 48.831234] });
		expect(feature.properties).not.toHaveProperty("latitude");
		expect(feature.properties.name).toBe(ROW.name);
		const nowhere = { ...ROW, latitude: null, longitude: null };
		expect(JSON.parse(establishmentFeature(nowhere, fields)).geometry).toBeNull();
	});
});

describe("an edition", () => {
	it("is the month in France", () => {
		expect(editionOf(Date.parse("2026-12-31T22:59:00Z"))).toBe("2026-12");
		expect(editionOf(Date.parse("2026-12-31T23:00:00Z"))).toBe("2027-01");
		expect(EDITION_PATTERN.test("2026-12")).toBe(true);
		for (const other of ["2026-13", "2026-1", "../2026-12", "2026-12/x"]) {
			expect(EDITION_PATTERN.test(other), other).toBe(false);
		}
	});

	it("describes its files, its licence and its credits, and replaces the previous ones", () => {
		const fields = publishedFields();
		const description = openDataPackage({
			edition: "2026-12",
			createdAt: new Date("2026-12-03T10:00:00Z"),
			homepage: "https://apercura.example.org/fr/donnees-ouvertes",
			rows: 2,
			fields,
			files: [
				{
					name: "establishments.csv",
					mediaType: "text/csv; charset=utf-8",
					bytes: 9,
					sha256: "ab",
				},
				{
					name: "establishments.geojson",
					mediaType: "application/geo+json",
					bytes: 8,
					sha256: "cd",
				},
			],
			sources: creditedSources("FR", fields).map((source) => ({ ...source, date: null })),
		});
		expect(description.version).toBe("2026-12");
		expect(description.licenses[0]?.name).toBe("etalab-2.0");
		expect(description.description).toContain("replaces every previous one");
		expect(description.sources).toHaveLength(3);
		expect(description.resources.map((resource) => [resource.path, resource.hash])).toEqual([
			["establishments.csv", "sha256:ab"],
			["establishments.geojson", "sha256:cd"],
		]);
		expect(JSON.stringify(description)).toContain('"primaryKey":"finess"');
	});
});
