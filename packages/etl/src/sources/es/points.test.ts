import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	ES_ANCHORS,
	ES_CENTRES,
	ES_MADRID_POINTS,
	ES_POINT_CASES,
	esSheetRows,
	writeEsFixtures,
} from "../../../fixtures/generate-es";
import { utmToLonLat } from "../../lib/utm";
import { writeXlsx } from "../../lib/xlsx";
import { buildEsBatch } from "../../merge-es";
import {
	bracketAddress,
	type CandidatesFetcher,
	type CartoCandidate,
	candidateStreet,
	type EsAddress,
	esAddressKey,
	esHouseNumber,
	esQueries,
	geocodeEsAddresses,
	lookupEsAddress,
	pickCandidate,
	queryName,
	repairMojibake,
	streetScore,
} from "./cartociudad";
import {
	addressesToGeocode,
	type Centroid,
	distanceKm,
	MAX_STACK,
	municipalityKey,
	placeEsCentres,
	pointKey,
	regionalPoints,
} from "./locate";
import {
	ES_POINT_LIST_IDS,
	ES_POINT_LISTS,
	type EsPoint,
	esRegionalKey,
	parseEsPointList,
} from "./points";
import { parseRegcess } from "./regcess";
import type { EsCentre } from "./types";

const address = (over: Partial<EsAddress> = {}): EsAddress => ({
	municipality: "48020",
	city: "Bilbao",
	postcode: "48014",
	wayType: "AVDA",
	wayName: "MADARIAGA",
	number: 7,
	...over,
});

const portal = (over: Partial<CartoCandidate> = {}): CartoCandidate => ({
	type: "portal",
	address: "ETORBIDEA MADARIAGA 7, Bilbao",
	muniCode: "48020",
	portalNumber: 7,
	lng: -2.95,
	lat: 43.27,
	...over,
});

