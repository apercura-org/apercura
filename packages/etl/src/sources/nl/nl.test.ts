import { describe, expect, it } from "vitest";
import {
	cbsJson,
	hospitalsXlsx,
	municipalitiesJson,
	NL_PHARMACIES,
	NL_PHARMACIST,
	pdokJson,
	pharmaciesCsv,
} from "../../../fixtures/generate-nl";
import { buildNlBatch } from "../../merge-nl";
import { parsePharmacies, pharmacyKey, pharmacyName, registerCsvUrl } from "./apotheken";
import {
	addressCacheKey,
	fixtureLookup,
	locateAddresses,
	locationOf,
	type PdokDoc,
	pointOf,
} from "./locate";
import { buildNlPlaceIndex, buildNlPlaceRows, parseNlPlaceSources, placeFacility } from "./places";
import { houseNumberOf, townName } from "./text";
import { parseHospitals, referenceMonth } from "./ziekenhuizen";

const csv = (text: string) => Buffer.from(text, "utf8");

describe("the IGJ register", () => {
	it("reads one page per pharmacy, never a pharmacist", () => {
		const result = parsePharmacies(csv(pharmaciesCsv()));
		expect(result.rows).toHaveLength(NL_PHARMACIES.length);
		expect(result.skipped).toEqual({ "caribbean netherlands": 1 });
		expect(result.quarantined).toEqual([]);
		const [first] = result.rows;
		expect(first).toMatchObject({
			idScheme: "NL-KVK",
			nationalId: "990000000001",
			name: "Voorbeeldapotheek Centrum",
			street: "Voorbeeldstraat 12",
			houseNumber: 12,
			postcode: "1012 AB",
			town: "Amsterdam",
			professionCode: "NL_PHARMACY",
		});
		const text = JSON.stringify(result);
		for (const word of [NL_PHARMACIST.big, NL_PHARMACIST.surname, "99000001"]) {
			expect(text).not.toContain(word);
		}
		const hospital = result.rows.find((row) => row.name.startsWith("Ziekenhuisapotheek"));
		expect(hospital?.idScheme).toBe("NL-IGJ");
		expect(hospital?.nationalId).toBe(
			pharmacyKey("3584 AB", "Proefziekenhuislaan 1", "Ziekenhuisapotheek Voorbeeld Ziekenhuis"),
		);
		expect(hospital?.nationalId).toMatch(/^[0-9a-f]{10}$/);
	});

	it("keeps a pharmacy once however many pharmacists the register lists there", () => {
		const header = pharmaciesCsv().split("\r\n")[0]?.replace(/^﻿/, "");
		const row = "1;990000000001;Apotheek A;Straat 1;1012 AB;AMSTERDAM;1;A.;;B";
		const again = "1;990000000001;Apotheek A;Straat 1;1012 AB;AMSTERDAM;2;C.;;D";
		const result = parsePharmacies(csv(`${header}\r\n${row}\r\n${again}\r\n`));
		expect(result.rows).toHaveLength(1);
		expect(result.skipped).toEqual({ "same pharmacy": 1 });
	});

	it("names a pharmacy without its company form, under the name it trades as (#357)", () => {
		expect(pharmacyName("Apotheek Vaals B.V.")).toBe("Apotheek Vaals");
		expect(pharmacyName("Apotheek Albers BV")).toBe("Apotheek Albers");
		expect(pharmacyName("Apotheek Bergh V.O.F.")).toBe("Apotheek Bergh");
		expect(pharmacyName("V.O.F. Apotheek Terwinselen")).toBe("Apotheek Terwinselen");
		expect(pharmacyName("Wolverlei Apotheek C.V.")).toBe("Wolverlei Apotheek");
		expect(pharmacyName("DocMorris N.V.")).toBe("DocMorris");
		expect(pharmacyName("Apotheek de Esdoorn B.V., locatie Borculo")).toBe(
			"Apotheek de Esdoorn, locatie Borculo",
		);
		expect(pharmacyName("Apothekersgroep Dongen V.O.F. h/o Apotheek Racamy")).toBe(
			"Apotheek Racamy",
		);
		expect(pharmacyName("apothekersgroep Hoogeveen VO.F. h.o.d.n. Apotheek Duivenstede")).toBe(
			"Apotheek Duivenstede",
		);
		expect(pharmacyName("Apo LPK B.V. | Lopikse Apotheek")).toBe("Lopikse Apotheek");
		expect(pharmacyName("Apotheek Steyl B.V., locatie Apotheek de Goede")).toBe(
			"Apotheek de Goede",
		);
		// Initials and names that only look like a form stay.
		expect(pharmacyName("Apotheek M. Cohen V.O.F.")).toBe("Apotheek M. Cohen");
		expect(pharmacyName("Apotheek CV Noord")).toBe("Apotheek CV Noord");
	});

	it("names a hospital pharmacy after its hospital, never its foundation (#357)", () => {
		expect(pharmacyName("Stichting Ziekenhuis Gelderse Vallei")).toBe(
			"Apotheek Ziekenhuis Gelderse Vallei",
		);
		expect(pharmacyName("Stichting Isala Klinieken")).toBe("Apotheek Isala Klinieken");
		expect(pharmacyName("Erasmus MC")).toBe("Apotheek Erasmus MC");
		expect(pharmacyName("Stichting Catharina Ziekenhuis, ziekenhuisapotheek")).toBe(
			"Catharina Ziekenhuis, ziekenhuisapotheek",
		);
		expect(pharmacyName("Apotheek, Stichting Protestants Christelijk Ziekenhuis Ikazia")).toBe(
			"Apotheek Protestants Christelijk Ziekenhuis Ikazia",
		);
		expect(pharmacyName("Stichting Tergooi Apotheek")).toBe("Tergooi Apotheek");
		// A pharmacy that names no hospital keeps its name.
		expect(pharmacyName("Aevita B.V.")).toBe("Aevita");
	});

	it("keys a pharmacy without an establishment number by its register name, whatever its page prints", () => {
		const header = pharmaciesCsv().split("\r\n")[0]?.replace(/^﻿/, "");
		const row = ";;Stichting Ziekenhuis Gelderse Vallei;Willy Brandtlaan 10;6716 RP;EDE;1;A.;;B";
		const [hospital] = parsePharmacies(csv(`${header}\r\n${row}\r\n`)).rows;
		expect(hospital?.name).toBe("Apotheek Ziekenhuis Gelderse Vallei");
		expect(hospital?.nationalId).toBe(
			pharmacyKey("6716 RP", "Willy Brandtlaan 10", "Stichting Ziekenhuis Gelderse Vallei"),
		);
	});

	it("refuses a file that is not the register", () => {
		expect(() => parsePharmacies(csv("a;b;c\r\n1;2;3\r\n"))).toThrow(/no column/);
		expect(() => parsePharmacies(csv(""))).toThrow(/empty file/);
	});

	it("finds the week's CSV on the register's page", () => {
		const html =
			'<a href="https://www.igj.nl/site/binaries/site-content/collections/documents/2017/08/17/register-van-gevestigde-apothekers/apothekersregister20261126.csv">CSV</a>';
		expect(registerCsvUrl(html, "https://www.igj.nl/documenten/x")).toMatch(
			/apothekersregister20261126\.csv$/,
		);
		expect(registerCsvUrl("<p>nothing</p>", "https://www.igj.nl/")).toBeNull();
	});
});

