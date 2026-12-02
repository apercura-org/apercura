/**
 * The care homes' and hospices' lists the Länder publish as open data (#327), each read on its
 * own (a list that cannot be read is left out and keeps its pages):
 *
 * - North Rhine-Westphalia, "Heimfinder NRW" (Ministerium für Arbeit, Gesundheit und Soziales,
 *   dl-de/by-2-0), updated every day from the WTG notifications and mirrored by the Kreis Viersen
 *   as an OGC API Features collection: GeoJSON in longitude and latitude, one feature per entry
 *   with its name, street and number, postcode, town and phone. A home's short-term care
 *   (Kurzzeitpflege) is often an entry of its own at the home's address: the entries of one
 *   address are one page, the home's, which says it offers short-term care. The contact person
 *   (`ansprechpartner`), e-mail, fax, pictures and free places are never read.
 * - Berlin, "Ausgewählte Pflege- und pflegeflankierende Angebote" (Senatsverwaltung für
 *   Wissenschaft, Gesundheit und Pflege, dl-de/zero-2-0): one WFS layer of full-time care homes,
 *   one of stationary hospices, GeoJSON in ETRS89 / UTM 33N, each facility keyed by its
 *   Institutionskennzeichen (IK). The operator and its association are never read.
 * - Brandenburg, the Pflegefonds' list of facilities (Landesamt für Soziales und Versorgung,
 *   dl-de/zero-2-0, "Stand: 31.12.2025"): a CSV of name, street, number, postcode, town and
 *   sector, without coordinates or phone numbers. Its stationary and semi-stationary sector holds
 *   the care homes and the day-care centres (Tagespflege): the day-care centres, told by their
 *   names, are no care homes and are left out, as are the ambulant services and hospitals. A
 *   sole trader's name ends with the owner's ("… Inh. Vorname Name"): that part is dropped.
 * - Hamburg, "Vollstationäre Pflegeeinrichtungen" (Behörde für Arbeit, Gesundheit, Soziales,
 *   Familie und Integration, dl-de/by-2-0), updated every month: GeoJSON in ETRS89 / UTM 32N,
 *   with the name, street and number, postcode and town, and phone. E-mail, website, operator
 *   and places are never read.
 * - Thuringia, "Alten- und Pflegeheime in Thüringen" (TMSGAF through the GDI-Th, CC BY 4.0, files
 *   of December 2023) and "Hospizstandorte und Hilfsangebote in Thüringen" (Thüringer Hospiz- und
 *   Palliativverband through the GDI-Th, CC BY 4.0, revised 2026-04-01): point shapefiles in
 *   ETRS89 / UTM 32N. The homes' e-mail addresses (often a person's) and their operator's
 *   address are never read. Of the hospice list only the stationary hospices and the ambulant
 *   hospice services are hospices; its palliative wards (a hospital's), SAPV teams, self-help
 *   and bereavement groups are left out.
 *
 * Facilities, never people (docs/adr/0002-multi-country.md, "Germany"): a page prints the
 * facility's name without its legal form, and its address.
 */
import { normalizeDePostcode, toE164De } from "@apercura/core";
import { DE_CARE_HOME, DE_HOSPICE } from "@apercura/core/taxonomy";
import { readDbf, readShpPoints } from "../../lib/shapefile";
import { parseQuotedRecord } from "../../lib/text";
import { utmToLonLat } from "../../lib/utm";
import { readZipEntries } from "../../lib/zip";
import { MAX_PHONE_OWNERS } from "./destatis";
import { clean, deSiteKey, streetLine, withoutLegalForm } from "./names";
import {
	type DeFacility,
	type DeQualification,
	type DeSourceId,
	emptyResult,
	type ParseResult,
	DE_QUALIFICATION_SOURCES as Q,
	quarantine,
	skip,
} from "./types";

type Point = { longitude: number; latitude: number };

/** A point inside a Land's box, with a margin: else it is not in the Land at all. */
const BOUNDS: Readonly<
	Record<string, { minLng: number; maxLng: number; minLat: number; maxLat: number }>
