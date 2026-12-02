import { describe, expect, it } from "vitest";
import {
	cbsJson,
	hospitalsXlsx,
	municipalitiesJson,
	NL_POSTS,
	pdokJson,
	pharmaciesCsv,
	postsJson,
} from "../../../fixtures/generate-nl";
import { buildNlBatch, type NlKnownPlace } from "../../merge-nl";
import { parsePharmacies } from "./apotheken";
import { parseOutOfHoursPosts, postName, postTown } from "./huisartsenposten";
import {
	addressCacheKey,
	fixtureLookup,
	locateAddresses,
	metresBetween,
	type PdokDoc,
	pdokLookup,
	rdToWgs84,
} from "./locate";
import { buildNlPlaceIndex, parseNlPlaceSources } from "./places";
import { parseHospitals } from "./ziekenhuizen";

const json = (text: string) => Buffer.from(text, "utf8");

describe("the Dutch national grid", () => {
	it("converts RD New to WGS84 within a metre or so", () => {
		// Amersfoort, the grid's origin.
		const origin = rdToWgs84(155_000, 463_000);
		expect(origin?.longitude).toBeCloseTo(5.38720621, 7);
		expect(origin?.latitude).toBeCloseTo(52.1551744, 7);
		// A post of RIVM's map at Giethoorn: PDOK's reverse search puts its nearest address
		// (Beulakerweg 125a, POINT(6.07819619 52.72694495)) 205.4 m from the same RD point.
		const giethoorn = rdToWgs84(201_877, 526_900);
		expect(giethoorn).not.toBeNull();
		if (!giethoorn) return;
		const distance = metresBetween(giethoorn, { longitude: 6.07819619, latitude: 52.72694495 });
		expect(Math.abs(distance - 205.4)).toBeLessThan(2);
		// Outside the grid's Dutch range.
		expect(rdToWgs84(0, 0)).toBeNull();
		expect(rdToWgs84(Number.NaN, 463_000)).toBeNull();
	});
});

