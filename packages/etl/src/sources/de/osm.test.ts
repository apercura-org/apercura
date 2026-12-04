import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DE_ID_SCHEMES, deFacilitySlug, parseDeFacilitySegment } from "@apercura/core";
import { deOsmObject } from "@apercura/core/country";
import {
	DE_DENTAL_PRACTICE,
	DE_ENT_PRACTICE,
	DE_GP_PRACTICE,
	DE_GYNAECOLOGY_PRACTICE,
	DE_INTERNAL_MEDICINE_PRACTICE,
	DE_MEDICAL_PRACTICE,
	DE_PAEDIATRIC_PRACTICE,
	DE_PHYSIOTHERAPY_PRACTICE,
	DE_PSYCHOTHERAPY_PRACTICE,
	DE_UROLOGY_PRACTICE,
} from "@apercura/core/taxonomy";
import { describe, expect, it } from "vitest";
import { DE_OSM_PRACTICES, osmExtract } from "../../../fixtures/generate-de-osm";
import {
	type DeBatch,
	NeighbourIndex,
	osmDuplicates,
	sameFacilityName,
	withoutOsm,
} from "../../merge-de";
import {
	deOsmPracticeKind,
	fetchOsmExtract,
	fieldOfName,
	osmFields,
	osmPracticeName,
	osmWebsite,
	overpassQuery,
	parseOsm,
	parseOsmExtractText,
	readOverpassAnswer,
	serializeOsmExtract,
} from "./osm";

const FIXTURE = join(import.meta.dirname, "..", "..", "..", "fixtures", "de", "osm_de.json");

const kindOf = (tags: Record<string, string>) => {
	const kind = deOsmPracticeKind(tags);
	return "skip" in kind ? `skip: ${kind.skip}` : kind.kind;
};