> = {
	"02": { minLng: 9.6, maxLng: 10.4, minLat: 53.35, maxLat: 53.97 },
	"05": { minLng: 5.8, maxLng: 9.5, minLat: 50.3, maxLat: 52.6 },
	"11": { minLng: 13.05, maxLng: 13.8, minLat: 52.3, maxLat: 52.7 },
	"12": { minLng: 11.2, maxLng: 14.8, minLat: 51.3, maxLat: 53.6 },
	"16": { minLng: 9.8, maxLng: 12.7, minLat: 50.1, maxLat: 51.7 },
};

export const inState = (state: string, point: Point | null): Point | null => {
	const box = BOUNDS[state];
	return point &&
		box &&
		point.longitude >= box.minLng &&
		point.longitude <= box.maxLng &&
		point.latitude >= box.minLat &&
		point.latitude <= box.maxLat
		? point
		: null;
};

/** The municipality keys of the city states, whose every facility lies in the one Gemeinde. */
const CITY_STATE_MUNICIPALITY: Readonly<Record<string, string>> = {
	"02": "02000000",
	"11": "11000000",
};

/** HTML entities the Heimfinder writes its names with (`Haus H&ouml;rn`). */
const ENTITIES: Readonly<Record<string, string>> = {
	amp: "&",
	quot: '"',
	apos: "'",
	lt: "<",
	gt: ">",
	nbsp: " ",
	auml: "ä",
	ouml: "ö",
	uuml: "ü",
	Auml: "Ä",
	Ouml: "Ö",
	Uuml: "Ü",
	szlig: "ß",
	eacute: "é",
	egrave: "è",
	aacute: "á",
	agrave: "à",
	acute: "´",
	deg: "°",
	ndash: "–",
	mdash: "—",
	bdquo: "„",
	ldquo: "“",
	rdquo: "”",
	sbquo: "‚",
	lsquo: "‘",
	rsquo: "’",
};

/** Decodes HTML entities in one pass, so a decoded `&amp;` is never decoded again. */
export function decodeEntities(value: string): string {
	return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, body: string) => {
		if (body.startsWith("#x") || body.startsWith("#X")) {
			return String.fromCodePoint(Number.parseInt(body.slice(2), 16));
		}
		if (body.startsWith("#")) return String.fromCodePoint(Number.parseInt(body.slice(1), 10));
		return ENTITIES[body] ?? entity;
	});
}

/**
 * A sole trader's name ends with its owner's: "Pflegeheim Sonnenschein Inh. Vorname Name", "…
 * - Inhaberin Vorname Name". The facility is named without the person.
 */
const OWNER = /[\s,–-]*\b(?:Inh\.|Inhaber(?:in)?\b|Inh\b).*$/i;

/** The name a care home's or hospice's page prints: no entities, owner or legal form. */
export function careName(raw: string | null | undefined): string {
	const text = clean(clean(decodeEntities(clean(raw))).replace(OWNER, ""));
	// A name quoted whole (`"Tagesbetreuung Karstädt"`) loses its quotes, never a quoted part.
	const whole = /^"([^"]+)"$/.exec(text);
	return withoutLegalForm(whole?.[1] ?? text);
}

/** Day care (Tagespflege) and day centres: no care homes. */
const DAY_CARE =
	/tages(?:-\s*und\s*nacht)?pflege|tagespflegen|tagesstätte|tagestreff|tagesbetreuung|tagesgäste|tagesgruppe|nachtpflege|day\s*care|daycare/i;

/** Short-term care (Kurzzeitpflege), as an entry's name says it. */
const SHORT_TERM = /kurzzeit/i;

const SHORT_TERM_OFFER: DeQualification = {
	source: Q.careOffer,
	code: "SHORT_TERM",
	label: "Kurzzeitpflege",
};

type Feature = {
	geometry?: { type?: string; coordinates?: unknown } | null;
	properties?: Record<string, unknown> | null;
};

const text = (value: unknown) =>
	typeof value === "string" ? clean(value) : typeof value === "number" ? String(value) : "";

function features(data: Buffer, label: string, property: string): Feature[] {
	const collection = JSON.parse(data.toString("utf8")) as { features?: Feature[] };
	if (!Array.isArray(collection.features)) {
		throw new Error(`${label} is not a GeoJSON feature collection`);
	}
	const list = collection.features;
	if (list.length > 0 && !list.some((feature) => property in (feature.properties ?? {}))) {
		throw new Error(`${label} has no ${property} property`);
	}
	return list;
}