describe("CartoCiudad's addresses", () => {
	it("asks for the register's address, spelled out, with and without its type", () => {
		expect(queryName("Pº SAN GREGORIO")).toBe("PASEO SAN GREGORIO");
		expect(queryName("JOSE Mª LACASA")).toBe("JOSE MARIA LACASA");
		expect(queryName("DR. RICARDO CANO")).toBe("DOCTOR RICARDO CANO");
		expect(queryName("ALCALDE FELIPE UHAGÃ³N , CALLE/KALEA")).toBe("ALCALDE FELIPE UHAGON");
		expect(queryName("SAN MARTIN ( KL/CL )")).toBe("SAN MARTIN");
		expect(repairMojibake("REYES CATÃ³LICOS")).toBe("REYES CATóLICOS");
		expect(esHouseNumber("15")).toBe(15);
		expect(esHouseNumber("15-17")).toBe(15);
		expect(esHouseNumber("S/N")).toBeNull();
		expect(esHouseNumber("K.13,8")).toBeNull();
		expect(esHouseNumber("0")).toBeNull();
		expect(esQueries(address())).toEqual([
			{ query: "AVENIDA MADARIAGA 7, Bilbao", postcode: null },
			{ query: "MADARIAGA 7, Bilbao", postcode: null },
			{ query: "MADARIAGA 7", postcode: "48014" },
		]);
		// The municipality's article first; no number, no question.
		expect(esQueries(address({ city: "Rozas de Madrid, Las", wayType: "CALLE" }))[0]?.query).toBe(
			"CALLE MADARIAGA 7, Las Rozas de Madrid",
		);
		expect(esQueries(address({ number: null }))).toEqual([]);
		expect(esAddressKey(address())).toBe("es:48020|AVDA|MADARIAGA|7|48014");
	});

	it("reads a candidate's street, and a health service's entrance in brackets", () => {
		expect(candidateStreet("CALLE ALCALA 10, Madrid")).toBe("CALLE ALCALA");
		expect(candidateStreet("KALEA ARIZNABARRA 3 (Vitoria-Gasteiz)")).toBe("KALEA ARIZNABARRA");
		expect(candidateStreet("CALLEJA, CALLEJON ENMEDIO 19, Castelló de la Plana")).toBe(
			"CALLEJA  CALLEJON ENMEDIO",
		);
		expect(bracketAddress("CLINICA DENTAL LLORENTE [CALLE ENMEDIO 91], Castelló")).toEqual({
			street: "CALLE ENMEDIO",
			number: 91,
		});
		expect(candidateStreet("TRAVESIA NUMANCIA 4 7 C, A Bagunda (Vigo)")).toBe(
			"TRAVESIA NUMANCIA 4",
		);
		expect(candidateStreet("CALLE MAYOR")).toBe("CALLE MAYOR");
		expect(bracketAddress("CONSULTA [AVENIDA DEL PUERTO 12 B], Valencia")).toEqual({
			street: "AVENIDA DEL PUERTO",
			number: 12,
		});
		expect(bracketAddress("HOSPITAL GENERAL")).toBeNull();
		expect(bracketAddress("CONSULTA [CALLE MAYOR]")).toBeNull();
	});

	it("scores the same street 1, a longer name less, another street 0", () => {
		expect(streetScore("ALCALA", "CALLE ALCALA 10, Madrid")).toBe(1);
		expect(streetScore("ALCALA", "CALLE ALCALA DE GUADAIRA 10, Madrid")).toBe(0.5);
		expect(streetScore("ALCALA", "CALLE ALCALA GALIANO 10, Madrid")).toBe(0.5);
		expect(streetScore("ALCALA", "CALLE MAYOR 10, Madrid")).toBe(0);
		// One half of a bilingual name, and a type in the local language.
		expect(streetScore("PONENT", "CALLE PONENT / PONIENTE 13, València")).toBe(1);
		expect(streetScore("MADARIAGA", "ETORBIDEA MADARIAGA 7, Bilbao")).toBe(1);
		expect(streetScore("CONCELLO (DO)", "RUA CONCELLO DO 14, Ourense")).toBe(1);
	});

	it("takes the register's own number in its own municipality, else the nearest on its side", () => {
		const exact = pickCandidate(address(), [portal({ portalNumber: 9 }), portal()]);
		expect(exact.location).toMatchObject({ precision: "address", municipality: "48020" });
		const near = pickCandidate(address(), [
			portal({ portalNumber: 9 }),
			portal({ portalNumber: 8 }),
		]);
		expect(near.location).toMatchObject({
			precision: "street",
			label: "ETORBIDEA MADARIAGA 7, Bilbao",
		});
		// The other side of the street, too far, another street: nothing.
		expect(pickCandidate(address(), [portal({ portalNumber: 8 })]).location).toBeNull();
		expect(pickCandidate(address(), [portal({ portalNumber: 31 })]).location).toBeNull();
		expect(
			pickCandidate(address(), [portal({ address: "CALLE MAYOR 7, Bilbao" })]).location,
		).toBeNull();
		// The same number in another municipality is never taken, and is counted.
		expect(pickCandidate(address(), [portal({ muniCode: "48013" })])).toEqual({
			location: null,
			otherMunicipality: true,
		});
		// A health service's own entrance, from its place name.
		const named = pickCandidate(address({ wayType: "CALLE", wayName: "ENMEDIO", number: 91 }), [
			{
				type: "toponimo",
				address: "CLINICA DENTAL LLORENTE [CALLE ENMEDIO 91], Bilbao",
				muniCode: "48020",
				lng: -2.9,
				lat: 43.2,
			},
		]);
		expect(named.location).toMatchObject({ precision: "address", longitude: -2.9 });
		// A point outside Spain is not an answer.
		expect(pickCandidate(address(), [portal({ lng: 0, lat: 0 })]).location).toBeNull();
	});

	it("stops at the first exact answer, and asks without the type when the first finds none", async () => {
		const asked: string[] = [];
		const fetcher: CandidatesFetcher = async (query) => {
			asked.push(query);
			return query.startsWith("MADARIAGA") ? [portal()] : [];
		};
		const found = await lookupEsAddress(address(), fetcher);
		expect(found.location?.precision).toBe("address");
		expect(asked).toEqual(["AVENIDA MADARIAGA 7, Bilbao", "MADARIAGA 7, Bilbao"]);
	});

	it("asks each address once, up to the limit, and stops when the service is down", async () => {
		let asked = 0;
		const fetcher: CandidatesFetcher = async () => {
			asked++;
			return [portal()];
		};
		const addresses = [address(), address(), address({ number: 9 }), address({ number: null })];
		const all = await geocodeEsAddresses(addresses, fetcher, null);
		expect(all.stats).toMatchObject({
			addresses: 2,
			asked: 2,
			atAddress: 1,
			atStreet: 1,
			pending: 0,
		});
		// The exact number at the first question; the nearest one only after all three.
		expect(asked).toBe(4);
		const limited = await geocodeEsAddresses(addresses, fetcher, null, { limit: 1 });
		expect(limited.stats).toMatchObject({ addresses: 2, asked: 1, pending: 1 });
		const down = await geocodeEsAddresses(
			Array.from({ length: 30 }, (_, index) => address({ number: index + 1 })),
			async () => {
				throw new Error("CartoCiudad answered 503");
			},
			null,
			{ concurrency: 1 },
		);
		expect(down.unavailable).toBe("CartoCiudad answered 503");
		expect(down.stats.asked).toBe(0);
		expect(down.stats.pending).toBe(30);
	});
});

