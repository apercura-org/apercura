/**
 * Germany's doctors', dentists', psychotherapists' and physiotherapists' practices from
 * OpenStreetMap (#376), under the Open Database License (ODbL 1.0, "© OpenStreetMap
 * contributors"). No open register of German doctors exists: the KBV's Bundesarztregister and the
 * chambers' searches forbid reuse, and were asked for a licence on 3 December 2026. OpenStreetMap
 * maps the practices themselves, which is what a page lists: a practice, never a person.
 *
 * The extract is read from an Overpass API server, one query per Land (its `ISO3166-2` boundary),
 * one after the other, with a pause between them and patient retries, the way the server's usage
 * policy asks: every object tagged `amenity=doctors` or `amenity=dentist`, or `healthcare=doctor`,
 * `dentist`, `psychotherapist` or `physiotherapist`, with its tags and, for a building or a site,
 * its centre (`out center tags`). Each answer is cut down to the tags a page or the export needs,
 * and the sixteen are written as one file (`osm_de.json`), whose objects are sorted by type and
 * id: the same extract has the same checksum. About 80,000 objects, 25 MB; the whole of
 * Germany's planet file (4 GB) is never downloaded.
 *
 * A practice's page prints the name OpenStreetMap gives it as the practice's name, even when it is
 * a person's ("Dr. med. Heidrun Paulus-Herwig"): no person record and no identifier is made of
 * it. Its key is its OpenStreetMap object (`n123456` for node 123456, `w…` for a way, `r…` for a
 * relation), which the page links to so an error is fixed at the source. Kept: the name, its field
 * (`healthcare:speciality`, else its name), the address (`addr:*`), the phone, the website. Never
 * read: e-mail addresses, opening hours, operators, the mappers' notes and descriptions.
 */
import { readFile } from "node:fs/promises";
import { normalizeDePostcode, toE164De } from "@apercura/core";
import {
	DE_DENTAL_PRACTICE,
	DE_DERMATOLOGY_PRACTICE,
	DE_ENT_PRACTICE,
	DE_EYE_PRACTICE,
	DE_GP_PRACTICE,
	DE_GYNAECOLOGY_PRACTICE,
	DE_INTERNAL_MEDICINE_PRACTICE,
	DE_MEDICAL_PRACTICE,
	DE_ORTHOPAEDIC_PRACTICE,
	DE_PAEDIATRIC_PRACTICE,
	DE_PHYSIOTHERAPY_PRACTICE,
	DE_PSYCHOTHERAPY_PRACTICE,
	DE_UROLOGY_PRACTICE,
} from "@apercura/core/taxonomy";
import { USER_AGENT } from "../../lib/files";
import { MAX_PHONE_OWNERS } from "./destatis";
import { clean, nameKey, streetLine, withoutLegalForm } from "./names";
import {
	type DeFacility,
	type DeQualification,
	emptyResult,
	type ParseResult,
	DE_QUALIFICATION_SOURCES as Q,
	quarantine,
	skip,
} from "./types";

/** The public Overpass API server the extract is read from (`ETL_DE_OSM_URL` overrides it). */
export const DEFAULT_DE_OSM_URL = "https://overpass-api.de/api/interpreter";

/** The Länder by their official code, as their boundary is tagged (`ISO3166-2`). */
export const DE_STATE_ISO: Readonly<Record<string, string>> = {
	"01": "DE-SH",
	"02": "DE-HH",
	"03": "DE-NI",
	"04": "DE-HB",
	"05": "DE-NW",
	"06": "DE-HE",
	"07": "DE-RP",
	"08": "DE-BW",
	"09": "DE-BY",
	"10": "DE-SL",
	"11": "DE-BE",
	"12": "DE-BB",
	"13": "DE-MV",
	"14": "DE-SN",
	"15": "DE-ST",
	"16": "DE-TH",
};

/**
 * The tags kept from each object: what a page, the placement and the export read, and what
 * tells a practice from what is not one (a hospital's tags, a closed practice's, a lab's).
 */