/** The first point of a Point or MultiPoint geometry, as published (projected or not). */
function firstCoordinates(feature: Feature): [number, number] | null {
	const geometry = feature.geometry;
	const coordinates =
		geometry?.type === "Point"
			? geometry.coordinates
			: geometry?.type === "MultiPoint" && Array.isArray(geometry.coordinates)
				? geometry.coordinates[0]
				: null;
	return Array.isArray(coordinates) &&
		typeof coordinates[0] === "number" &&
		typeof coordinates[1] === "number"
		? [coordinates[0], coordinates[1]]
		: null;
}

/** Counts each number's owners: a number shared by more than three facilities is no one's. */
function phoneOwners(phones: readonly (string | null)[]): Map<string, number> {
	const owners = new Map<string, number>();
	for (const phone of phones) if (phone) owners.set(phone, (owners.get(phone) ?? 0) + 1);
	return owners;
}

function ownPhone(result: ParseResult, raw: string, owners: Map<string, number>): string | null {
	const phone = toE164De(raw);
	if (raw && !phone) result.counters.invalidPhones++;
	if (phone && (owners.get(phone) ?? 0) > MAX_PHONE_OWNERS) {
		result.counters.sharedPhones++;
		return null;
	}
	return phone;
}

function postcodeOf(result: ParseResult, raw: string): string | null {
	const postcode = normalizeDePostcode(raw);
	if (raw && !postcode) result.counters.invalidPostcodes++;
	return postcode;
}

/** A row of one of the care lists, the defaults of the list's Land filled in. */
function facility(
	source: DeSourceId,
	row: Omit<DeFacility, "source" | "municipalityCode"> & { municipalityCode?: string | null },
): DeFacility {
	return {
		source,
		...row,
		municipalityCode: row.municipalityCode ?? CITY_STATE_MUNICIPALITY[row.stateCode] ?? null,
	};
}

/**
 * Parses the Heimfinder NRW (GeoJSON). The entries at one address (postcode, street and number)
 * are one home: its page is keyed by that address, named after the entry that is not the
 * short-term care, else the first, and says whether the home offers short-term care.
 */
export function parseNrwHomes(data: Buffer): ParseResult {
	const result = emptyResult("pfl-nw");
	const list = features(data, "The Heimfinder NRW", "strasse");
	type Entry = {
		lineNo: number;
		objectId: number;
		name: string;
		street: string;
		rawPostcode: string;
		city: string;
		phone: string;
		point: Point | null;
	};
	const groups = new Map<string, Entry[]>();
	for (const [index, feature] of list.entries()) {
		const lineNo = index + 1;
		result.lines++;
		const properties = feature.properties ?? {};
		const name = careName(text(properties.name));
		const street = clean(decodeEntities(text(properties.strasse)));
		const rawPostcode = text(properties.plz);
		const city = clean(decodeEntities(text(properties.ort)));
		const objectId = Number(properties.OBJECTID);
		if (!name) {
			quarantine(result, lineNo, "no name", rawPostcode);
			continue;
		}
		if (!city || !street) {
			quarantine(result, lineNo, city ? "no street" : "no town", rawPostcode);
			continue;
		}
		if (DAY_CARE.test(name) && !SHORT_TERM.test(name)) {
			skip(result, "day care");
			continue;
		}
		const coordinates = firstCoordinates(feature);
		const key = deSiteKey(["pfl-nw", rawPostcode, street]);
		const entries = groups.get(key) ?? [];
		entries.push({
			lineNo,
			objectId: Number.isFinite(objectId) ? objectId : lineNo,
			name,
			street,
			rawPostcode,
			city,
			phone: text(properties.telefon),
			point: coordinates ? { longitude: coordinates[0], latitude: coordinates[1] } : null,
		});
		groups.set(key, entries);
	}
	const homes = [...groups].map(([key, entries]) => {
		const ordered = [...entries].sort((a, b) => a.objectId - b.objectId);
		const home = ordered.find((entry) => !SHORT_TERM.test(entry.name)) ?? ordered[0];
		return { key, entries: ordered, home: home as Entry };
	});
	const owners = phoneOwners(homes.map(({ home }) => toE164De(home.phone)));
	for (const { key, entries, home } of homes) {
		for (const _ of entries.slice(1)) skip(result, "merged into its home");
		result.rows.push(
			facility("pfl-nw", {
				lineNo: home.lineNo,
				nationalId: key,
				professionCode: DE_CARE_HOME,
				name: home.name,
				street: streetLine(home.street),
				postcode: postcodeOf(result, home.rawPostcode),
				city: home.city,
				stateCode: "05",
				point: inState("05", home.point),
				phone: ownPhone(result, home.phone, owners),
				qualifications: entries.some((entry) => SHORT_TERM.test(entry.name))
					? [SHORT_TERM_OFFER]
					: [],
			}),
		);
	}
	return result;
}