describe("the regional lists of points", async () => {
	const dir = mkdtempSync(join(tmpdir(), "apercura-es-points-"));
	writeEsFixtures(dir);
	const parse = (list: (typeof ES_POINT_LIST_IDS)[number]) =>
		parseEsPointList(list, join(dir, ES_POINT_LISTS[list].file));

	it("reads the code, the point and the municipality, and no holder or tax number", async () => {
		const madrid = await parse("es-madrid-centros");
		expect(madrid).toMatchObject({ lines: 4, unusable: 1 });
		const dental = madrid.points[0];
		const expected = utmToLonLat(ES_MADRID_POINTS.dental.x, ES_MADRID_POINTS.dental.y, 30);
		expect(dental).toMatchObject({ code: "R00001", municipalityName: "Madrid" });
		expect(dental?.longitude).toBeCloseTo(expected.longitude, 9);
		expect(dental?.latitude).toBeCloseTo(40.42, 1);
		const pharmacies = await parse("es-madrid-farmacias");
		expect(pharmacies.points).toHaveLength(1);
		expect(pharmacies.points[0]?.code).toBe(ES_ANCHORS.pharmacy);
		// Decimal commas.
		expect(pharmacies.points[0]?.longitude).toBeCloseTo(
			utmToLonLat(ES_MADRID_POINTS.pharmacy.x + 0.5, ES_MADRID_POINTS.pharmacy.y + 0.25, 30)
				.longitude,
			9,
		);
		const cyl = await parse("es-cyl-centros");
		expect(cyl.points).toEqual([
			{
				list: "es-cyl-centros",
				code: "09C139999",
				longitude: -3.696977,
				latitude: 42.343926,
				municipalityCode: null,
				municipalityName: null,
			},
		]);
		const navarra = await parse("es-navarra-farmacias");
		expect(navarra.points[0]).toMatchObject({ code: "F09999", municipalityCode: "31201" });
		const catalan = await parse("es-cat-farmacies");
		// The optician is not read.
		expect(catalan).toMatchObject({ lines: 2, unusable: 1 });
		expect(catalan.points[0]?.municipalityCode).toBe("08019");
		for (const list of ES_POINT_LIST_IDS) {
			const serialized = JSON.stringify(await parse(list));
			for (const leak of ["TITULAR", "X0000000T", "Q0000000J"])
				expect(serialized).not.toContain(leak);
		}
	});

	it("folds regional codes, and refuses a file that is not the list", async () => {
		expect(esRegionalKey("37-C22-0582")).toBe("37C220582");
		expect(esRegionalKey("ch0001")).toBe("CH0001");
		await expect(
			parseEsPointList("es-madrid-centros", join(dir, ES_POINT_LISTS["es-cyl-centros"].file)),
		).rejects.toThrow(/no column centro_nro_registro/);
	});
});