describe("RIVM's map of GP out-of-hours posts", () => {
	it("prints a post's name as a post's, RIVM's otherwise", () => {
		expect(postName("Huisartsenpost Enschede ")).toBe("Huisartsenpost Enschede");
		expect(postName("Nijmegen")).toBe("Huisartsenpost Nijmegen");
		expect(postName("Locatie Leyweg")).toBe("Huisartsenpost Leyweg");
		expect(postName("CHPA")).toBe("Huisartsenpost CHPA");
		expect(postName("Hellegat Klaaswaal")).toBe("Huisartsenpost Hellegat Klaaswaal");
		expect(postName("Huisartsenspoedpost Oude Ijssel")).toBe("Huisartsenspoedpost Oude IJssel");
		expect(postName("SpoedzorgNU")).toBe("SpoedzorgNU");
		expect(postName("Medicamus Spoedpost")).toBe("Medicamus Spoedpost");
		expect(postName("HAP Venlo")).toBe("HAP Venlo");
		expect(postName("Het Doktershuis Haaksbergen")).toBe("Het Doktershuis Haaksbergen");
		expect(postName("Huisartsenpost IJsselland")).toBe("Huisartsenpost IJsselland");
		expect(postName("")).toBe("");
	});

	it("gives a town its apostrophe back", () => {
		expect(postTown("s-Gravenhage")).toBe("'s-Gravenhage");
		expect(postTown("s-Hertogenbosch")).toBe("'s-Hertogenbosch");
		expect(postTown("’s-Hertogenbosch")).toBe("'s-Hertogenbosch");
		expect(postTown("Sittard-Geleen")).toBe("Sittard-Geleen");
	});

	it("reads every post, its point and the map's reference month", () => {
		const result = parseOutOfHoursPosts(json(postsJson()));
		expect(result.asOf).toBe("2025-12");
		expect(result.lines).toBe(NL_POSTS.length);
		expect(result.quarantined).toEqual([]);
		expect(result.rows.map((row) => row.name)).toEqual([
			"Voorbeeld Huisartsenpost Utrecht",
			"Huisartsenpost Sneek",
			"Huisartsenpost Proefplein",
			"Huisartsenpost Proef Medisch Centrum Amsterdam",
			"Huisartsen Spoedpost Maastricht",
		]);
		// The name as RIVM writes it, which a post is matched by too.
		expect(result.rows[3]?.listName).toBe("Proef Medisch Centrum Amsterdam");
		expect(result.rows[0]?.listName).toBeUndefined();
		const [utrecht] = result.rows;
		expect(utrecht).toMatchObject({
			source: "huisartsenposten",
			idScheme: "NL-HAP",
			nationalId: "9901",
			professionCode: "NL_OUT_OF_HOURS_POST",
			street: "",
			postcode: "",
			houseNumber: null,
			town: "Utrecht",
			hospitalType: null,
		});
		expect(utrecht?.point?.longitude).toBeCloseTo(5.1805, 4);
		expect(utrecht?.point?.latitude).toBeCloseTo(52.0865, 4);
		expect(result.rows[2]?.town).toBe("'s-Gravenhage");
	});

	it("quarantines a post without a number or a point, and keeps a number once", () => {
		const posts = [
			...NL_POSTS,
			{ id: "", name: "Huisartsenpost Zonder Nummer", town: "Utrecht", x: 140833, y: 455379 },
			{ id: "9906", name: "Huisartsenpost Buitenland", town: "Utrecht", x: 0, y: 0 },
			{
				id: "9901",
				name: "Voorbeeld Huisartsenpost Utrecht",
				town: "Utrecht",
				x: 140833,
				y: 455379,
			},
		];
		const file = JSON.parse(postsJson(posts));
		// A post of the table the points leave out.
		file.table += "9907;Huisartsenpost Zonder Punt;Samenwerking;HAP alle ANW-uren;Utrecht\n";
		const result = parseOutOfHoursPosts(json(JSON.stringify(file)));
		expect(result.rows).toHaveLength(NL_POSTS.length);
		expect(result.skipped).toEqual({ duplicate: 1 });
		expect(result.quarantined.map((line) => line.reason)).toEqual([
			"no post number",
			"point outside the Netherlands",
			"no point",
		]);
	});

	it("refuses a file that is not the map", () => {
		expect(() => parseOutOfHoursPosts(json("<html></html>"))).toThrow(/not JSON/);
		expect(() => parseOutOfHoursPosts(json(JSON.stringify({ table: "x" })))).toThrow(
			/no table or points/,
		);
		const file = JSON.parse(postsJson());
		file.table = "id;Naam;Indicator;Waarde\n1;Huisartsenpost X;Samenwerking;HAP\n";
		expect(() => parseOutOfHoursPosts(json(JSON.stringify(file)))).toThrow(/no column Plaats/);
	});
});