describe("RIVM's hospital locations", () => {
	it("reads every location, its kind and the reference month", async () => {
		const result = await parseHospitals(hospitalsXlsx());
		expect(result.asOf).toBe("2026-03");
		expect(result.rows).toHaveLength(5);
		expect(result.quarantined).toEqual([]);
		const clinic = result.rows.find((row) => row.nationalId === "990102");
		expect(clinic).toMatchObject({
			idScheme: "NL-RIVM",
			professionCode: "NL_OUTPATIENT_CLINIC",
			street: "Proefstraat 2-4",
			houseNumber: 2,
			postcode: "4461 RS",
			hospitalType: "Buitenpolikliniek",
		});
		const children = result.rows.find((row) => row.nationalId === "990202");
		expect(children?.professionCode).toBe("NL_HOSPITAL");
		expect(children?.town).toBe("'s-Gravenhage");
	});

	it("refuses a workbook without the locations' sheet", async () => {
		const { writeXlsxSheets } = await import("../../lib/xlsx");
		await expect(
			parseHospitals(writeXlsxSheets([{ name: "Blad1", rows: [["a"]] }])),
		).rejects.toThrow(/no sheet/);
		expect(referenceMonth("Peildatum: maart 2026")).toBe("2026-03");
		expect(referenceMonth("Peildatum onbekend")).toBeNull();
	});
});