const KEPT_TAGS = new Set([
	"name",
	"amenity",
	"healthcare",
	"healthcare:speciality",
	"addr:street",
	"addr:place",
	"addr:housenumber",
	"addr:postcode",
	"addr:city",
	"phone",
	"contact:phone",
	"website",
	"contact:website",
	"url",
	"disused",
	"abandoned",
]);

/** The Overpass QL query of one Land: its practices, with their centre and tags. */
export function overpassQuery(iso: string): string {
	return [
		"[out:json][timeout:600];",
		`area["ISO3166-2"="${iso}"]["admin_level"="4"]->.land;`,
		"(",
		'nwr["amenity"~"^(doctors|dentist)$"](area.land);',
		'nwr["healthcare"~"^(doctor|dentist|psychotherapist|physiotherapist)$"](area.land);',
		");",
		"out center tags;",
	].join("");
}

/** An object as the extract file keeps it: its point (a way's or relation's centre) and tags. */
export type OsmObject = {
	type: "node" | "way" | "relation";
	id: number;
	lat: number;
	lon: number;
	tags: Record<string, string>;
};

/** The extract file: each Land's objects, with the time of the OpenStreetMap data it reflects. */
export type OsmExtract = {
	/** The Overpass server's `timestamp_osm_base` of the first Land read. */
	timestamp: string | null;
	states: { state: string; timestamp: string | null; elements: OsmObject[] }[];
};

type OverpassElement = {
	type?: string;
	id?: number;
	lat?: number;
	lon?: number;
	center?: { lat?: number; lon?: number };
	tags?: Record<string, string>;
};

type OverpassAnswer = {
	osm3s?: { timestamp_osm_base?: string };
	remark?: string;
	elements?: OverpassElement[];
};