describe("OpenStreetMap's practices in Germany (#376)", () => {
	it("files a practice under its field, as its tags or its name give it", () => {
		expect(kindOf({ amenity: "doctors", "healthcare:speciality": "general" })).toBe(DE_GP_PRACTICE);
		expect(kindOf({ healthcare: "doctor", "healthcare:speciality": "Allgemeinmedizin" })).toBe(
			DE_GP_PRACTICE,
		);
		// A general practitioner who is an internist is a general practice.
		expect(kindOf({ amenity: "doctors", "healthcare:speciality": "internal;general" })).toBe(
			DE_GP_PRACTICE,
		);
		expect(kindOf({ amenity: "doctors", "healthcare:speciality": "cardiology;internal" })).toBe(
			DE_INTERNAL_MEDICINE_PRACTICE,
		);
		expect(kindOf({ amenity: "doctors", "healthcare:speciality": "Gynecology; Obstetrics" })).toBe(
			DE_GYNAECOLOGY_PRACTICE,
		);
		expect(kindOf({ amenity: "doctors", "healthcare:speciality": "urology" })).toBe(
			DE_UROLOGY_PRACTICE,
		);
		// A psychiatrist is a doctor, never a psychotherapist's practice.
		expect(
			kindOf({ amenity: "doctors", "healthcare:speciality": "psychiatry;psychotherapy" }),
		).toBe(DE_MEDICAL_PRACTICE);
		expect(kindOf({ amenity: "doctors", "healthcare:speciality": "psychotherapy" })).toBe(
			DE_PSYCHOTHERAPY_PRACTICE,
		);
		expect(kindOf({ amenity: "dentist", "healthcare:speciality": "orthodontics" })).toBe(
			DE_DENTAL_PRACTICE,
		);
		expect(kindOf({ healthcare: "dentist" })).toBe(DE_DENTAL_PRACTICE);
		expect(kindOf({ healthcare: "psychotherapist", name: "Praxis Probe" })).toBe(
			DE_PSYCHOTHERAPY_PRACTICE,
		);
		expect(kindOf({ healthcare: "physiotherapist", amenity: "doctors" })).toBe(
			DE_PHYSIOTHERAPY_PRACTICE,
		);
		// Without a field: the name's words, else a doctor's practice.
		expect(kindOf({ amenity: "doctors", name: "Praxis für Frauenheilkunde Probe" })).toBe(
			DE_GYNAECOLOGY_PRACTICE,
		);
		expect(kindOf({ amenity: "doctors", name: "HNO-Praxis Beispiel" })).toBe(DE_ENT_PRACTICE);
		expect(kindOf({ amenity: "doctors", name: "Kinder- und Jugendärzte am Markt" })).toBe(
			DE_PAEDIATRIC_PRACTICE,
		);
		expect(kindOf({ amenity: "doctors", name: "Innere und Allgemeinmedizin Probe" })).toBe(
			DE_GP_PRACTICE,
		);
		expect(kindOf({ amenity: "doctors", name: "Dr. med. Erika Probefrau" })).toBe(
			DE_MEDICAL_PRACTICE,
		);
		// A field the tag names wins over the name's words.
		expect(
			kindOf({ amenity: "doctors", "healthcare:speciality": "urology", name: "Hausarzt Probe" }),
		).toBe(DE_UROLOGY_PRACTICE);
	});

	it("leaves out what is no practice", () => {
		expect(kindOf({ amenity: "hospital", healthcare: "doctor" })).toBe(
			"skip: not a practice (hospital)",
		);
		expect(kindOf({ amenity: "doctors", healthcare: "laboratory" })).toBe(
			"skip: not a practice (laboratory)",
		);
		expect(kindOf({ amenity: "doctors", name: "Heilpraktikerin Probe" })).toBe(
			"skip: not a practice (name)",
		);
		expect(kindOf({ amenity: "doctors", name: "Tierarztpraxis Probe" })).toBe(
			"skip: not a practice (name)",
		);
		expect(kindOf({ amenity: "doctors", disused: "yes" })).toBe("skip: disused");
		expect(kindOf({ amenity: "doctors", name: "Ärztehaus am Markt" })).toBe(
			"skip: building of practices",
		);
		expect(kindOf({ amenity: "doctors", name: "Zentrale Notaufnahme" })).toBe(
			"skip: not a practice (name)",
		);
		expect(kindOf({ amenity: "doctors", name: "Dr. med. dent. Probe" })).toBe(DE_DENTAL_PRACTICE);
	});

	it("reads the fields' spellings and the names' words", () => {
		expect(osmFields("innere_medizin; Kardiologie")).toEqual(["internal"]);
		expect(osmFields("ENT;hno")).toEqual(["otolaryngology"]);
		expect(osmFields("pediatrics,dermatology")).toEqual(["paediatrics", "dermatology"]);
		expect(osmFields("naturopathy;homeopathy")).toEqual([]);
		expect(osmFields(undefined)).toEqual([]);
		expect(fieldOfName("Zahnärztin Dr. Probe")).toBe("dentistry");
		expect(fieldOfName("Augenarztpraxis am Dom")).toBe("ophthalmology");
		expect(fieldOfName("Praxis für Psychiatrie und Psychotherapie")).toBe("psychiatry");
		expect(fieldOfName("Gemeinschaftspraxis Probe")).toBeNull();
	});

	it("names a practice as mapped, without a partnership's legal form", () => {
		expect(osmPracticeName("  Dr. med. Erika   Probefrau ")).toBe("Dr. med. Erika Probefrau");
		expect(osmPracticeName("Gemeinschaftspraxis Probe GbR")).toBe("Gemeinschaftspraxis Probe");
		expect(osmPracticeName("Zahnärzte am Markt PartG mbB")).toBe("Zahnärzte am Markt");
		expect(osmPracticeName("MVZ Fiktiv GmbH")).toBe("MVZ Fiktiv");
	});

	it("keeps a web address only, with its scheme", () => {
		expect(osmWebsite({ website: "www.praxis-probe.example" })).toBe(
			"https://www.praxis-probe.example/",
		);
		expect(osmWebsite({ "contact:website": "http://praxis.example/kontakt" })).toBe(
			"http://praxis.example/kontakt",
		);
		expect(osmWebsite({ website: "https://a.example;https://b.example" })).toBe(
			"https://a.example/",
		);
		expect(osmWebsite({ website: "praxis@probe.example" })).toBeNull();
		expect(osmWebsite({ website: "siehe Aushang" })).toBeNull();
		expect(osmWebsite({ website: "ftp://praxis.example" })).toBeNull();
		expect(osmWebsite({})).toBeNull();
	});

	it("cuts an Overpass answer down to points and the tags a page needs", () => {
		const objects = readOverpassAnswer(
			{
				osm3s: { timestamp_osm_base: "2026-12-04T01:10:55Z" },
				elements: [
					{ type: "way", id: 7, center: { lat: 52.5, lon: 13.4 }, tags: { name: "B" } },
					{
						type: "node",
						id: 9,
						lat: 52.51,
						lon: 13.41,
						tags: {
							name: "A",
							email: "a@probe.example",
							opening_hours: "Mo-Fr 08:00-12:00",
							description: "free text",
							"addr:city": "Berlin",
						},
					},
					{ type: "relation", id: 3 },
				],
			},
			"DE-BE",
		);
		expect(objects).toEqual([
			{ type: "node", id: 9, lat: 52.51, lon: 13.41, tags: { name: "A", "addr:city": "Berlin" } },
			{ type: "way", id: 7, lat: 52.5, lon: 13.4, tags: { name: "B" } },
		]);
		expect(() =>
			readOverpassAnswer(
				{ remark: 'runtime error: Query timed out in "query" at line 1', elements: [] },
				"DE-BY",
			),
		).toThrow(/stopped the query/);
		expect(overpassQuery("DE-TH")).toContain('area["ISO3166-2"="DE-TH"]');
	});

	it("writes an extract that reads back as it was, one object per line", () => {
		const extract = osmExtract(DE_OSM_PRACTICES.slice(0, 5));
		const text = serializeOsmExtract(extract);
		expect(parseOsmExtractText(text)).toEqual(extract);
		expect(text.split("\n").filter((line) => line.startsWith('{"type"'))).toHaveLength(5);
		// The committed fixture is the generator's (formatted as Biome formats JSON).
		expect(parseOsmExtractText(readFileSync(FIXTURE, "utf8"))).toEqual(
			osmExtract(DE_OSM_PRACTICES),
		);
	});

	it("reads every Land in turn, retrying an answer a server refuses on the next server", async () => {
		const answered: string[] = [];
		const servers: string[] = [];
		let refusals = 1;
		const fake = (async (url: string, init?: RequestInit) => {
			const query = new URLSearchParams(String(init?.body)).get("data") ?? "";
			const iso = /ISO3166-2"="(DE-[A-Z]{2})"/.exec(query)?.[1] ?? "";
			servers.push(url);
			if (iso === "DE-HB" && refusals-- > 0) return new Response("busy", { status: 504 });
			answered.push(iso);
			return Response.json({
				osm3s: { timestamp_osm_base: "2026-12-04T00:00:00Z" },
				elements: [{ type: "node", id: answered.length, lat: 53, lon: 8.8, tags: { name: iso } }],
			});
		}) as typeof fetch;
		const extract = await fetchOsmExtract({
			urls: ["https://a.example/api/interpreter", "https://b.example/api/interpreter"],
			states: ["04", "02"],
			pauseMs: 0,
			retryMs: 0,
			fetch: fake,
		});
		expect(answered).toEqual(["DE-HB", "DE-HH"]);
		expect(servers).toEqual([
			"https://a.example/api/interpreter",
			"https://b.example/api/interpreter",
			"https://a.example/api/interpreter",
		]);
		expect(extract.states.map((state) => [state.state, state.elements.length])).toEqual([
			["04", 1],
			["02", 1],
		]);
		expect(extract.timestamp).toBe("2026-12-04T00:00:00Z");
		const empty = (async () => Response.json({ elements: [] })) as unknown as typeof fetch;
		await expect(
			fetchOsmExtract({
				urls: ["x"],
				states: ["10"],
				pauseMs: 0,
				retryMs: 0,
				attempts: 2,
				fetch: empty,
			}),
		).rejects.toThrow(/DE-SL: no practice at all/);
	});

	it("parses the fixture's practices: names, kinds, fields, addresses and what is left out", () => {
		const result = parseOsm(readFileSync(FIXTURE));
		const row = (name: string) => result.rows.find((candidate) => candidate.name === name);
		expect(result.quarantined).toEqual([]);
		expect(result.skipped).toEqual({
			"no name": 1,
			"not a practice (name)": 2,
			"not a practice (hospital)": 1,
			disused: 1,
			"duplicate practice": 1,
		});
		// A person's name is the practice's name: no person, no identifier made of it.
		expect(row("Dr. med. Erika Probefrau")).toMatchObject({
			nationalId: "n9000000001",
			professionCode: DE_GP_PRACTICE,
			street: "Fiktivweg 12",
			postcode: "07743",
			city: "Jena",
			stateCode: "16",
			phone: "+493641999101",
			point: { longitude: 11.594, latitude: 50.9334 },
			qualifications: [
				{ source: "fachrichtung", code: "general", label: "Allgemeinmedizin" },
				{ source: "website", code: "url", label: "https://www.praxis-probefrau.invalid/" },
			],
		});
		// A building's centre, keyed as a way; Berlin by its municipality key.
		expect(row("Zahnarztpraxis Beispiel am Park")).toMatchObject({
			nationalId: "w9000000002",
			professionCode: DE_DENTAL_PRACTICE,
			municipalityCode: "11000000",
			phone: "+49309997001",
			qualifications: [{ source: "fachrichtung", code: "orthodontics", label: "Kieferorthopädie" }],
		});
		expect(row("HNO-Praxis Beispiel")).toMatchObject({ city: "", postcode: "99423" });
		// The website field held a sentence: no link.
		expect(row("Physiotherapie Muster")?.qualifications).toEqual([]);
		// The node and the building of one practice: one row, the node's.
		expect(
			result.rows.filter((candidate) => candidate.name === "Kinderarztpraxis Musterkind"),
		).toHaveLength(1);
		expect(row("Kinderarztpraxis Musterkind")?.nationalId).toBe("n9000000010");
		// Four practices at four addresses share one number: a call centre's, not stored.
		expect(result.counters.sharedPhones).toBe(4);
		expect(row("Hausarztpraxis Probe 001")?.phone).toBeNull();
		// Nothing but what a page needs: no e-mail, no opening hours.
		expect(JSON.stringify(result.rows)).not.toMatch(/praxis@|08:00/);
	});

	it("keys a page by its object, which the page links to", () => {
		expect(DE_ID_SCHEMES["DE-OSM"].pattern.test("n9000000001")).toBe(true);
		expect(DE_ID_SCHEMES["DE-OSM"].pattern.test("x1")).toBe(false);
		const slug = deFacilitySlug("Dr. med. Erika Probefrau", "DE-OSM", "n9000000001");
		expect(slug).toBe("dr-med-erika-probefrau-osmn9000000001");
		expect(parseDeFacilitySegment(slug)).toEqual({
			idScheme: "DE-OSM",
			nationalId: "n9000000001",
			namePart: "dr-med-erika-probefrau",
		});
		expect(deOsmObject("w42")).toEqual({
			type: "way",
			id: "42",
			url: "https://www.openstreetmap.org/way/42",
			editUrl: "https://www.openstreetmap.org/edit?way=42",
		});
		expect(deOsmObject("0042")).toBeNull();
	});

	it("leaves out a practice the registers already list at its postcode", () => {
		expect(
			sameFacilityName(
				"Psychiatrische Institutsambulanz Musterstadt",
				"Klinikum Musterstadt – Psychiatrische Institutsambulanz",
			),
		).toBe(true);
		expect(sameFacilityName("Praxis Dr. Probe", "Klinikum Musterstadt")).toBe(false);
		expect(sameFacilityName("Notfallpraxis Musterstadt", "Klinikum Beispielhausen")).toBe(false);
		expect(sameFacilityName("Zahnklinik Probe", "Zahnklinik PROBE Potsdamer Platz")).toBe(true);
		// A practice on a hospital's grounds, a medical care centre, a practice of the same town:
		// places of care of their own.
		expect(sameFacilityName("MVZ am Klinikum Musterstadt", "Klinikum Musterstadt")).toBe(false);
		expect(sameFacilityName("Urologie am Probe-Hospital", "Probe-Hospital Musterstadt")).toBe(
			false,
		);
		expect(
			sameFacilityName("Augenzentrum Musterstadt-Mitte", "Klinikum Musterstadt", "Musterstadt"),
		).toBe(false);
		expect(sameFacilityName("Praxis Schöneberg", "Klinik Schöneberg")).toBe(false);
		const site = (postcode: string) => ({
			source: "x",
			source_key: "x",
			address_line: null,
			postcode,
			city: "",
			municipality_code: null,
			state_code: "11",
			longitude: null,
			latitude: null,
			phone: null,
		});
		const person = (id_scheme: "DE-KHV" | "DE-OSM", national_id: string, name: string) => ({
			id_scheme,
			national_id,
			name,
			profession_code: "",
			listing_slug: null,
			slug: "",
		});
		const batch: DeBatch = {
			people: [
				person("DE-KHV", "0123456789", "Muster-Tagesklinik für Psychiatrie und Psychotherapie"),
				person("DE-OSM", "n1", "Muster-Tagesklinik für Psychiatrie und Psychotherapie"),
				person("DE-OSM", "n2", "Muster-Tagesklinik für Psychiatrie und Psychotherapie"),
				person("DE-OSM", "n3", "Pflegeheim Probehaus"),
			],
			sites: [site("10245"), site("10245"), site("10117"), site("14469")],
			activities: [],
			qualifications: [
				{ id_scheme: "DE-OSM", national_id: "n1", source: "s", code: "c", label: "l" },
			],
		};
		const duplicates = osmDuplicates(batch, [{ name: "Pflegeheim Probehaus", postcode: "14469" }]);
		expect([...duplicates].sort()).toEqual(["n1", "n3"]);
		const kept = withoutOsm(batch, duplicates);
		expect(kept.people.map((row) => row.national_id)).toEqual(["0123456789", "n2"]);
		expect(kept.sites.map((row) => row.postcode)).toEqual(["10245", "10117"]);
		expect(kept.qualifications).toEqual([]);
	});

	it("places a practice without its town in the Gemeinde its placed neighbours lie in", () => {
		const communes = new Map([
			[1, { stateCode: "09" }],
			[2, { stateCode: "09" }],
			[3, { stateCode: "08" }],
		]);
		// Four practices of Gemeinde 1 around the point, one of Gemeinde 2 nearer, one of another
		// Land nearest of all, and one of Gemeinde 2 too far to count.
		const index = new NeighbourIndex([
			{ longitude: 11.501, latitude: 48.1, placeId: 1 },
			{ longitude: 11.502, latitude: 48.101, placeId: 1 },
			{ longitude: 11.503, latitude: 48.099, placeId: 1 },
			{ longitude: 11.499, latitude: 48.102, placeId: 1 },
			{ longitude: 11.5003, latitude: 48.1, placeId: 2 },
			{ longitude: 11.5001, latitude: 48.1, placeId: 3 },
			{ longitude: 11.6, latitude: 48.1, placeId: 2 },
		]);
		expect(index.placeOf({ longitude: 11.5, latitude: 48.1 }, "09", communes)).toBe(1);
		// Fewer than three neighbours: no guess.
		expect(index.placeOf({ longitude: 11.6, latitude: 48.1 }, "09", communes)).toBeNull();
		expect(index.placeOf({ longitude: 12.5, latitude: 48.1 }, "09", communes)).toBeNull();
	});
});