describe("locating, placing and matching the posts", () => {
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
	const posts = parseOutOfHoursPosts(json(postsJson()));

	it("asks the location server for the address nearest a point, within a kilometre", async () => {
		const asked: string[] = [];
		const answer = (lon: number) =>
			new Response(
				JSON.stringify({
					response: {
						docs: [
							{
								type: "adres",
								postcode: "3584AB",
								huisnummer: 1,
								centroide_ll: `POINT(${lon} 52.0861)`,
								gemeentecode: "0344",
								woonplaatsnaam: "Utrecht",
							},
						],
					},
				}),
			);
		let lon = 5.1799;
		const lookup = pdokLookup("https://api.pdok.nl/bzk/locatieserver/search/v3_1/free", (async (
			url: URL | string,
		) => {
			asked.push(String(url));
			return answer(lon);
		}) as typeof fetch);
		const point = { longitude: 5.1805, latitude: 52.0865 };
		expect(await lookup({ postcode: "", houseNumber: null, point })).toMatchObject({
			precision: "address",
			municipality: "0344",
			town: "Utrecht",
		});
		expect(asked[0]).toMatch(/\/reverse\?lon=5\.1805&lat=52\.0865&type=adres&rows=1/);
		// The nearest address is 2 km away: it tells nothing.
		lon = 5.21;
		expect(await lookup({ postcode: "", houseNumber: null, point })).toBeNull();
		expect(addressCacheKey({ postcode: "", houseNumber: null, point })).toBe(
			"nl:pt:5.18050,52.08650",
		);
	});

	it("places a post where the BAG puts its point, at its point, and matches it strictly", async () => {
		const pharmacies = parsePharmacies(json(pharmaciesCsv()));
		const hospitals = await parseHospitals(hospitalsXlsx());
		const { locations } = await locateAddresses(
			[...pharmacies.rows, ...hospitals.rows, ...posts.rows],
			fixtureLookup(docs),
			null,
		);
		const batch = buildNlBatch([pharmacies, hospitals, posts], locations, index);
		expect(batch.placement.bySource.huisartsenposten).toEqual({ placed: 5, unplaced: 0 });
		expect(batch.placement.atListPoint).toBe(4);
		// The post named as RIVM's hospital at its door is that hospital: no page of its own.
		expect(batch.matching).toEqual({
			matched: 1,
			ambiguous: 0,
			pairs: [{ post: "h9904", place: "z990201" }],
		});
		const pages = batch.people.filter((person) => person.id_scheme === "NL-HAP");
		expect(pages.map((person) => person.national_id)).toEqual(["9901", "9902", "9903", "9905"]);
		expect(pages[1]).toMatchObject({
			name: "Huisartsenpost Sneek",
			listing_slug: "huisartsenpost",
			slug: "huisartsenpost-sneek-h9902",
		});
		const site = (key: string) =>
			batch.sites.find(
				(entry) => entry.source === "nl-rivm-huisartsenposten" && entry.source_key === key,
			);
		// Sneek is no municipality: the BAG places it in Súdwest-Fryslân, and names its town.
		expect(site("9902")).toMatchObject({
			city: "Sneek",
			precision: "address",
			point_source: "rivm",
			placed_by: "address",
			address_line: "",
			postcode: "",
		});
		expect(index.byCode.get("1900")?.id).toBe(site("9902")?.place_id);
		expect(site("9902")?.longitude).toBeCloseTo(5.663, 4);
		expect(site("9903")?.city).toBe("'s-Gravenhage");
		// No BAG address within a kilometre: placed by its town, at the municipality's centre.
		expect(site("9905")).toMatchObject({
			placed_by: "town",
			precision: null,
			point_source: null,
			longitude: null,
			city: "Maastricht",
		});
		expect(batch.sites.find((entry) => entry.source_key === "9904")).toBeUndefined();
		expect(batch.activities.find((entry) => entry.national_id === "9904")).toBeUndefined();
	});

	it("gives a post nothing when two places could be it, and keeps it apart from another name", async () => {
		const { locations } = await locateAddresses(posts.rows, fixtureLookup(docs), null);
		const utrecht = index.byCode.get("0344")?.id ?? -1;
		const twin = (nationalId: string, longitude: number): NlKnownPlace => ({
			idScheme: "NL-KVK",
			nationalId,
			name: "Voorbeeld huisartsenpost, Utrecht",
			placeId: utrecht,
			longitude,
			latitude: 52.0865,
		});
		const ambiguous = buildNlBatch([posts], locations, index, [
			twin("990000000201", 5.1806),
			twin("990000000202", 5.1807),
		]);
		expect(ambiguous.matching).toMatchObject({ matched: 0, ambiguous: 1 });
		expect(ambiguous.people.map((person) => person.national_id)).not.toContain("9901");
		// One place of that name, but 700 m away or in another municipality: not the post.
		const far = buildNlBatch([posts], locations, index, [twin("990000000201", 5.1905)]);
		expect(far.matching.matched).toBe(0);
		const elsewhere = buildNlBatch([posts], locations, index, [
			{ ...twin("990000000201", 5.1806), placeId: index.byCode.get("0363")?.id ?? -1 },
		]);
		expect(elsewhere.matching.matched).toBe(0);
		// The stored place of a list left out of the run counts, at its address.
		const stored = buildNlBatch([posts], locations, index, [twin("990000000201", 5.1806)]);
		expect(stored.matching).toMatchObject({ matched: 1, ambiguous: 0 });
		// A stored place at its municipality's centre (no point) is never matched.
		const centre = buildNlBatch([posts], locations, index, [
			{ ...twin("990000000201", 5.1806), longitude: null, latitude: null },
		]);
		expect(centre.matching.matched).toBe(0);
	});
});
