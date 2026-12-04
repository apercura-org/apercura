/**
 * Catalonia's own lists (#374): the care homes of its register of social services (RESES), the
 * directory of facilities that locates them, and the phones its lists give the centres REGCESS
 * gives none. Read from slices of the synthetic fixtures (`fixtures/generate-es.ts`).
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	catalanEquipamentsCsv,
	catalanPharmaciesCsv,
	ES_ANCHORS,
	ES_CARE_HOME_POINT,
	ES_CARE_HOMES,
	ES_CATALAN_PHONE,
	esSheetRows,
	resesCsv,
} from "../../../fixtures/generate-es";
import { writeXlsx } from "../../lib/xlsx";
import { buildEsBatch } from "../../merge-es";
import { type Centroid, municipalityKey, regionalPoints } from "./locate";
import {
	equipamentMunicipality,
	esNameKey,
	parseCatEquipaments,
	parseCatFarmacies,
} from "./points";
import { parseRegcess } from "./regcess";
import {
	type MunicipalityOf,
	parseReses,
	resesAddress,
	resesCareHomeType,
	resesDependency,
} from "./reses";

const dir = mkdtempSync(join(tmpdir(), "apercura-es-catalonia-"));
const file = (name: string, content: string) => {
	const path = join(dir, name);
	writeFileSync(path, content);
	return path;
};

/** The fixture's municipalities, as the run finds them by name within a province. */
const municipalityOf: MunicipalityOf = (name, province) => {
	const known: Record<string, string> = {
		"08|BARCELONA": "08019",
		[`08|${municipalityKey("L'Hospitalet de Llobregat")}`]: "08101",
	};
	return known[`${province}|${municipalityKey(name)}`] ?? null;
};

/** The first lines of RESES's fixture: the anchors, a few homes and services of the filler. */
const resesSlice = (lines: number) => resesCsv().split("\n").slice(0, lines).join("\n");

