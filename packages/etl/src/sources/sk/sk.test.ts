import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { generateSkFixtures } from "../../../fixtures/generate-sk";
import { checkSkPlaces, checkSkSource } from "../../guards";
import { buildSkBatch } from "../../merge-sk";
import {
	bbskFacilityKey,
	checkSkLayer,
	LicenceChangedError,
	parseSkAddress,
	parseSkLayer,
	skNoticeSaysClosed,
} from "./evuc";
import {
	buildSkLocator,
	buildSkPlacementIndex,
	buildSkPlaceRows,
	placeSkRow,
	readSkPlaceSources,
	skDistrictName,
	skPlaceNameRows,
} from "./places";
import { SK_SOURCE_IDS, SK_SOURCES, type SkSourceId } from "./types";

const dir = mkdtempSync(join(tmpdir(), "apercura-sk-test-"));
generateSkFixtures(dir);
const read = (name: string) => readFileSync(join(dir, name), "utf8");
const parse = (source: SkSourceId) => parseSkLayer(source, read(SK_SOURCES[source].files.features));

describe("parseSkAddress", () => {
	it("reads the street, the postcode and the post town", () => {
		expect(parseSkAddress("Kpt.Nálepku 643/10, 96212 Detva, Slovenská republika")).toEqual({
			street: "Kpt.Nálepku 643/10",
			postcode: "962 12",
			postTown: "Detva",
		});
		expect(
			parseSkAddress(
				"Polyfunkčný dom MOYSES, Tibora Andrašovana 14486/46, 97401 Banská Bystrica, Slovenská republika",
			),
		).toEqual({
			street: "Polyfunkčný dom MOYSES, Tibora Andrašovana 14486/46",
			postcode: "974 01",
			postTown: "Banská Bystrica",
		});
	});

	it("reads an address without a postcode, and no street where there is none", () => {
		expect(parseSkAddress("Riečna 243/3,  Tomášovce, Slovenská republika")).toEqual({
			street: "Riečna 243/3",
			postcode: null,
			postTown: "Tomášovce",
		});
		expect(parseSkAddress("0,  Brodské, Slovenská republika").street).toBeNull();
		expect(
			parseSkAddress("Banská Bystrica 0,  Banská Bystrica, Slovenská republika").street,
		).toBeNull();
	});
});

describe("skNoticeSaysClosed", () => {
	it("reads the register's notices of a closure", () => {
		expect(skNoticeSaysClosed("Zariadenie bolo zrušené ku dňu 12.3.2026.")).toBe(true);
		expect(skNoticeSaysClosed(null, "MOM je zrušená")).toBe(true);
		expect(skNoticeSaysClosed("bola k 28.02.2025 ukončená činnosť ambulancie")).toBe(true);
		expect(skNoticeSaysClosed("Mimo prevádzku")).toBe(true);
	});

	it("keeps a practice whose notice says something else, or the opposite", () => {
		expect(skNoticeSaysClosed("www.gynpor.sk", null)).toBe(false);
		expect(
			skNoticeSaysClosed(
				"všeobecná ambulancia pre dospelých nebola zrušená - povolenie vydané MZ SR",
			),
		).toBe(false);
	});
});

describe("checkSkLayer", () => {
	it("accepts the regions' open licences and dates the layer by its last edit", () => {
		const info = checkSkLayer(
			"bbsk-zariadenia",
			read("sk-bbsk-zariadenia.item.json"),
			read("sk-bbsk-zariadenia.layer.json"),
		);
		expect(info).toMatchObject({ licence: "CC BY", lastEdit: "2026-11-24T16:25:00.000Z" });
		expect(
			checkSkLayer(
				"ttsk-lekarne",
				read("sk-ttsk-lekarne.item.json"),
				read("sk-ttsk-lekarne.layer.json"),
			).licence,
		).toBe("Creative Commons Attribution 4.0 International (CC BY 4.0), eVUC");
	});

	it("refuses an item that no longer names an open licence", () => {
		const item = (licenseInfo: unknown) => JSON.stringify({ licenseInfo });
		expect(() => checkSkLayer("bbsk-lekarne", item("<p>CC BY-SA</p>"), "{}")).toThrow(
			LicenceChangedError,
		);
		expect(() => checkSkLayer("bbsk-lekarne", item(""), "{}")).toThrow(LicenceChangedError);
		expect(() => checkSkLayer("ttsk-lekarne", item("<p>CC BY</p>"), "{}")).toThrow(
			LicenceChangedError,
		);
		expect(() => checkSkLayer("bbsk-lekarne", "not json", "{}")).toThrow(LicenceChangedError);
	});
});