describe("where a centre is located", async () => {
	const extract = (listing: "C1" | "C2" | "E") =>
		parseRegcess(
			listing === "C1" ? "regcess-c1" : listing === "C2" ? "regcess-c2" : "regcess-e",
			writeXlsx(esSheetRows(listing), { deflate: true }),
		);
	const results = [await extract("C1"), await extract("C2"), await extract("E")];
	const rows = results.flatMap((result) => result.rows);
	const dir = mkdtempSync(join(tmpdir(), "apercura-es-locate-"));
	writeEsFixtures(dir);
	const points: EsPoint[] = [];
	for (const list of ES_POINT_LIST_IDS) {
		points.push(...(await parseEsPointList(list, join(dir, ES_POINT_LISTS[list].file))).points);
	}
	const centroids = new Map<string, Centroid>([
		["28079", { longitude: -3.691978, latitude: 40.419026 }],
		["28065", { longitude: -3.732332, latitude: 40.305551 }],
		["08019", { longitude: 2.15465, latitude: 41.394708 }],
		["08101", { longitude: 2.111387, latitude: 41.36383 }],
	]);

	it("takes a list's point by the centre's code, and sets aside one in another municipality", async () => {
		const { placements, stats } = await regionalPoints(
			rows,
			points,
			[...ES_POINT_LIST_IDS],
			[],
			centroids,
		);
		expect(placements.get(ES_POINT_CASES.madridPoint)).toMatchObject({
			kind: "point",
			precision: "address",
			source: "es-madrid-centros",
		});
		expect(placements.get(ES_POINT_CASES.madridPharmacy)).toMatchObject({
			source: "es-madrid-farmacias",
		});
		// The list says Getafe; the register, Madrid: the register wins, the point is not used.
		expect(placements.has(ES_POINT_CASES.madridOtherMunicipality)).toBe(false);
		expect(stats.lists["es-madrid-centros"]).toEqual({
			points: 3,
			joined: 2,
			used: 1,
			phones: 0,
			suspect: { municipality: 1 },
		});
		expect(stats.lists["es-cat-dentals"]).toMatchObject({
			joined: 2,
			used: 1,
			suspect: { municipality: 1 },
		});
		expect(stats.suspectSamples.municipality).toContain(ES_POINT_CASES.madridOtherMunicipality);
		// The centres no list places are asked of CartoCiudad (with a number).
		const asked = addressesToGeocode(rows, placements);
		expect(asked.some((item) => item.wayName === "ALCALA")).toBe(false);
		expect(asked.every((item) => item.number !== null)).toBe(true);
	});

	it("keeps the points of a list left out of the run", async () => {
		const { placements } = await regionalPoints(
			rows,
			points.filter((point) => point.list !== "es-madrid-centros"),
			ES_POINT_LIST_IDS.filter((list) => list !== "es-madrid-centros"),
			["es-madrid-centros"],
			centroids,
		);
		expect(placements.get(ES_POINT_CASES.madridPoint)).toEqual({ kind: "keep" });
		expect(placements.get(ES_POINT_CASES.madridPharmacy)?.kind).toBe("point");
	});

	it("sets aside a point many centres share, and a far one whose entrance is elsewhere", async () => {
		const madrid = rows.filter(
			(row) => row.communityCode === "13" && row.source !== "regcess-e" && row.regionalCode,
		);
		const shared = madrid.slice(0, MAX_STACK + 1).map(
			(row): EsPoint => ({
				list: "es-madrid-centros",
				code: row.regionalCode ?? "",
				longitude: -3.7,
				latitude: 40.42,
				municipalityCode: null,
				municipalityName: null,
			}),
		);
		const stacked = await regionalPoints(madrid, shared, ["es-madrid-centros"], [], centroids);
		expect(stacked.stats.lists["es-madrid-centros"]?.suspect).toEqual({ stack: MAX_STACK + 1 });

		// Points some 14 km from Madrid's point and nearer Getafe's: checked against the
		// municipality of their nearest entrance.
		const far = (row: EsCentre, longitude: number, latitude: number): EsPoint => ({
			list: "es-madrid-centros",
			code: row.regionalCode ?? "",
			longitude,
			latitude,
			municipalityCode: null,
			municipalityName: null,
		});
		const [inMadrid, inGetafe, unknown] = madrid.filter((row) => row.municipalityCode === "28079");
		const list = [
			far(inMadrid as EsCentre, -3.74, 40.3),
			far(inGetafe as EsCentre, -3.741, 40.301),
			far(unknown as EsCentre, -3.742, 40.302),
		];
		expect(distanceKm(centroids.get("28079") as Centroid, list[0] as EsPoint)).toBeGreaterThan(10);
		const checked = await regionalPoints(
			[inMadrid, inGetafe, unknown] as EsCentre[],
			list,
			["es-madrid-centros"],
			[],
			centroids,
			async () =>
				new Map([
					[pointKey(list[0] as EsPoint), "28079"],
					[pointKey(list[1] as EsPoint), "28065"],
				]),
		);
		// Its nearest entrance is in Madrid: a large municipality's outskirts, the point is used.
		expect(checked.placements.get((inMadrid as EsCentre).nationalId)?.kind).toBe("point");
		// In Getafe: set aside.
		expect(checked.placements.has((inGetafe as EsCentre).nationalId)).toBe(false);
		expect(checked.stats.lists["es-madrid-centros"]?.suspect).toEqual({ far: 1 });
		// Not asked (the service down): the point it has.
		expect(checked.placements.get((unknown as EsCentre).nationalId)).toEqual({ kind: "keep" });
	});

	it("locates every site: a list's point, CartoCiudad's, its municipality's, or the one it has", async () => {
		const { placements: regional } = await regionalPoints(
			rows,
			points,
			[...ES_POINT_LIST_IDS],
			[],
			centroids,
		);
		const valencia = rows.find(
			(row) => row.municipalityCode === "46250" && row.way?.number !== null,
		) as EsCentre;
		const sn = rows.find((row) => row.way?.number === null) as EsCentre;
		const pending = rows.find(
			(row) => row.municipalityCode === "41091" && row.way?.number !== null,
		) as EsCentre;
		const key = (row: EsCentre) =>
			esAddressKey({
				municipality: row.municipalityCode,
				city: row.city,
				postcode: row.postcode,
				wayType: row.way?.type ?? "",
				wayName: row.way?.name ?? "",
				number: row.way?.number ?? null,
			});
		const placements = placeEsCentres(
			rows,
			regional,
			new Map([
				[
					key(valencia),
					{
						location: {
							longitude: -0.37,
							latitude: 39.47,
							precision: "address",
							municipality: "46250",
							label: null,
						},
						otherMunicipality: false,
					},
				],
			]),
		);
		expect(placements.get(valencia.nationalId)).toMatchObject({
			kind: "point",
			source: "es-cartociudad",
		});
		expect(placements.get(sn.nationalId)).toEqual({ kind: "municipality" });
		expect(placements.get(pending.nationalId)).toEqual({ kind: "keep" });
		const batch = buildEsBatch(results, placements);
		expect(batch.sites.find((site) => site.source_key === valencia.nationalId)).toMatchObject({
			longitude: -0.37,
			latitude: 39.47,
			geo_precision: "address",
			geo_source: "es-cartociudad",
			keep_location: false,
		});
		expect(batch.sites.find((site) => site.source_key === pending.nationalId)).toMatchObject({
			longitude: null,
			keep_location: true,
		});
		expect(batch.sites).toHaveLength(ES_CENTRES.cases.length);
	});

	it("compares municipality names without their articles", () => {
		expect(municipalityKey("Rozas de Madrid, Las")).toBe(municipalityKey("Las Rozas de Madrid"));
		expect(municipalityKey("Alcalá de Henares")).toBe("ALCALA DE HENARES");
	});
});