describe("Dutch names and addresses", () => {
	it("prints the register's capitals as Dutch writes its towns", () => {
		expect(townName("AALSMEER")).toBe("Aalsmeer");
		expect(townName("ALPHEN AAN DEN RIJN")).toBe("Alphen aan den Rijn");
		expect(townName("'S-HERTOGENBOSCH")).toBe("'s-Hertogenbosch");
		expect(townName("IJMUIDEN")).toBe("IJmuiden");
		expect(townName("DEN HAAG")).toBe("Den Haag");
		expect(townName("'s-Gravenhage")).toBe("'s-Gravenhage");
	});

	it("reads the house number an address is located by", () => {
		expect(houseNumberOf("Drie Kolommenplein 1 A")).toBe(1);
		expect(houseNumberOf("Poldermeesterplein 16 -18")).toBe(16);
		expect(houseNumberOf("Heidelberglaan 100 Kamer D00.204")).toBe(100);
		expect(houseNumberOf("2e Kruisstraat 4")).toBe(4);
		expect(houseNumberOf("Postbus")).toBeNull();
	});
});

describe("locating and placing", () => {
	const docs = JSON.parse(pdokJson()) as PdokDoc[];
	const places = parseNlPlaceSources(JSON.parse(cbsJson()), JSON.parse(municipalitiesJson()));
	const index = buildNlPlaceIndex(
		places.municipalities.map((unit, id) => ({
			id,
			code: unit.code,
			name: unit.name,
			provinceCode: unit.province,
			longitude: unit.longitude,
			latitude: unit.latitude,
		})),
	);

	it("reads the location server's points inside the Netherlands only", () => {
		expect(pointOf("POINT(4.75100886 52.26676359)")).toEqual({
			longitude: 4.75100886,
			latitude: 52.26676359,
		});
		expect(pointOf("POINT(-68.27 12.15)")).toBeNull();
		expect(locationOf({ type: "postcode", centroide_ll: "POINT(4.9 52.37)" })?.precision).toBe(
			"street",
		);
	});

	it("locates an address, else its postcode, and caches nothing offline", async () => {
		const lookup = fixtureLookup(docs);
		const { locations, stats } = await locateAddresses(
			[
				{ postcode: "1012 AB", houseNumber: 12 },
				{ postcode: "3011 KL", houseNumber: 99 },
				{ postcode: "9999 ZZ", houseNumber: 1 },
			],
			lookup,
			null,
		);
		expect(stats).toMatchObject({
			addresses: 3,
			asked: 3,
			atAddress: 1,
			atPostcode: 1,
			notFound: 1,
		});
		expect(locations.get(addressCacheKey({ postcode: "1012 AB", houseNumber: 12 }))).toMatchObject({
			precision: "address",
			municipality: "0363",
			town: "Amsterdam",
		});
	});

	it("builds the provinces and municipalities, slugs unique within a province", () => {
		const rows = buildNlPlaceRows(places, []);
		expect(rows.filter((row) => row.kind === "department")).toHaveLength(12);
		const hague = rows.find((row) => row.code === "0518");
		expect(hague).toMatchObject({ slug: "s-gravenhage", department_code: "28", kind: "commune" });
		expect(rows.find((row) => row.code === "1900")?.slug).toBe("sudwest-fryslan");
		expect(rows.find((row) => row.code === "21")?.slug).toBe("fryslan");
	});

	it("places by the municipality the BAG names, else by a municipality's name", () => {
		const helle = placeFacility(
			{
				longitude: 4.13,
				latitude: 51.83,
				precision: "address",
				municipality: "1992",
				town: "Hellevoetsluis",
			},
			"Hellevoetsluis",
			index,
		);
		expect(helle?.place.name).toBe("Voorne aan Zee");
		expect(helle?.placedBy).toBe("address");
		expect(placeFacility(null, "Utrecht", index)?.placedBy).toBe("town");
		expect(placeFacility(null, "Hellevoetsluis", index)).toBeNull();
	});

	it("builds one page, site and activity per place of care", async () => {
		const pharmacies = parsePharmacies(csv(pharmaciesCsv()));
		const hospitals = await parseHospitals(hospitalsXlsx());
		const { locations } = await locateAddresses(
			[...pharmacies.rows, ...hospitals.rows],
			fixtureLookup(docs),
			null,
		);
		const batch = buildNlBatch([pharmacies, hospitals], locations, index);
		expect(batch.people).toHaveLength(pharmacies.rows.length + hospitals.rows.length);
		expect(batch.placement.unplaced).toBe(0);
		expect(batch.placement.atPostcode).toBe(1);
		const centrum = batch.people.find((person) => person.national_id === "990000000001");
		expect(centrum?.slug).toBe("voorbeeldapotheek-centrum-a990000000001");
		expect(centrum?.listing_slug).toBe("apotheek");
		const sneek = batch.sites.find((site) => site.source_key === "990000000010");
		expect(sneek?.city).toBe("Sneek");
		expect(index.byCode.get("1900")?.id).toBe(sneek?.place_id);
	});
});