describe("parseSkLayer", () => {
	it("reads the Banská Bystrica region's facilities, one page per facility", () => {
		const result = parse("bbsk-zariadenia");
		expect(result.lines).toBe(1_010);
		expect(result.quarantined).toEqual([]);
		// The ambulance base, the closed practice, the second row of one practice.
		expect(result.skipped).toEqual({
			"not a place patients go to": 1,
			closed: 1,
			"same facility": 1,
		});
		const doctor = result.rows[0];
		expect(doctor).toMatchObject({
			idScheme: "SK-BBSK",
			professionCode: "SK_GP",
			name: "Všeobecná ambulancia pre dospelých, MUDr. Ján Príklad, Zvolen, (Vzor Med s.r.o.)",
			street: "Príkladová 12/3",
			postcode: "960 01",
			postTown: "Zvolen",
			municipalityCode: "518158",
			phone: "+421455550101",
		});
		expect(doctor?.nationalId).toMatch(/^[0-9a-f]{10}$/);
		expect(result.rows[1]).toMatchObject({ professionCode: "SK_PAEDIATRIC_GP", phone: null });
		expect(result.counters.namedAfterDoctor).toBe(1);
		// The children's practice's only number is a mobile: left out, counted.
		expect(result.counters.mobilesLeftOut).toBe(1);
		// The second contract of the dental practice gave its phone to the first.
		const dental = result.rows.find((row) =>
			row.name.startsWith("Ambulancia zubného lekárstva, Zvolen"),
		);
		expect(dental?.phone).toBe("+421455550303");
		expect(result.rows.find((row) => row.name.includes("Sliač, (Príklad Logo"))).toMatchObject({
			street: "Riečna 243/3",
			postcode: null,
			postTown: "Sliač",
		});
	});

	it("never reads a professional representative, a mobile number or an e-mail address", () => {
		for (const source of SK_SOURCE_IDS) {
			const text = JSON.stringify(parse(source));
			expect(text).not.toMatch(/Mária Vzorová|Peter Vzor|example\.org|\+421900/);
		}
	});

	it("reads the pharmacies by their number, and Trnava's facilities with their rows' date", () => {
		const pharmacies = parse("bbsk-lekarne");
		expect(pharmacies.rows[0]).toMatchObject({
			idScheme: "SK-BBSK-LEK",
			nationalId: "99001",
			professionCode: "SK_PHARMACY",
			name: "Lekáreň Príklad",
		});
		expect(pharmacies.counters.kinds).toMatchObject({
			SK_PHARMACY_BRANCH: 17,
			SK_MEDICAL_SUPPLIES: 17,
		});
		const trnava = parse("ttsk-zariadenia");
		expect(trnava.rowsDate).toBe("2023-08-03");
		// The closed mobile sampling point is told by its notice first.
		expect(trnava.skipped).toEqual({ closed: 1 });
		expect(trnava.rows[0]).toMatchObject({
			idScheme: "SK-TTSK",
			nationalId: "990001",
			district: "Trnava",
			municipality: "Trnava",
			municipalityCode: null,
		});
		expect(parse("ttsk-lekarne").rows).toHaveLength(75);
	});

	it("keys a Banská Bystrica facility by its provider, kind, name and address", () => {
		const key = bbskFacilityKey(
			"13894",
			"chirurgická ambulancia",
			"Chirurgická",
			"Kpt.Nálepku 643/10",
		);
		expect(key).toMatch(/^[0-9a-f]{10}$/);
		expect(
			bbskFacilityKey("13894", "Chirurgická ambulancia", "chirurgická", "Kpt.Nálepku  643/10"),
		).toBe(key);
		expect(
			bbskFacilityKey("13895", "chirurgická ambulancia", "Chirurgická", "Kpt.Nálepku 643/10"),
		).not.toBe(key);
	});
});