describe("Catalonia's register of social services", async () => {
	const full = await parseReses(file("reses.csv", resesCsv()), municipalityOf);
	const byId = (id: string) => full.rows.find((row) => row.nationalId === id);

	it("reads the care homes for older people, and nothing else", async () => {
		const slice = await parseReses(file("reses-slice.csv", resesSlice(6)), municipalityOf);
		expect(slice.lines).toBe(5);
		expect(slice.rows.map((row) => row.nationalId)).toEqual([
			ES_CARE_HOMES.located,
			ES_CARE_HOMES.unlocated,
			ES_CARE_HOMES.ambiguous,
		]);
		expect(slice.skipped).toEqual({ "not a care home for older people": 1 });
		expect(slice.quarantined).toEqual([
			{ lineNo: 6, reason: "unknown municipality", sample: ES_CARE_HOMES.unknownMunicipality },
		]);
		expect(byId(ES_CARE_HOMES.located)).toEqual({
			source: "es-cat-reses",
			lineNo: 2,
			nationalId: ES_CARE_HOMES.located,
			idScheme: "ES-CAT-RESES",
			professionCode: "ES_CARE_HOME",
			typeCode: "RA",
			name: "Residència Exemple",
			units: [],
			specialtyCode: null,
			street: "Carrer Ficticia, 12, baixos",
			way: { type: "", name: "Carrer Ficticia", number: 12 },
			regionalCode: null,
			postcode: "08001",
			city: "Barcelona",
			municipalityCode: "08019",
			provinceCode: "08",
			communityCode: "09",
			phone: null,
			dependency: { code: "PRIVATE", label: "Privado" },
		});
		expect(byId(ES_CARE_HOMES.unlocated)).toMatchObject({
			typeCode: "LR",
			city: "Hospitalet de Llobregat, L'",
			municipalityCode: "08101",
			street: "Plaça de la Prova, 3",
			phone: "+34933990002",
			dependency: { code: "PUBLIC", label: "Público" },
		});
		// The holder's name and tax number, the capacity and the registration date: never read.
		const serialized = JSON.stringify(full);
		for (const leak of ["Titular Ficticia", "B00000000", "2003-01-01", "Acollida"]) {
			expect(serialized).not.toContain(leak);
		}
		expect(byId(ES_CARE_HOMES.excluded)).toBeUndefined();
	});

	it("counts the whole list, and drops a number more than three services share", () => {
		expect(full.lines).toBe(5 + ES_CARE_HOMES.filler + ES_CARE_HOMES.otherServices);
		expect(full.rows).toHaveLength(3 + ES_CARE_HOMES.filler);
		expect(full.skipped["not a care home for older people"]).toBe(1 + ES_CARE_HOMES.otherServices);
		expect(full.rows.some((row) => row.phone === "+34934990000")).toBe(false);
	});

	it("refuses a file that is not the register", async () => {
		await expect(
			parseReses(file("other.csv", "Nom,Adreça\nA,B\n"), municipalityOf),
		).rejects.toThrow(/not RESES's list: no column Registre/);
	});

	it("reads its typologies, addresses and who runs a home", () => {
		expect(
			resesCareHomeType(
				"Servei de residència assistida per a gent gran de caràcter temporal o permanent",
			),
		).toBe("RA");
		expect(
			resesCareHomeType("Servei de llar residència per a gent gran de caràcter temporal"),
		).toBe("LR");
		expect(resesCareHomeType("Servei de centre de dia per a gent gran")).toBeNull();
		expect(resesCareHomeType("Servei d' habitatge tutelat per a gent gran")).toBeNull();
		expect(resesAddress("C.  Bonavista, 10-14")).toEqual({
			street: "Carrer Bonavista, 10-14",
			way: { type: "", name: "Carrer Bonavista", number: 10 },
		});
		expect(resesAddress("Pça.Doctor Robert, s/n").way).toEqual({
			type: "",
			name: "Plaça Doctor Robert",
			number: null,
		});
		expect(resesAddress("Ctr.de Berga, 10").street).toBe("Carretera de Berga, 10");
		expect(resesAddress("pol Ind. Els Pintors, 6-8").street).toBe("pol Ind. Els Pintors, 6-8");
		expect(resesAddress("")).toEqual({ street: null, way: null });
		expect(resesDependency("Entitat d'iniciativa pública")?.code).toBe("PUBLIC");
		expect(resesDependency("Entitat privada d'iniciativa mercantil")?.code).toBe("PRIVATE");
		expect(resesDependency("null")).toBeNull();
	});

	it("keys a care home's page by its RESES number", () => {
		const batch = buildEsBatch([full]);
		expect(batch.people.find((person) => person.national_id === ES_CARE_HOMES.located)).toEqual({
			id_scheme: "ES-CAT-RESES",
			national_id: ES_CARE_HOMES.located,
			name: "Residència Exemple",
			profession_code: "ES_CARE_HOME",
			primary_specialty_code: null,
			listing_slug: "residencias",
			slug: "residencia-exemple-s99001",
		});
		expect(batch.sites.find((site) => site.source_key === ES_CARE_HOMES.located)?.source).toBe(
			"es-cat-reses",
		);
	});
});

describe("Catalonia's directory of facilities and establishments", async () => {
	it("reads the care homes' points by municipality and name, never a shared name", async () => {
		const parsed = await parseCatEquipaments(file("equipaments.csv", catalanEquipamentsCsv()));
		expect(parsed).toMatchObject({ lines: 3, unusable: 2 });
		expect(parsed.points).toEqual([
			{
				list: "es-cat-equipaments",
				code: esNameKey("08019", "Residència Exemple"),
				longitude: ES_CARE_HOME_POINT.longitude,
				latitude: ES_CARE_HOME_POINT.latitude,
				municipalityCode: "08019",
				municipalityName: null,
				phone: `+34${ES_CARE_HOME_POINT.phone}`,
			},
		]);
		expect(esNameKey("08019", "Residència  Exemple")).toBe("08019|RESIDENCIA EXEMPLE");
		expect(equipamentMunicipality("80193")).toBe("08019");
		expect(equipamentMunicipality("431628")).toBe("43162");
		expect(equipamentMunicipality("")).toBeNull();
		expect(JSON.stringify(parsed)).not.toMatch(/Titular|example\.invalid|CAP Exemple/);
	});

	it("reads an establishment's phone, and gives it to a centre the register gives none", async () => {
		const pharmacies = await parseCatFarmacies(file("establiments.csv", catalanPharmaciesCsv()));
		expect(pharmacies.points).toHaveLength(1);
		expect(pharmacies.points[0]?.phone).toBe(`+34${ES_CATALAN_PHONE}`);
		const extract = await parseRegcess("regcess-e", writeXlsx(esSheetRows("E")));
		const reses = await parseReses(file("reses-full.csv", resesCsv()), municipalityOf);
		const equipaments = await parseCatEquipaments(file("equip.csv", catalanEquipamentsCsv()));
		const centroids = new Map<string, Centroid>([
			["08019", { longitude: 2.15465, latitude: 41.394708 }],
			["08101", { longitude: 2.111387, latitude: 41.36383 }],
		]);
		const rows = [...extract.rows, ...reses.rows];
		const { placements, stats } = await regionalPoints(
			rows,
			[...pharmacies.points, ...equipaments.points],
			["es-cat-farmacies", "es-cat-equipaments"],
			[],
			centroids,
		);
		expect(extract.rows.find((row) => row.nationalId === ES_ANCHORS.catalanPhone)?.phone).toBe(
			null,
		);
		expect(placements.get(ES_ANCHORS.catalanPhone)).toMatchObject({
			kind: "point",
			source: "es-cat-farmacies",
			phone: `+34${ES_CATALAN_PHONE}`,
		});
		expect(placements.get(ES_CARE_HOMES.located)).toMatchObject({
			kind: "point",
			source: "es-cat-equipaments",
			latitude: ES_CARE_HOME_POINT.latitude,
			phone: `+34${ES_CARE_HOME_POINT.phone}`,
		});
		expect(placements.has(ES_CARE_HOMES.ambiguous)).toBe(false);
		expect(stats.lists["es-cat-farmacies"]).toMatchObject({ joined: 1, used: 1, phones: 1 });
		expect(stats.lists["es-cat-equipaments"]).toMatchObject({ joined: 1, used: 1, phones: 1 });
		const batch = buildEsBatch([extract, reses], placements);
		const phoneOf = (key: string) => batch.sites.find((site) => site.source_key === key)?.phone;
		expect(phoneOf(ES_ANCHORS.catalanPhone)).toBe(`+34${ES_CATALAN_PHONE}`);
		expect(phoneOf(ES_CARE_HOMES.located)).toBe(`+34${ES_CARE_HOME_POINT.phone}`);
		// A list never replaces the register's own number.
		expect(phoneOf(ES_CARE_HOMES.unlocated)).toBe("+34933990002");
	});
});