/** Cuts an Overpass answer down to the objects with a point, their kept tags, sorted by type and id. */
export function readOverpassAnswer(answer: OverpassAnswer, iso: string): OsmObject[] {
	// A query the server stopped (a timeout, too little memory) answers 200 with a remark.
	if (answer.remark && /error|timed out|out of memory/i.test(answer.remark)) {
		throw new Error(`${iso}: the Overpass server stopped the query (${answer.remark})`);
	}
	if (!Array.isArray(answer.elements)) throw new Error(`${iso}: the answer has no elements`);
	const objects: OsmObject[] = [];
	for (const element of answer.elements) {
		const type = element.type;
		if (type !== "node" && type !== "way" && type !== "relation") continue;
		const lat = element.lat ?? element.center?.lat;
		const lon = element.lon ?? element.center?.lon;
		if (typeof element.id !== "number" || typeof lat !== "number" || typeof lon !== "number") {
			continue;
		}
		const tags: Record<string, string> = {};
		for (const [key, value] of Object.entries(element.tags ?? {})) {
			if (KEPT_TAGS.has(key)) tags[key] = value;
		}
		objects.push({ type, id: element.id, lat, lon, tags });
	}
	const order = { node: 0, way: 1, relation: 2 } as const;
	return objects.sort((a, b) => order[a.type] - order[b.type] || a.id - b.id);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export type OsmFetchOptions = {
	/**
	 * The Overpass servers, tried in turn: a failed attempt's retry goes to the next one
	 * (`ETL_DE_OSM_URL`, comma separated).
	 */
	urls: readonly string[];
	/** The Länder to read, by code (every one by default). */
	states?: readonly string[];
	/** The pause between two queries, and before a retry (tests shorten them). */
	pauseMs?: number;
	retryMs?: number;
	attempts?: number;
	log?: (line: string) => void;
	fetch?: typeof fetch;
};

/**
 * Reads the practices of every Land from the Overpass server, one query after the other, and
 * returns the extract. A Land the server will not answer after its retries fails the whole
 * extract: a file without a Land would remove its practices.
 */
export async function fetchOsmExtract(options: OsmFetchOptions): Promise<OsmExtract> {
	const states = options.states ?? Object.keys(DE_STATE_ISO);
	const pause = options.pauseMs ?? 5_000;
	const retry = options.retryMs ?? 60_000;
	const attempts = options.attempts ?? 5;
	const get = options.fetch ?? fetch;
	if (options.urls.length === 0) throw new Error("No Overpass server to read the practices from");
	const extract: OsmExtract = { timestamp: null, states: [] };
	for (const [index, state] of states.entries()) {
		const iso = DE_STATE_ISO[state];
		if (!iso) throw new Error(`Unknown Land ${state}`);
		if (index > 0) await sleep(pause);
		let lastError = "";
		for (let attempt = 1; attempt <= attempts; attempt++) {
			try {
				const url = options.urls[(attempt - 1) % options.urls.length] ?? "";
				const response = await get(url, {
					method: "POST",
					headers: {
						"user-agent": USER_AGENT,
						"content-type": "application/x-www-form-urlencoded",
					},
					body: new URLSearchParams({ data: overpassQuery(iso) }).toString(),
					signal: AbortSignal.timeout(900_000),
				});
				if (!response.ok) throw new Error(`${iso}: the server answered ${response.status}`);
				const answer = (await response.json()) as OverpassAnswer;
				const elements = readOverpassAnswer(answer, iso);
				if (elements.length === 0) throw new Error(`${iso}: no practice at all`);
				const timestamp = answer.osm3s?.timestamp_osm_base ?? null;
				extract.timestamp ??= timestamp;
				extract.states.push({ state, timestamp, elements });
				options.log?.(`osm: ${iso} ${elements.length} objects`);
				lastError = "";
				break;
			} catch (error) {
				lastError = error instanceof Error ? error.message : String(error);
				options.log?.(`osm: ${iso} attempt ${attempt} failed (${lastError})`);
				// Exponential backoff, as the public server asks when it is at capacity (502, 504).
				if (attempt < attempts) await sleep(retry * 2 ** (attempt - 1));
			}
		}
		if (lastError) throw new Error(lastError);
	}
	return extract;
}

/** The extract as written to disk: one object per line, so a diff of two extracts reads. */
export function serializeOsmExtract(extract: OsmExtract): string {
	const lines = [`{"timestamp":${JSON.stringify(extract.timestamp)},"states":[`];
	extract.states.forEach((state, stateIndex) => {
		lines.push(
			`{"state":${JSON.stringify(state.state)},"timestamp":${JSON.stringify(state.timestamp)},"elements":[`,
		);
		state.elements.forEach((element, index) => {
			lines.push(`${JSON.stringify(element)}${index < state.elements.length - 1 ? "," : ""}`);
		});
		lines.push(`]}${stateIndex < extract.states.length - 1 ? "," : ""}`);
	});
	lines.push("]}");
	return `${lines.join("\n")}\n`;
}

/** Reads an extract file back (`--source-dir`, or the file just written). */
export async function readOsmExtract(path: string): Promise<OsmExtract> {
	return parseOsmExtractText(await readFile(path, "utf8"));
}

export function parseOsmExtractText(text: string): OsmExtract {
	const extract = JSON.parse(text) as OsmExtract;
	if (!Array.isArray(extract?.states)) throw new Error("osm_de.json: no states");
	return extract;
}

// ---------------------------------------------------------------------------
// Kinds and fields
// ---------------------------------------------------------------------------

/**
 * The fields of `healthcare:speciality` (the tag's documented values, with the German and
 * misspelled ones mappers write: `allgemeinmedizin`, `innere_medizin`, `gynecology`), each with
 * the kind of practice it files a doctor's practice under and the label its page prints
 * (the Weiterbildungsordnung's names).
 */
const FIELDS: Readonly<Record<string, { kind: string; label: string }>> = {
	general: { kind: DE_GP_PRACTICE, label: "Allgemeinmedizin" },
	internal: { kind: DE_INTERNAL_MEDICINE_PRACTICE, label: "Innere Medizin" },
	cardiology: { kind: DE_INTERNAL_MEDICINE_PRACTICE, label: "Kardiologie" },
	gastroenterology: { kind: DE_INTERNAL_MEDICINE_PRACTICE, label: "Gastroenterologie" },
	pneumology: { kind: DE_INTERNAL_MEDICINE_PRACTICE, label: "Pneumologie" },
	nephrology: { kind: DE_INTERNAL_MEDICINE_PRACTICE, label: "Nephrologie" },
	endocrinology: { kind: DE_INTERNAL_MEDICINE_PRACTICE, label: "Endokrinologie und Diabetologie" },
	diabetology: { kind: DE_INTERNAL_MEDICINE_PRACTICE, label: "Diabetologie" },
	rheumatology: { kind: DE_INTERNAL_MEDICINE_PRACTICE, label: "Rheumatologie" },
	oncology: { kind: DE_INTERNAL_MEDICINE_PRACTICE, label: "Hämatologie und Onkologie" },
	haematology: { kind: DE_INTERNAL_MEDICINE_PRACTICE, label: "Hämatologie und Onkologie" },
	angiology: { kind: DE_INTERNAL_MEDICINE_PRACTICE, label: "Angiologie" },
	geriatrics: { kind: DE_INTERNAL_MEDICINE_PRACTICE, label: "Geriatrie" },
	paediatrics: { kind: DE_PAEDIATRIC_PRACTICE, label: "Kinder- und Jugendmedizin" },
	gynaecology: { kind: DE_GYNAECOLOGY_PRACTICE, label: "Frauenheilkunde und Geburtshilfe" },
	obstetrics: { kind: DE_GYNAECOLOGY_PRACTICE, label: "Frauenheilkunde und Geburtshilfe" },
	ophthalmology: { kind: DE_EYE_PRACTICE, label: "Augenheilkunde" },
	otolaryngology: { kind: DE_ENT_PRACTICE, label: "Hals-Nasen-Ohrenheilkunde" },
	dermatology: { kind: DE_DERMATOLOGY_PRACTICE, label: "Haut- und Geschlechtskrankheiten" },
	orthopaedics: { kind: DE_ORTHOPAEDIC_PRACTICE, label: "Orthopädie und Unfallchirurgie" },
	trauma: { kind: DE_ORTHOPAEDIC_PRACTICE, label: "Orthopädie und Unfallchirurgie" },
	urology: { kind: DE_UROLOGY_PRACTICE, label: "Urologie" },
	psychotherapy: { kind: DE_PSYCHOTHERAPY_PRACTICE, label: "Psychotherapie" },
	psychiatry: { kind: DE_MEDICAL_PRACTICE, label: "Psychiatrie und Psychotherapie" },
	child_psychiatry: { kind: DE_MEDICAL_PRACTICE, label: "Kinder- und Jugendpsychiatrie" },
	neurology: { kind: DE_MEDICAL_PRACTICE, label: "Neurologie" },
	radiology: { kind: DE_MEDICAL_PRACTICE, label: "Radiologie" },
	nuclear: { kind: DE_MEDICAL_PRACTICE, label: "Nuklearmedizin" },
	radiotherapy: { kind: DE_MEDICAL_PRACTICE, label: "Strahlentherapie" },
	surgery: { kind: DE_MEDICAL_PRACTICE, label: "Chirurgie" },
	vascular_surgery: { kind: DE_MEDICAL_PRACTICE, label: "Gefäßchirurgie" },
	plastic_surgery: { kind: DE_MEDICAL_PRACTICE, label: "Plastische und Ästhetische Chirurgie" },
	neurosurgery: { kind: DE_MEDICAL_PRACTICE, label: "Neurochirurgie" },
	anaesthetics: { kind: DE_MEDICAL_PRACTICE, label: "Anästhesiologie" },
	occupational: { kind: DE_MEDICAL_PRACTICE, label: "Arbeitsmedizin" },
	physiatry: { kind: DE_MEDICAL_PRACTICE, label: "Physikalische und Rehabilitative Medizin" },
	sports: { kind: DE_MEDICAL_PRACTICE, label: "Sportmedizin" },
	allergology: { kind: DE_MEDICAL_PRACTICE, label: "Allergologie" },
	pain: { kind: DE_MEDICAL_PRACTICE, label: "Schmerzmedizin" },
	dentistry: { kind: DE_DENTAL_PRACTICE, label: "Zahnmedizin" },
	orthodontics: { kind: DE_DENTAL_PRACTICE, label: "Kieferorthopädie" },
	oral_surgery: { kind: DE_DENTAL_PRACTICE, label: "Oralchirurgie" },
	maxillofacial_surgery: { kind: DE_DENTAL_PRACTICE, label: "Mund-Kiefer-Gesichtschirurgie" },
	physiotherapy: { kind: DE_PHYSIOTHERAPY_PRACTICE, label: "Physiotherapie" },
};

/** Other spellings of the fields, read as the one they name. */
const FIELD_ALIASES: Readonly<Record<string, string>> = {
	general_practice: "general",
	general_medicine: "general",
	family_medicine: "general",
	family_practice: "general",
	allgemeinmedizin: "general",
	allgemeinarzt: "general",
	hausarzt: "general",
	praktischer_arzt: "general",
	internal_medicine: "internal",
	innere_medizin: "internal",
	internist: "internal",
	pulmonology: "pneumology",
	pulmonary: "pneumology",
	hematology: "haematology",
	pediatrics: "paediatrics",
	paediatric: "paediatrics",
	pediatric: "paediatrics",
	kinderheilkunde: "paediatrics",
	kinder_und_jugendmedizin: "paediatrics",
	gynecology: "gynaecology",
	gynaecology_obstetrics: "gynaecology",
	frauenheilkunde: "gynaecology",
	eye: "ophthalmology",
	augenheilkunde: "ophthalmology",
	otorhinolaryngology: "otolaryngology",
	ent: "otolaryngology",
	hno: "otolaryngology",
	dermatovenereology: "dermatology",
	venereology: "dermatology",
	orthopedics: "orthopaedics",
	orthopaedic: "orthopaedics",
	orthopedic: "orthopaedics",
	orthopaedic_surgery: "orthopaedics",
	trauma_surgery: "trauma",
	traumatology: "trauma",
	psychotherapist: "psychotherapy",
	psychosomatic_medicine: "psychotherapy",
	child_and_adolescent_psychiatry: "child_psychiatry",
	nuclear_medicine: "nuclear",
	general_surgery: "surgery",
	anaesthesiology: "anaesthetics",
	anesthesiology: "anaesthetics",
	anesthetics: "anaesthetics",
	occupational_medicine: "occupational",
	physical_medicine: "physiatry",
	physical_medicine_and_rehabilitation: "physiatry",
	sports_medicine: "sports",
	dental: "dentistry",
	dental_surgery: "oral_surgery",
	maxillofacial: "maxillofacial_surgery",
	oral_and_maxillofacial_surgery: "maxillofacial_surgery",
	physiotherapist: "physiotherapy",
};

/** The fields a `healthcare:speciality` value names, known ones only, in its order. */
export function osmFields(value: string | undefined): string[] {
	const fields: string[] = [];
	for (const part of (value ?? "").split(/[;,]/)) {
		const key = nameKey(part.replace(/[\s-]+/g, "_").replace(/_+/g, "_"));
		const raw = part
			.trim()
			.toLowerCase()
			.replace(/ß/g, "ss")
			.replace(/[\s-]+/g, "_");
		for (const candidate of [raw, key]) {
			const field = FIELDS[candidate] ? candidate : FIELD_ALIASES[candidate];
			if (field && FIELDS[field]) {
				if (!fields.includes(field)) fields.push(field);
				break;
			}
		}
	}
	return fields;
}

/**
 * What a doctor's practice's name says its field is, when its tags say nothing: the words
 * practices put on their sign (`Hausarztpraxis`, `Praxis für Frauenheilkunde`, `HNO-Praxis`). The
 * general practice first ("Innere und Allgemeinmedizin" is a GP's), psychiatry before
 * psychotherapy ("Psychiatrie und Psychotherapie" is a psychiatrist's).
 */
const NAME_FIELDS: readonly [RegExp, string][] = [
	[
		/allgemeinmedizin|allgemeinarzt|allgemeinärzt|hausarzt|hausärzt|praktische[rn]?\s+ärzt|praktischer\s+arzt/i,
		"general",
	],
	[
		/zahnarzt|zahnärzt|zahnmedizin|zahnheilkunde|zahnklinik|kieferorthop|oralchirurg|mund-?\s*kiefer|\bmkg\b|dental|\b(?:med|dr)\.\s*dent\b/i,
		"dentistry",
	],
	[
		/kinderarzt|kinderärzt|kinder-\s*und\s+jugendmedizin|kinderheilkunde|pädiatr|paediatr|kinder-?\s*und\s+jugendärzt/i,
		"paediatrics",
	],
	[
		/frauenarzt|frauenärzt|frauenheilkunde|gynäkolog|gynaekolog|gynecolog|geburtshilfe/i,
		"gynaecology",
	],
	[
		/augenarzt|augenärzt|augenheilkunde|augenpraxis|augenzentrum|augenklinik|ophthalmolog/i,
		"ophthalmology",
	],
	[/\bhno\b|hals-?\s*nasen-?\s*ohren/i, "otolaryngology"],
	[/hautarzt|hautärzt|hautpraxis|dermatolog/i, "dermatology"],
	[/orthopäd|orthopaed|unfallchirurg/i, "orthopaedics"],
	[/urolog/i, "urology"],
	[/kardiolog|herzpraxis/i, "cardiology"],
	[/gastroenterolog/i, "gastroenterology"],
	[/pneumolog|lungenarzt|lungenärzt|lungenpraxis/i, "pneumology"],
	[/nephrolog|dialyse/i, "nephrology"],
	[/diabetolog|diabetes/i, "diabetology"],
	[/rheumatolog/i, "rheumatology"],
	[/onkolog|hämatolog|haematolog/i, "oncology"],
	[/internist|innere\s+medizin|innere\b/i, "internal"],
	[/psychiatr|nervenarzt|nervenärzt/i, "psychiatry"],
	[/neurolog/i, "neurology"],
	[/psychotherap|psychosomat/i, "psychotherapy"],
	[/radiolog/i, "radiology"],
	[/nuklearmedizin/i, "nuclear"],
	[/chirurg/i, "surgery"],
	[/an(ä|ae)sthesi/i, "anaesthetics"],
	[/arbeitsmedizin|betriebsarzt|betriebsärzt/i, "occupational"],
	[/physiotherap|krankengymnastik/i, "physiotherapy"],
];

/** The field a practice's name says, or null. */
export function fieldOfName(name: string): string | null {
	for (const [pattern, field] of NAME_FIELDS) if (pattern.test(name)) return field;
	return null;
}

/** Names of what is no practice of a doctor, dentist, psychotherapist or physiotherapist. */
const NOT_A_PRACTICE =
	/heilprakti|tierarzt|tierärzt|tierklinik|tierpraxis|veterinär|kleintierpraxis|apotheke|sanitätshaus|hörgeräte|optiker|labor\b|laboratorium|blutspende|pflegedienst|hebamme|notaufnahme|rettungswache/i;

/**
 * A building of practices, not a practice (`Ärztehaus`, `Ärztehaus am Markt`, `Ärztezentrum`,
 * `Gesundheitszentrum`): its practices are mapped, or should be, each on its own.
 */
const BUILDING =
	/^(?:ärztehaus|ärztezentrum|facharztzentrum|gesundheitszentrum|medizinisches zentrum)\b/i;

/** `amenity` and `healthcare` values that make an object something else than a practice. */
const OTHER_AMENITIES = new Set(["hospital", "pharmacy", "nursing_home", "veterinary"]);
const OTHER_HEALTHCARE = new Set([
	"hospital",
	"pharmacy",
	"nursing_home",
	"hospice",
	"laboratory",
	"blood_donation",
	"alternative",
	"optometrist",
	"audiologist",
	"midwife",
]);

/**
 * The kind of practice an object is, or why it is none: a dentist's (`amenity=dentist`,
 * `healthcare=dentist`), a physiotherapist's, a psychotherapist's (`healthcare=psychotherapist`),
 * else a doctor's, filed by its fields (`healthcare:speciality`: a general practice whenever it is
 * one, psychiatry and neurology as doctor's practices before psychotherapy, else the first field
 * that has a kind), else by what its name says, else a doctor's practice.
 */
export function deOsmPracticeKind(
	tags: Readonly<Record<string, string>>,
): { kind: string; fields: string[] } | { skip: string } {
	const amenity = tags.amenity ?? "";
	const healthcare = tags.healthcare ?? "";
	if (OTHER_AMENITIES.has(amenity) || OTHER_HEALTHCARE.has(healthcare)) {
		return { skip: `not a practice (${OTHER_AMENITIES.has(amenity) ? amenity : healthcare})` };
	}
	if (tags.disused === "yes" || tags.abandoned === "yes") return { skip: "disused" };
	const name = tags.name ?? "";
	if (NOT_A_PRACTICE.test(name)) return { skip: "not a practice (name)" };
	if (BUILDING.test(name.trim())) return { skip: "building of practices" };
	const tagged = osmFields(tags["healthcare:speciality"]);
	if (amenity === "dentist" || healthcare === "dentist") {
		return {
			kind: DE_DENTAL_PRACTICE,
			fields: tagged.filter((field) => FIELDS[field]?.kind === DE_DENTAL_PRACTICE),
		};
	}
	if (healthcare === "physiotherapist") {
		return { kind: DE_PHYSIOTHERAPY_PRACTICE, fields: [] };
	}
	if (healthcare === "psychotherapist") {
		return {
			kind: DE_PSYCHOTHERAPY_PRACTICE,
			fields: tagged.filter((field) => field === "psychotherapy" || field === "child_psychiatry"),
		};
	}
	const fields = tagged.length > 0 ? tagged : [fieldOfName(name)].filter((f) => f !== null);
	return { kind: kindOfFields(fields), fields };
}

/** The kind of a doctor's practice of these fields (see `deOsmPracticeKind`). */
function kindOfFields(fields: readonly string[]): string {
	if (fields.includes("general")) return DE_GP_PRACTICE;
	if (fields.some((field) => ["psychiatry", "child_psychiatry", "neurology"].includes(field))) {
		return DE_MEDICAL_PRACTICE;
	}
	for (const field of fields) {
		const kind = FIELDS[field]?.kind;
		if (kind) return kind;
	}
	return DE_MEDICAL_PRACTICE;
}

/** The label a page prints for a field (`gynaecology` → `Frauenheilkunde und Geburtshilfe`). */
export const osmFieldLabel = (field: string): string | null => FIELDS[field]?.label ?? null;

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

/** A practice's key: the object's type letter and id (`n123456`, `w42`, `r7`). */
export const osmKey = (object: Pick<OsmObject, "type" | "id">): string =>
	`${object.type.charAt(0)}${object.id}`;

/**
 * A practice's website: the first `http(s)` address of `website`, `contact:website` or `url`,
 * with `https://` added when it has no scheme (`www.praxis-beispiel.de`); null for anything that
 * is no web address (an e-mail, a phone number, a sentence).
 */
export function osmWebsite(tags: Readonly<Record<string, string>>): string | null {
	const raw = clean(tags.website ?? tags["contact:website"] ?? tags.url ?? "").split(/[;\s]/)[0];
	if (!raw || raw.includes("@")) return null;
	const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
	try {
		const url = new URL(withScheme);
		if (url.protocol !== "http:" && url.protocol !== "https:") return null;
		if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname)) return null;
		return url.toString().length <= 300 ? url.toString() : null;
	} catch {
		return null;
	}
}

