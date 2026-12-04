/**
 * The SYNTHETIC OpenStreetMap extract of the German fixtures (`fixtures/de/osm_de.json`, #376), in
 * the exact format `etl:de` writes from its Overpass queries (`serializeOsmExtract`): each Land's
 * objects with their point and kept tags. Every practice is made up (Muster, Beispiel, Fiktiv,
 * Probe…), its object ids are drawn from 9,000,000,000 up, far above OpenStreetMap's own, and its
 * phone numbers lie in ranges the other fixtures use. Never commit real objects: OpenStreetMap's
 * are under the ODbL. Written by `generate-de.ts`.
 */
import { type OsmExtract, type OsmObject, readOverpassAnswer } from "../src/sources/de/osm";

export type DeOsmCase = {
	state: string;
	type: OsmObject["type"];
	id: number;
	lat: number;
	lon: number;
	tags: Record<string, string>;
};

const BASE = 9_000_000_000;

const node = (
	id: number,
	state: string,
	lat: number,
	lon: number,
	tags: Record<string, string>,
): DeOsmCase => ({ state, type: "node", id: BASE + id, lat, lon, tags });

/** The named practices the tests and the end-to-end specs look for. */
export const DE_NAMED_OSM: DeOsmCase[] = [
	// A general practice in Jena, a person's name as its name: the page the e2e specs open, found
	// by a search for its postcode.
	node(1, "16", 50.9301, 11.5862, {
		amenity: "doctors",
		healthcare: "doctor",
		"healthcare:speciality": "general",
		name: "Dr. med. Erika Probefrau",
		"addr:street": "Fiktivweg",
		"addr:housenumber": "12",
		"addr:postcode": "07743",
		"addr:city": "Jena",
		phone: "+49 3641 999101",
		website: "www.praxis-probefrau.invalid",
		email: "praxis@probefrau.invalid",
		opening_hours: "Mo-Fr 08:00-12:00",
	}),
	// A dentist's practice mapped as its building (a way's centre), in Berlin.
	{
		state: "11",
		type: "way",
		id: BASE + 2,
		lat: 52.5172,
		lon: 13.4081,
		tags: {
			amenity: "dentist",
			healthcare: "dentist",
			"healthcare:speciality": "orthodontics",
			name: "Zahnarztpraxis Beispiel am Park",
			"addr:street": "Beispielstraße",
			"addr:housenumber": "5",
			"addr:postcode": "10178",
			"addr:city": "Berlin",
			"contact:phone": "030 9997001",
		},
	},
	// A gynaecologist's practice its name alone files (no `healthcare:speciality`), in München.
	node(3, "09", 48.1371, 11.5753, {
		amenity: "doctors",
		name: "Praxis für Frauenheilkunde Probe",
		"addr:street": "Probegasse",
		"addr:housenumber": "3",
		"addr:postcode": "80331",
		"addr:city": "München",
	}),
	// Cardiology beside internal medicine: an internist's practice, two fields on the page.
	node(4, "05", 50.9413, 6.9583, {
		amenity: "doctors",
		healthcare: "doctor",
		"healthcare:speciality": "cardiology;internal",
		name: "Kardiologie am Fiktivplatz",
		"addr:street": "Fiktivplatz",
		"addr:housenumber": "4",
		"addr:postcode": "50667",
		"addr:city": "Köln",
	}),
	// A psychotherapist's practice in Hamburg.
	node(5, "02", 53.5507, 9.9971, {
		healthcare: "psychotherapist",
		name: "Psychotherapeutische Praxis Fiktiv",
		"addr:street": "Musterdamm",
		"addr:housenumber": "7",
		"addr:postcode": "20095",
		"addr:city": "Hamburg",
	}),
	// A physiotherapist's practice in Erfurt, with a sentence where its website should be.
	node(6, "16", 50.9771, 11.0273, {
		healthcare: "physiotherapist",
		name: "Physiotherapie Muster",
		"addr:street": "Probeweg",
		"addr:housenumber": "8",
		"addr:postcode": "99084",
		"addr:city": "Erfurt",
		website: "siehe Aushang",
	}),
	// A practice mapped without its town, in Weimar: placed by its postcode, which prints Weimar.
	node(7, "16", 50.9808, 11.3298, {
		amenity: "doctors",
		healthcare: "doctor",
		"healthcare:speciality": "otolaryngology",
		name: "HNO-Praxis Beispiel",
		"addr:street": "Beispielring",
		"addr:housenumber": "9",
		"addr:postcode": "99423",
	}),
	// A psychiatrist's practice: a doctor's practice, never a psychotherapist's.
	node(8, "11", 52.5101, 13.4202, {
		amenity: "doctors",
		healthcare: "doctor",
		"healthcare:speciality": "psychiatry;psychotherapy",
		name: "Praxis für Psychiatrie und Psychotherapie Probe",
		"addr:street": "Probeallee",
		"addr:housenumber": "10",
		"addr:postcode": "10245",
		"addr:city": "Berlin",
	}),
	// A doctor's practice whose field nothing says, in Potsdam.
	node(9, "12", 52.4004, 13.0536, {
		amenity: "doctors",
		name: "Praxis Dr. Fiktiva Beispiel",
		"addr:street": "Fiktivgasse",
		"addr:housenumber": "11",
		"addr:postcode": "14469",
		"addr:city": "Potsdam",
	}),
	// The node and the building of one practice, with one name at one address: one page.
	node(10, "06", 50.0817, 8.2392, {
		amenity: "doctors",
		healthcare: "doctor",
		"healthcare:speciality": "paediatrics",
		name: "Kinderarztpraxis Musterkind",
		"addr:street": "Musterweg",
		"addr:housenumber": "2",
		"addr:postcode": "65183",
		"addr:city": "Wiesbaden",
	}),
	{
		state: "06",
		type: "way",
		id: BASE + 11,
		lat: 50.0818,
		lon: 8.2393,
		tags: {
			amenity: "doctors",
			name: "Kinderarztpraxis Musterkind",
			"addr:street": "Musterweg",
			"addr:housenumber": "2",
			"addr:postcode": "65183",
			"addr:city": "Wiesbaden",
		},
	},
	// The directory already lists it (the fixture's psychiatric day clinic, same postcode): left
	// out, the register's page stays.
	node(12, "11", 52.5112, 13.4544, {
		amenity: "doctors",
		healthcare: "doctor",
		name: "Muster-Tagesklinik für Psychiatrie und Psychotherapie",
		"addr:postcode": "10245",
		"addr:city": "Berlin",
	}),
	// Left out: no name; an alternative practitioner mapped as a doctor; a hospital's tags; a
	// vet's; a closed practice.
	node(13, "12", 52.4011, 13.0541, { amenity: "doctors", "addr:postcode": "14469" }),
	node(14, "12", 52.4012, 13.0542, {
		amenity: "doctors",
		name: "Naturheilpraxis Heilpraktikerin Probe",
	}),
	node(15, "09", 48.1372, 11.5754, {
		amenity: "hospital",
		healthcare: "doctor",
		name: "Fiktivklinik Ambulanz",
	}),
	node(16, "09", 48.1373, 11.5755, { amenity: "doctors", name: "Tierarztpraxis Probe" }),
	node(17, "09", 48.1374, 11.5756, {
		amenity: "doctors",
		name: "Praxis Geschlossen Muster",
		disused: "yes",
	}),
];