/** The kind of a Berlin layer's facilities (`einrichtung_typ_kurz`). */
const BERLIN_KINDS = {
	"pfl-be": { type: "PVOLL", profession: DE_CARE_HOME },
	"hos-be": { type: "HOSPZ", profession: DE_HOSPICE },
} as const;

/** Parses one of Berlin's care layers (GeoJSON, UTM 33N): its care homes or its hospices. */
export function parseBerlinCare(source: "pfl-be" | "hos-be", data: Buffer): ParseResult {
	const result = emptyResult(source);
	const kind = BERLIN_KINDS[source];
	const list = features(data, `Berlin's ${source} layer`, "ik_nummer");
	const seen = new Set<string>();
	for (const [index, feature] of list.entries()) {
		const lineNo = index + 1;
		result.lines++;
		const properties = feature.properties ?? {};
		const id = text(properties.ik_nummer);
		const type = text(properties.einrichtung_typ_kurz);
		if (type && type !== kind.type) {
			skip(result, `other kind (${type})`);
			continue;
		}
		if (!/^\d{9}$/.test(id)) {
			quarantine(result, lineNo, "no IK", id);
			continue;
		}
		if (seen.has(id)) {
			skip(result, "duplicate IK");
			continue;
		}
		const name = careName(text(properties.einrichtung_name));
		if (!name) {
			quarantine(result, lineNo, "no name", id);
			continue;
		}
		seen.add(id);
		const coordinates = firstCoordinates(feature);
		const point = coordinates ? utmToLonLat(coordinates[0], coordinates[1], 33) : null;
		result.rows.push(
			facility(source, {
				lineNo,
				nationalId: id,
				professionCode: kind.profession,
				name,
				street: streetLine(text(properties.gc_strasse)),
				postcode: postcodeOf(result, text(properties.gc_plz)),
				city: text(properties.gc_ort) || "Berlin",
				stateCode: "11",
				point: inState("11", point),
				phone: null,
				qualifications:
					source === "hos-be"
						? [{ source: Q.hospiceType, code: "STATIONARY", label: "Stationäres Hospiz" }]
						: [],
			}),
		);
	}
	return result;
}

/** The Pflegefonds' sectors (the CSV's sixth column). */
const BRANDENBURG_CARE_SECTOR = /^station[äa]re\s*\/\s*teilstation[äa]re pflegeeinrichtung$/i;

/**
 * Parses Brandenburg's Pflegefonds list (CSV, `;`, no header: name, street, number, postcode,
 * town, sector). Throws when it does not have six columns.
 */