/** Germany's box, with a margin: an object outside it is in no Land at all. */
const GERMANY = { minLng: 5.8, maxLng: 15.1, minLat: 47.2, maxLat: 55.1 };

/** The name a page prints: the mapper's, whitespace collapsed, a trailing legal form dropped. */
export function osmPracticeName(raw: string | undefined): string {
	// A group practice's partnership forms too (`GbR`, `PartG mbB`), which only practices write.
	const name = clean(raw)
		.replace(/[\s,]+(?:GbR|PartG(?:\s*mbB)?|Partnerschaft(?:sgesellschaft)?(?:\s*mbB)?)\s*$/i, "")
		.trim();
	return withoutLegalForm(name || clean(raw));
}

/**
 * Parses the extract: one row per practice, keyed by its object. A practice mapped twice (its
 * node and its building, with one name at one address) is read once, from its first object (a
 * node before a way). Left out, and counted: objects without a name (nothing to call the page),
 * what is no practice (a hospital's tags, a closed one, a vet's or an alternative practitioner's
 * named as a doctor's).
 */
export function parseOsm(data: Buffer | string): ParseResult {
	const result = emptyResult("osm");
	const extract = parseOsmExtractText(typeof data === "string" ? data : data.toString("utf8"));
	const objects = extract.states.flatMap((state) =>
		state.elements.map((element) => ({ state: state.state, element })),
	);
	// A number of more practices than this at different addresses is a call centre's or a chain's.
	const owners = new Map<string, Set<string>>();
	for (const { element } of objects) {
		const phone = toE164De(element.tags.phone ?? element.tags["contact:phone"]);
		if (!phone) continue;
		const address = nameKey(
			`${element.tags["addr:postcode"] ?? ""}${element.tags["addr:street"] ?? ""}${element.tags["addr:housenumber"] ?? ""}`,
		);
		owners.set(phone, (owners.get(phone) ?? new Set()).add(address || osmKey(element)));
	}
	const seen = new Set<string>();
	const keys = new Set<string>();
	let lineNo = 0;
	for (const { state, element } of objects) {
		lineNo++;
		result.lines++;
		const key = osmKey(element);
		if (keys.has(key)) {
			skip(result, "duplicate object");
			continue;
		}
		keys.add(key);
		const tags = element.tags;
		const point = { longitude: element.lon, latitude: element.lat };
		if (
			!Number.isFinite(point.longitude) ||
			!Number.isFinite(point.latitude) ||
			point.longitude < GERMANY.minLng ||
			point.longitude > GERMANY.maxLng ||
			point.latitude < GERMANY.minLat ||
			point.latitude > GERMANY.maxLat
		) {
			quarantine(result, lineNo, "point outside Germany", key);
			continue;
		}
		const name = osmPracticeName(tags.name);
		if (!name) {
			skip(result, "no name");
			continue;
		}
		const kind = deOsmPracticeKind(tags);
		if ("skip" in kind) {
			skip(result, kind.skip);
			continue;
		}
		const rawPostcode = clean(tags["addr:postcode"]);
		const postcode = normalizeDePostcode(rawPostcode);
		if (rawPostcode && !postcode) result.counters.invalidPostcodes++;
		const street = streetLine(tags["addr:street"] ?? tags["addr:place"], tags["addr:housenumber"]);
		const same = `${nameKey(name)}|${postcode ?? ""}|${nameKey(street ?? "")}`;
		if (street && seen.has(same)) {
			skip(result, "duplicate practice");
			continue;
		}
		seen.add(same);
		const rawPhone = tags.phone ?? tags["contact:phone"] ?? "";
		let phone = toE164De(rawPhone);
		if (rawPhone && !phone) result.counters.invalidPhones++;
		if (phone && (owners.get(phone)?.size ?? 0) > MAX_PHONE_OWNERS) {
			result.counters.sharedPhones++;
			phone = null;
		}
		const qualifications: DeQualification[] = dedupeQualifications(
			kind.fields.flatMap((field) => {
				const label = osmFieldLabel(field);
				return label ? [{ source: Q.field, code: field, label }] : [];
			}),
		);
		// The website is the page's link to the practice, kept as its qualification (as Ireland's
		// inspection reports are, #286): no column of a site holds one.
		const website = osmWebsite(tags);
		if (website) qualifications.push({ source: Q.website, code: "url", label: website });
		const row: DeFacility = {
			source: "osm",
			lineNo,
			nationalId: key,
			professionCode: kind.kind,
			name,
			street,
			postcode,
			city: clean(tags["addr:city"]),
			municipalityCode: state === "11" ? "11000000" : state === "02" ? "02000000" : null,
			stateCode: state,
			point,
			phone,
			qualifications,
		};
		result.rows.push(row);
	}
	return result;
}

/** One qualification per label: `oncology` and `haematology` print one line. */
function dedupeQualifications(qualifications: DeQualification[]): DeQualification[] {
	const labels = new Set<string>();
	return qualifications.filter((qualification) => {
		if (labels.has(qualification.label)) return false;
		labels.add(qualification.label);
		return true;
	});
}