/**
 * Filler practices of Saarbrücken, above the source's floors: general practices, dentists and
 * doctors' practices at made-up addresses. Four share one number, a call centre's: not stored.
 */
function fillerPractices(count: number): DeOsmCase[] {
	const kinds: { prefix: string; tags: Record<string, string> }[] = [
		{ prefix: "Hausarztpraxis", tags: { amenity: "doctors", "healthcare:speciality": "general" } },
		{ prefix: "Zahnarztpraxis", tags: { amenity: "dentist" } },
		{ prefix: "Arztpraxis", tags: { amenity: "doctors" } },
	];
	return Array.from({ length: count }, (_, index) => {
		const { prefix, tags } = kinds[index % kinds.length] ?? { prefix: "Arztpraxis", tags: {} };
		const number = String(index + 1).padStart(3, "0");
		const offset = (base: number) => Number((base + index * 0.0001).toFixed(6));
		return node(100 + index, "10", offset(49.2366), offset(6.9955), {
			...tags,
			name: `${prefix} Probe ${number}`,
			"addr:street": "Fiktivstraße",
			"addr:housenumber": String(index + 1),
			"addr:postcode": "66111",
			"addr:city": "Saarbrücken",
			phone: index < 4 ? "0681 9990000" : `0681 999${number}`,
		});
	});
}

/** The fixture's practices. */
export const DE_OSM_PRACTICES: DeOsmCase[] = [...DE_NAMED_OSM, ...fillerPractices(120)];

/**
 * The extract of a set of practices as `etl:de` writes it: each Land's objects read the way an
 * Overpass answer is (`readOverpassAnswer`: a way's point is its centre, the tags not kept, an
 * e-mail or opening hours, are dropped), sorted by type and id.
 */
export function osmExtract(cases: readonly DeOsmCase[]): OsmExtract {
	const states = [...new Set(cases.map((row) => row.state))].sort();
	return {
		timestamp: "2026-12-01T00:00:00Z",
		states: states.map((state) => ({
			state,
			timestamp: "2026-12-01T00:00:00Z",
			elements: readOverpassAnswer(
				{
					elements: cases
						.filter((row) => row.state === state)
						.map(({ type, id, lat, lon, tags }) =>
							type === "node"
								? { type, id, lat, lon, tags }
								: { type, id, center: { lat, lon }, tags },
						),
				},
				state,
			),
		})),
	};
}