export function parseBrandenburgCare(data: Buffer): ParseResult {
	const result = emptyResult("pfl-bb");
	const lines = data
		.toString("utf8")
		.replace(/^\uFEFF/, "")
		.split(/\r?\n/);
	const seen = new Set<string>();
	let pending: string | null = null;
	let lineNo = 0;
	let records = 0;
	for (const line of lines) {
		lineNo++;
		const input: string = pending === null ? line : `${pending}\n${line}`;
		if (!input.trim()) continue;
		const fields = parseQuotedRecord(input, ";");
		if (fields === null) {
			pending = input;
			continue;
		}
		pending = null;
		records++;
		if (fields.length < 6) {
			if (records <= 3) throw new Error(`Brandenburg's list has ${fields.length} columns, not 6`);
			result.lines++;
			quarantine(result, lineNo, "short line", String(lineNo));
			continue;
		}
		result.lines++;
		const [rawName, rawStreet, rawNumber, rawPostcode, rawTown, rawSector] = fields.map((field) =>
			clean(field),
		);
		const sector = rawSector ?? "";
		if (!BRANDENBURG_CARE_SECTOR.test(sector)) {
			const reason = /ambulant/i.test(sector)
				? "ambulant service"
				: /krankenhaus/i.test(sector)
					? "hospital"
					: "other sector";
			skip(result, reason);
			continue;
		}
		const name = careName(rawName);
		if (!name) {
			quarantine(result, lineNo, "no name", rawPostcode ?? "");
			continue;
		}
		if (DAY_CARE.test(name)) {
			skip(result, "day care");
			continue;
		}
		const city = clean(rawTown);
		if (!city) {
			quarantine(result, lineNo, "no town", rawPostcode ?? "");
			continue;
		}
		const key = deSiteKey(["pfl-bb", rawPostcode, rawStreet, rawNumber, name]);
		if (seen.has(key)) {
			skip(result, "duplicate facility");
			continue;
		}
		seen.add(key);
		result.rows.push(
			facility("pfl-bb", {
				lineNo,
				nationalId: key,
				professionCode: DE_CARE_HOME,
				name,
				street: streetLine(rawStreet, rawNumber),
				postcode: postcodeOf(result, rawPostcode ?? ""),
				city,
				stateCode: "12",
				point: null,
				phone: null,
				qualifications: SHORT_TERM.test(name) ? [SHORT_TERM_OFFER] : [],
			}),
		);
	}
	return result;
}

/** Parses Hamburg's full-time care homes (GeoJSON, UTM 32N). */
export function parseHamburgCare(data: Buffer): ParseResult {
	const result = emptyResult("pfl-hh");
	const list = features(data, "Hamburg's list", "einrichtungsname");
	const owners = phoneOwners(
		list.map((feature) => toE164De(text(feature.properties?.telefonnummer))),
	);
	const seen = new Set<string>();
	for (const [index, feature] of list.entries()) {
		const lineNo = index + 1;
		result.lines++;
		const properties = feature.properties ?? {};
		const name = careName(text(properties.einrichtungsname));
		const street = text(properties.adresse);
		// `ort` is the postcode and the town: "22301 Hamburg".
		const town = /^(\d{5})\s+(.+)$/.exec(text(properties.ort));
		const rawPostcode = town?.[1] ?? "";
		if (!name) {
			quarantine(result, lineNo, "no name", rawPostcode);
			continue;
		}
		const key = deSiteKey(["pfl-hh", rawPostcode, street, name]);
		if (seen.has(key)) {
			skip(result, "duplicate facility");
			continue;
		}
		seen.add(key);
		const coordinates = firstCoordinates(feature);
		const point = coordinates ? utmToLonLat(coordinates[0], coordinates[1], 32) : null;
		result.rows.push(
			facility("pfl-hh", {
				lineNo,
				nationalId: key,
				professionCode: DE_CARE_HOME,
				name,
				street: streetLine(street),
				postcode: postcodeOf(result, rawPostcode),
				city: clean(town?.[2]) || "Hamburg",
				stateCode: "02",
				point: inState("02", point),
				phone: ownPhone(result, text(properties.telefonnummer), owners),
				qualifications: [],
			}),
		);
	}
	return result;
}

/** A shapefile in a ZIP: its table and points, checked to hold the columns it needs. */
function readShapefile(archive: Buffer, label: string, columns: readonly string[]) {
	const entries = readZipEntries(archive, (name) => /\.(dbf|shp)$/i.test(name));
	const dbf = entries.find((entry) => /\.dbf$/i.test(entry.name));
	const shp = entries.find((entry) => /\.shp$/i.test(entry.name));
	if (!dbf || !shp) throw new Error(`${label}: the archive has no .dbf and .shp`);
	const table = readDbf(dbf.data);
	const points = readShpPoints(shp.data);
	const missing = columns.filter((name) => !table.fields.some((field) => field.name === name));
	if (missing.length > 0) throw new Error(`${label}: the table lacks ${missing.join(", ")}`);
	if (points.length !== table.records.length) {
		throw new Error(`${label}: ${table.records.length} records but ${points.length} points`);
	}
	return { records: table.records, points };
}