describe("the Slovak places", () => {
	const sources = () => readSkPlaceSources(dir);

	it("names districts without Okres, with GeoNames' acute read as a caron", () => {
		expect(skDistrictName("Okres Stará Ĺubovňa")).toBe("Stará Ľubovňa");
		expect(skDistrictName("Košice I")).toBe("Košice I");
	});

	it("builds regions, districts and municipalities with their postcodes", async () => {
		const locator = buildSkLocator(await sources());
		expect(locator.districts).toHaveLength(14);
		expect(locator.municipalities.find((unit) => unit.code === "508438")).toMatchObject({
			name: "Banská Bystrica",
			district: "601",
			postcodes: ["974 01", "974 04", "974 11"],
		});
		expect(locator.postOffices).toEqual(
			[
				{ name: "Bratislava 1", postcode: "811 01", municipality: "528595" },
				{ name: "Banská Bystrica 1", postcode: "974 01", municipality: "508438" },
				{ name: "Košice 1", postcode: "040 01", municipality: "598186" },
			].sort((a, b) => a.municipality.localeCompare(b.municipality)),
		);
		const rows = buildSkPlaceRows(locator, []);
		expect(rows.filter((row) => row.kind === "region")).toHaveLength(8);
		expect(rows.find((row) => row.kind === "department" && row.code === "604")).toMatchObject({
			name: "Detva",
			slug: "detva",
			region_code: "SK032",
			parent_code: "SK032",
		});
		expect(rows.find((row) => row.kind === "commune" && row.code === "518263")).toMatchObject({
			slug: "detva",
			department_code: "604",
			region_code: "SK032",
			postcodes: ["962 12"],
		});
		expect(skPlaceNameRows(locator)).toContainEqual({
			kind: "department",
			code: "101",
			name: "Bratislava",
			lang: "sk",
		});
	});

	it("places a facility by its code, else by its name in its district, else by its postcode", async () => {
		const index = buildSkPlacementIndex(buildSkLocator(await sources()));
		const row = { municipality: "", district: "", postcode: null, municipalityCode: null };
		expect(placeSkRow({ ...row, municipalityCode: "518263" }, index)).toMatchObject({
			code: "518263",
			region: "SK032",
			placedBy: "code",
		});
		expect(
			placeSkRow({ ...row, municipality: "Dunajska streda", district: "Dunajská Streda" }, index),
		).toMatchObject({ code: "501433", region: "SK021", placedBy: "name" });
		expect(placeSkRow({ ...row, municipality: "Nikde", postcode: "962 31" }, index)).toMatchObject({
			code: "518808",
			placedBy: "postcode",
		});
		expect(placeSkRow({ ...row, municipality: "Nikde" }, index)).toBeNull();
	});

	it("places every fixture facility in its region", async () => {
		const index = buildSkPlacementIndex(buildSkLocator(await sources()));
		const batch = buildSkBatch(
			SK_SOURCE_IDS.map((source) => parse(source)),
			index,
		);
		expect(batch.placement).toMatchObject({ unplaced: 0, outsideRegion: 0 });
		expect(batch.people.every((person) => person.listing_slug)).toBe(true);
		expect(batch.sites.find((site) => site.source_key.startsWith("bl"))).toMatchObject({
			kind: "office",
			city: "Banská Bystrica",
		});
		expect(checkSkPlaces(batch.placement)[0]?.ok).toBe(true);
	});
});

describe("checkSkSource", () => {
	const stats = { lines: 3_256, rows: 2_881, people: 2_881, quarantined: 0, bytes: 3_320_469 };

	it("passes a layer like the last one, and floors an empty or truncated one", () => {
		expect(checkSkSource("bbsk-zariadenia", stats, stats).every((check) => check.ok)).toBe(true);
		const truncated = checkSkSource(
			"bbsk-zariadenia",
			{ ...stats, lines: 500, rows: 400, people: 400 },
			null,
		);
		expect(truncated.filter((check) => !check.ok).map((check) => check.name)).toEqual([
			"bbsk-zariadenia.lines",
			"bbsk-zariadenia.rows",
		]);
	});

	it("blocks, approvably, a layer that lost a fifth of its facilities", () => {
		const checks = checkSkSource(
			"bbsk-zariadenia",
			{ ...stats, rows: 2_300, people: 2_300, bytes: 2_700_000 },
			stats,
		);
		const failed = checks.filter((check) => !check.ok);
		expect(failed.map((check) => check.name)).toEqual(["bbsk-zariadenia.people"]);
		expect(failed.every((check) => check.approvable)).toBe(true);
	});
});