const THURINGIA_HOME_COLUMNS = ["name", "plz", "ort", "strasse", "telefon"];

/** Parses Thuringia's care homes (a point shapefile in a ZIP, UTM 32N). */
export function parseThuringiaCare(archive: Buffer): ParseResult {
	const result = emptyResult("pfl-th");
	const { records, points } = readShapefile(archive, "Thuringia's homes", THURINGIA_HOME_COLUMNS);
	const owners = phoneOwners(records.map((record) => toE164De(clean(record.telefon))));
	const seen = new Set<string>();
	for (const [index, record] of records.entries()) {
		const lineNo = index + 1;
		result.lines++;
		const name = careName(record.name);
		const rawPostcode = clean(record.plz);
		const street = clean(record.strasse);
		const city = clean(record.ort);
		if (!name || !city) {
			quarantine(result, lineNo, name ? "no town" : "no name", rawPostcode);
			continue;
		}
		if (DAY_CARE.test(name) && !SHORT_TERM.test(name)) {
			skip(result, "day care");
			continue;
		}
		const key = deSiteKey(["pfl-th", rawPostcode, street, name]);
		if (seen.has(key)) {
			skip(result, "duplicate facility");
			continue;
		}
		seen.add(key);
		const shape = points[index];
		const point = shape ? utmToLonLat(shape.x, shape.y, 32) : null;
		result.rows.push(
			facility("pfl-th", {
				lineNo,
				nationalId: key,
				professionCode: DE_CARE_HOME,
				name,
				street: streetLine(street),
				postcode: postcodeOf(result, rawPostcode),
				city,
				stateCode: "16",
				point: inState("16", point),
				phone: ownPhone(result, clean(record.telefon), owners),
				qualifications: SHORT_TERM.test(name) ? [SHORT_TERM_OFFER] : [],
			}),
		);
	}
	return result;
}

/** The hospice list's kinds (`art`) that are hospices, and how a page names them. */
const THURINGIA_HOSPICE_KINDS: Readonly<Record<string, DeQualification>> = {
	"stationäre hospizangebote": {
		source: Q.hospiceType,
		code: "STATIONARY",
		label: "Stationäres Hospiz",
	},
	"ambulante hospizarbeit": {
		source: Q.hospiceType,
		code: "AMBULANT",
		label: "Ambulanter Hospizdienst",
	},
};

const THURINGIA_HOSPICE_COLUMNS = ["name", "art", "strasse", "hnr", "plz", "ort"];

/** Parses Thuringia's hospice list (a point shapefile in a ZIP, UTM 32N): its hospices only. */
export function parseThuringiaHospices(archive: Buffer): ParseResult {
	const result = emptyResult("hos-th");
	const { records, points } = readShapefile(
		archive,
		"Thuringia's hospices",
		THURINGIA_HOSPICE_COLUMNS,
	);
	const seen = new Set<string>();
	for (const [index, record] of records.entries()) {
		const lineNo = index + 1;
		result.lines++;
		const art = clean(record.art);
		const kind = THURINGIA_HOSPICE_KINDS[art.toLowerCase()];
		if (!kind) {
			skip(result, art ? `not a hospice (${art})` : "not a hospice");
			continue;
		}
		const name = careName(record.name);
		const rawPostcode = clean(record.plz);
		const city = clean(record.ort);
		if (!name || !city) {
			quarantine(result, lineNo, name ? "no town" : "no name", rawPostcode);
			continue;
		}
		const key = deSiteKey(["hos-th", rawPostcode, record.strasse, record.hnr, name]);
		if (seen.has(key)) {
			skip(result, "duplicate facility");
			continue;
		}
		seen.add(key);
		const shape = points[index];
		const point = shape ? utmToLonLat(shape.x, shape.y, 32) : null;
		result.rows.push(
			facility("hos-th", {
				lineNo,
				nationalId: key,
				professionCode: DE_HOSPICE,
				name,
				street: streetLine(record.strasse, record.hnr),
				postcode: postcodeOf(result, rawPostcode),
				city,
				stateCode: "16",
				point: inState("16", point),
				phone: null,
				qualifications: [kind],
			}),
		);
	}
	return result;
}
