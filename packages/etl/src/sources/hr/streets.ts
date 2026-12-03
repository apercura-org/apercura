/**
 * The streets of the City of Zagreb and the city district (gradska četvrt) of each house number,
 * and the streets of the settlements around it: what places a Zagreb institution whose list
 * writes only "Zagreb" (the pharmacies, the hospitals) in its district, from its street.
 *
 * Sources, both under Croatia's Otvorena dozvola:
 * - the State Geodetic Administration's addresses (Državna geodetska uprava, register of spatial
 *   units, INSPIRE download "Adrese"): every house number with its point (ETRS89-LAEA), its
 *   street and its settlement, one archive of GML files;
 * - the City of Zagreb's city districts (data.zagreb.hr, "Gradske četvrti – prostorna jedinica
 *   mjesne samouprave"): seventeen polygons (HTRS96/TM), named as GeoNames names the districts.
 *
 * Each house number is put in the district whose polygon holds its point. Only what the locator
 * needs is kept, in the locator (`./places.ts`): a street wholly in one district keeps that
 * district; a street across districts keeps its house numbers and their districts. Points are
 * never kept: a practice stays at its district's point, never at its building. Pure functions
 * apart from reading the archives handed in; no I/O.
 */
import type { Readable } from "node:stream";
import { bboxOf, contains, type Point, type PolygonGeometry } from "../../lib/geometry";
import { readDbf, readShpPolygons } from "../../lib/shapefile";
import { HTRS96_TM, laeaEuropeToLonLat, transverseMercatorToLonLat } from "../../lib/utm";
import { readZipEntries, zipEntryStream } from "../../lib/zip";
import { foldLabel } from "./names";

/** The two archives, as published. */
export const HR_STREET_URLS = {
	addresses: "https://geoportal.dgu.hr/services/atom/INSPIRE_Addresses_(AD).zip",
	districts:
		"https://data.zagreb.hr/dataset/9c52e229-09bf-4569-8e01-37f338070d02/resource/f2406ad9-34bf-4235-aa24-d71a08ae2863/download/rpj_gc.zip",
} as const;

/** The City of Zagreb's official code among the counties. */
export const ZAGREB_COUNTY = "21";

/** What the locator keeps of the two sources. */
export type HrStreets = {
	/** The GeoNames codes of Zagreb's districts, which `zagreb` refers to by index. */
	districts: string[];
	/**
	 * Zagreb's streets, by settlement (`Zagreb`, `Sesvete`…: the city counts seventy) and by name
	 * as the register writes them (`Avenija Gojka Šuška`): the index of the district the whole
	 * street is in, or, for a street across districts, its house numbers and their districts'
	 * indexes in pairs (`[2, 4, 4, 4, 1, 7…]`), by number.
	 */
	zagreb: Record<string, Record<string, number | number[]>>;
	/**
	 * The streets of the settlements around Zagreb (Zagreb County's), as the register writes them,
	 * by the settlement's folded name (several settlements of one name share an entry).
	 */
	around: Record<string, string[]>;
};

/** A district polygon, in longitudes and latitudes, and its GeoNames code. */
type District = { code: string; geometry: PolygonGeometry; box: [number, number, number, number] };

/**
 * Zagreb's districts from the city's shapefile (a ZIP of `.shp` and `.dbf`, names in
 * Windows-1250), each matched to the GeoNames district of its name (`communes`: county 21's).
 * Throws when a polygon names no district GeoNames knows, or when the archive holds none.
 */
export function readZagrebDistricts(
	archive: Buffer,
	communes: readonly { code: string; name: string; county: string }[],
): District[] {
	const entries = readZipEntries(archive, (name) => /\.(shp|dbf)$/i.test(name));
	const shp = entries.find((entry) => /\.shp$/i.test(entry.name));
	const dbf = entries.find((entry) => /\.dbf$/i.test(entry.name));
	if (!shp || !dbf) throw new Error("Zagreb's districts: no .shp and .dbf in the archive");
	const table = readDbf(dbf.data, { encoding: "windows-1250" });
	const polygons = readShpPolygons(shp.data);
	const byName = new Map(
		communes
			.filter((commune) => commune.county === ZAGREB_COUNTY)
			.map((commune) => [foldLabel(commune.name), commune.code]),
	);
	const districts: District[] = [];
	for (const [index, record] of table.records.entries()) {
		const name = record.JMS_IME ?? "";
		const code = byName.get(foldLabel(name));
		if (!code) throw new Error(`Zagreb's districts: "${name}" is no district of GeoNames`);
		const rings = polygons[index];
		if (!rings) continue;
		const geometry: PolygonGeometry = {
			type: "Polygon",
			coordinates: rings.map((ring) =>
				ring.map((point) => {
					const { longitude, latitude } = transverseMercatorToLonLat(point.x, point.y, HTRS96_TM);
					return [longitude, latitude];
				}),
			),
		};
		districts.push({ code, geometry, box: bboxOf(geometry) });
	}
	if (districts.length === 0) throw new Error("Zagreb's districts: no polygon");
	return districts;
}

/**
 * The `gml:id` and the name of each feature of a small GML file (streets, settlements), but
 * the country's (the one administrative unit of the first order).
 */
function namesOf(gml: string, feature: string): Map<string, string> {
	const names = new Map<string, string>();
	const id = new RegExp(`<ad:${feature} gml:id="${feature}\\.(\\d+)"`);
	for (const member of gml.split("</wfs:member>")) {
		const found = id.exec(member)?.[1];
		const name = /<gn:text>([^<]*)<\/gn:text>/.exec(member)?.[1];
		if (!found || name === undefined || /AdministrativeHierarchyLevel\/1stOrder/.test(member)) {
			continue;
		}
		names.set(found, decodeXml(name).trim());
	}
	return names;
}

const decodeXml = (text: string) =>
	text
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&amp;/g, "&");

/**
 * The post office of each `gml:id` of the register's `PostalDescriptor.gml` (`47303`, Josipdol's).
 */
export function postOfficesOf(gml: string): Map<string, string> {
	const codes = new Map<string, string>();
	for (const member of gml.split("</wfs:member>")) {
		const id = /<ad:PostalDescriptor gml:id="PostalDescriptor\.(\d+)"/.exec(member)?.[1];
		const code = /<ad:postCode>\s*(\d{5})\s*<\/ad:postCode>/.exec(member)?.[1];
		if (id && code) codes.set(id, code);
	}
	return codes;
}

/** One address of the register, as read. */
export type HrRegisterAddress = {
	street: string | null;
	settlement: string | null;
	/** The settlement's `gml:id` (two settlements may share a name), or null. */
	settlementId: string | null;
	/** The house number's digits (`12` of `12A`), or null. */
	number: number | null;
	/** The address's post office (`47303`), or null. */
	postcode: string | null;
	point: Point;
};

/**
 * Reads the addresses of the register's `Address.gml` as a stream (2.6 GB inflated, never held
 * whole): each one's street and settlement by name (`streets`, `settlements`, by `gml:id`), post
 * office (`postOffices`, by `gml:id`), house number and point. Calls `keep` with each.
 */
export async function readRegisterAddresses(
	stream: Readable,
	streets: ReadonlyMap<string, string>,
	settlements: ReadonlyMap<string, string>,
	keep: (address: HrRegisterAddress) => void,
	postOffices: ReadonlyMap<string, string> = new Map(),
): Promise<number> {
	const decoder = new TextDecoder("utf-8");
	let buffer = "";
	let count = 0;
	const read = (member: string) => {
		const pos = /<gml:pos>([\d.]+) ([\d.]+)<\/gml:pos>/.exec(member);
		if (!pos) return;
		// EPSG:3035's axes are northing, then easting.
		const point = laeaEuropeToLonLat(Number(pos[2]), Number(pos[1]));
		const designator = /<ad:designator>([^<]+)<\/ad:designator>/.exec(member)?.[1] ?? "";
		const digits = /^\d+/.exec(designator.trim())?.[0];
		const street = /xlink:href="#ThoroughfareName\.(\d+)"/.exec(member)?.[1];
		let settlement: string | null = null;
		let settlementId: string | null = null;
		for (const match of member.matchAll(/xlink:href="#AdminUnitName\.(\d+)"/g)) {
			settlement = settlements.get(match[1] ?? "") ?? null;
			if (settlement) {
				settlementId = match[1] ?? null;
				break;
			}
		}
		const post = /xlink:href="#PostalDescriptor\.(\d+)"/.exec(member)?.[1];
		count++;
		keep({
			street: street ? (streets.get(street) ?? null) : null,
			settlement,
			settlementId,
			number: digits ? Number(digits) : null,
			postcode: post ? (postOffices.get(post) ?? null) : null,
			point,
		});
	};
	for await (const chunk of stream) {
		buffer += decoder.decode(chunk as Buffer, { stream: true });
		let start = 0;
		for (;;) {
			const end = buffer.indexOf("</wfs:member>", start);
			if (end < 0) break;
			read(buffer.slice(start, end));
			start = end + 13;
		}
		buffer = buffer.slice(start);
	}
	buffer += decoder.decode();
	if (buffer.includes("<ad:Address ")) read(buffer);
	return count;
}

/** `[west, south, east, north]` around points, widened by `margin` degrees. */
export function boxAround(
	points: readonly { longitude: number; latitude: number }[],
	margin: number,
): [number, number, number, number] {
	const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
	for (const point of points) {
		box[0] = Math.min(box[0], point.longitude);
		box[1] = Math.min(box[1], point.latitude);
		box[2] = Math.max(box[2], point.longitude);
		box[3] = Math.max(box[3], point.latitude);
	}
	return [box[0] - margin, box[1] - margin, box[2] + margin, box[3] + margin];
}

const inBox = (box: readonly number[], point: Point) =>
	point.longitude >= (box[0] ?? 0) &&
	point.longitude <= (box[2] ?? 0) &&
	point.latitude >= (box[1] ?? 0) &&
	point.latitude <= (box[3] ?? 0);

/**
 * A settlement of the register (naselje), with the post offices of its addresses: what gives each
 * settlement of the places its own post office (`./places.ts`, #350), where GeoNames' postal file
 * gives the head office a village's sub-office reports to (`47300` Ogulin for Josipdol, `47303`).
 */
export type HrRegisterSettlement = {
	name: string;
	/** The mean point of its addresses. */
	longitude: number;
	latitude: number;
	/** Its addresses with a post office, and how many are each post office's. */
	addresses: number;
	postcodes: Record<string, number>;
};

/** What the register's archive gives the places: Zagreb's streets, and every settlement's post offices. */
export type HrRegister = { streets: HrStreets; settlements: HrRegisterSettlement[] };

/**
 * Zagreb's streets and districts, and the streets around Zagreb, from the register's archive and
 * the city's districts (`readZagrebDistricts`), and the post offices of every settlement's
 * addresses. `around` bounds the settlements whose streets are kept (Zagreb County's, from the
 * places). Throws when the archive lacks one of its files or places no address in Zagreb; an
 * archive without its post offices (`PostalDescriptor.gml`) gives no settlement a post office.
 */
export async function buildHrStreets(
	addressesArchive: Buffer,
	districts: readonly District[],
	around: readonly [number, number, number, number],
): Promise<HrRegister> {
	const [streetsFile] = readZipEntries(addressesArchive, (name) => name === "ThoroughfareName.gml");
	const [settlementsFile] = readZipEntries(
		addressesArchive,
		(name) => name === "AdminUnitName.gml",
	);
	const [postOfficesFile] = readZipEntries(
		addressesArchive,
		(name) => name === "PostalDescriptor.gml",
	);
	const stream = zipEntryStream(addressesArchive, "Address.gml", 2 ** 32 - 1);
	if (!streetsFile || !settlementsFile || !stream) {
		throw new Error(
			"DGU addresses: the archive lacks Address.gml, ThoroughfareName.gml or AdminUnitName.gml",
		);
	}
	const streetNames = namesOf(streetsFile.data.toString("utf8"), "ThoroughfareName");
	const settlementNames = namesOf(settlementsFile.data.toString("utf8"), "AdminUnitName");
	const postOffices = postOfficesOf(postOfficesFile?.data.toString("utf8") ?? "");
	type Tally = { name: string; lon: number; lat: number; n: number; codes: Map<string, number> };
	const tallies = new Map<string, Tally>();
	const city = districts.reduce<[number, number, number, number]>(
		(box, district) => [
			Math.min(box[0], district.box[0]),
			Math.min(box[1], district.box[1]),
			Math.max(box[2], district.box[2]),
			Math.max(box[3], district.box[3]),
		],
		[Infinity, Infinity, -Infinity, -Infinity],
	);
	const codes = districts.map((district) => district.code);
	// Zagreb's streets: each house number's districts, by settlement and street; a number the
	// register gives no digits keeps its street's district all the same.
	type Street = { numbers: Map<number, Set<number>>; all: Set<number> };
	const zagrebStreets = new Map<string, Map<string, Street>>();
	const aroundStreets = new Map<string, Set<string>>();
	const keep = (address: HrRegisterAddress) => {
		if (address.settlementId && address.settlement && address.postcode) {
			const tally = tallies.get(address.settlementId) ?? {
				name: address.settlement,
				lon: 0,
				lat: 0,
				n: 0,
				codes: new Map<string, number>(),
			};
			tally.lon += address.point.longitude;
			tally.lat += address.point.latitude;
			tally.n++;
			tally.codes.set(address.postcode, (tally.codes.get(address.postcode) ?? 0) + 1);
			tallies.set(address.settlementId, tally);
		}
		if (!address.street) return;
		const district = inBox(city, address.point)
			? districts.findIndex((candidate) =>
					contains(candidate.geometry, address.point, candidate.box),
				)
			: -1;
		if (district >= 0) {
			const settlement = address.settlement ?? "";
			const streets = zagrebStreets.get(settlement) ?? new Map<string, Street>();
			zagrebStreets.set(settlement, streets);
			const street = streets.get(address.street) ?? { numbers: new Map(), all: new Set() };
			streets.set(address.street, street);
			street.all.add(district);
			if (address.number !== null) {
				const set = street.numbers.get(address.number) ?? new Set<number>();
				set.add(district);
				street.numbers.set(address.number, set);
			}
			return;
		}
		if (address.settlement && inBox(around, address.point)) {
			const key = foldLabel(address.settlement);
			const set = aroundStreets.get(key) ?? new Set<string>();
			set.add(address.street);
			aroundStreets.set(key, set);
		}
	};
	await readRegisterAddresses(stream, streetNames, settlementNames, keep, postOffices);
	if (zagrebStreets.size === 0) throw new Error("DGU addresses: no address in Zagreb's districts");
	const zagreb: HrStreets["zagreb"] = {};
	for (const settlement of [...zagrebStreets.keys()].sort()) {
		const out: Record<string, number | number[]> = {};
		const streets = zagrebStreets.get(settlement) ?? new Map<string, Street>();
		for (const name of [...streets.keys()].sort()) {
			const street = streets.get(name);
			if (!street) continue;
			if (street.all.size === 1) {
				out[name] = [...street.all][0] ?? 0;
				continue;
			}
			const pairs: number[] = [];
			for (const number of [...street.numbers.keys()].sort((a, b) => a - b)) {
				for (const district of [...(street.numbers.get(number) ?? [])].sort((a, b) => a - b)) {
					pairs.push(number, district);
				}
			}
			out[name] = pairs;
		}
		zagreb[settlement] = out;
	}
	const aroundOut: Record<string, string[]> = {};
	for (const key of [...aroundStreets.keys()].sort()) {
		aroundOut[key] = [...(aroundStreets.get(key) ?? [])].sort();
	}
	const settlements: HrRegisterSettlement[] = [...tallies.values()].map((tally) => ({
		name: tally.name,
		longitude: tally.lon / tally.n,
		latitude: tally.lat / tally.n,
		addresses: tally.n,
		postcodes: Object.fromEntries([...tally.codes].sort(([a], [b]) => a.localeCompare(b))),
	}));
	return { streets: { districts: codes, zagreb, around: aroundOut }, settlements };
}

/** Words a street's name carries or drops at will (`Kišpatićeva` for `Kišpatićeva ulica`). */
const STREET_WORD = new Set(["ulica", "ul"]);
/** Kinds of street a list may drop as well (`Mirogojska` for `Mirogojska cesta`). */
const STREET_KINDS = new Set([
	"cesta",
	"c",
	"trg",
	"put",
	"avenija",
	"av",
	"odvojak",
	"prilaz",
	"setaliste",
	"naselje",
	"nas",
	"vijenac",
	"stube",
]);

/** A word of a street's name, folded, and whether it was written short (`G.`, `Av.`). */
export type StreetWord = { text: string; short: boolean };

/** A name folded as `foldLabel` does, its dots kept (`G.Šuška` → `g.suska`). */
const foldKeepingDots = (value: string) =>
	value
		.replace(/[đĐ]/g, "d")
		.normalize("NFKD")
		.replace(/\p{Mark}/gu, "")
		.toLowerCase();

/** The words of a street's name, folded, without `ulica` (and the kinds of street when `loose`). */
export function streetWords(name: string, loose = false): StreetWord[] {
	const words: StreetWord[] = [];
	for (const match of foldKeepingDots(name).matchAll(/([a-z0-9]+)(\.?)/g)) {
		const text = match[1] ?? "";
		if (STREET_WORD.has(text) || (loose && STREET_KINDS.has(text))) continue;
		words.push({ text, short: match[2] === "." || (text.length === 1 && !/\d/.test(text)) });
	}
	return words;
}

/**
 * A name's stem, without the endings Croatian streets take: the possessive a list writes
 * (`Kišpatićeva`, `Heinzelova`, `Marulićev`) and the genitive the register writes (`Ulica Mije
 * Kišpatića`, `Slavenskoga ulica`), so that both read `kispatic`, `heinzel`, `slavensk`.
 */
const stem = (word: string) => word.replace(/(?:eva|ova|ev|ov|oga|og|a|e)$/, "");

/**
 * How a word of a list's street stands for a word of the register's: 0 the same word, 1 another
 * form of it (written short, `G.` for `Gojka`, or another ending, `Kišpatićeva` for
 * `Kišpatića`), null not at all.
 */
function wordMatch(written: StreetWord, register: StreetWord): 0 | 1 | null {
	if (written.text === register.text) return 0;
	if (written.short) return register.text.startsWith(written.text) ? 1 : null;
	const own = stem(written.text);
	return own.length >= 4 && own === stem(register.text) ? 1 : null;
}

/**
 * How a street as a list writes it (`Av. G. Šuška`, `Kišpatićeva`, `Trg bana Jelačića`) names a
 * street of the register (`Avenija Gojka Šuška`, `Ulica Mije Kišpatića`, `Trg bana Josipa
 * Jelačića`): 0 word for word; 1 word for word, some in another form; 2 with fewer words, the
 * register's others left out (a given name) but its last one written. Null when it does not.
 */
export function streetMatch(
	written: readonly StreetWord[],
	register: readonly StreetWord[],
): 0 | 1 | 2 | null {
	const last = written.at(-1);
	const registerLast = register.at(-1);
	if (!last || !registerLast || written.length > register.length) return null;
	if (written.length === register.length) {
		let tier: 0 | 1 = 0;
		for (const [index, word] of written.entries()) {
			const other = register[index];
			const match = other ? wordMatch(word, other) : null;
			if (match === null) return null;
			if (match === 1) tier = 1;
		}
		return tier;
	}
	// Fewer words: the last ones match, and the others, in order, some of the register's.
	if (wordMatch(last, registerLast) === null) return null;
	let at = 0;
	for (const word of written.slice(0, -1)) {
		while (at < register.length - 1 && wordMatch(word, register[at] as StreetWord) === null) at++;
		if (at >= register.length - 1) return null;
		at++;
	}
	return 2;
}

/** A street and its house number, from a line that writes both (`KIŠPATIĆEVA 12`, `Jankomir 11`). */
export function splitStreetLine(line: string): { street: string; number: string | null } {
	const match = /^(.*?\D)[\s,]+(\d+\s*[a-z]?(?:\s*\/\s*\w+)?)\.?\s*$/i.exec(line.trim());
	if (!match) return { street: line.trim(), number: null };
	return { street: (match[1] ?? "").replace(/[\s,]+$/, ""), number: match[2] ?? null };
}

/** The digits of a house number (`36/F` → 36, `59a` → 59), or null (`bb`, none). */
export const houseDigits = (value: string | null | undefined): number | null => {
	const digits = /^\s*(\d+)/.exec(value ?? "")?.[1];
	return digits ? Number(digits) : null;
};

/** How far a house number may be from the register's last one of its side, and still be placed. */
const NUMBER_REACH = 10;

/**
 * The district (a GeoNames code) of a house number of a street of Zagreb (`HrStreets.zagreb`):
 * the street's own when it is wholly in one; else the number's, or, for a number the register
 * lacks, the district of its neighbours of the same side when they agree (the nearer one alone
 * within ten numbers of the street's end). Null when the street crosses districts and the number
 * is missing, or its district cannot be told.
 */
export function districtOfNumber(
	value: number | readonly number[],
	number: number | null,
	districts: readonly string[],
): string | null {
	if (typeof value === "number") return districts[value] ?? null;
	if (number === null) return null;
	type Side = { at: number; districts: Set<number> };
	const exact = new Set<number>();
	// The nearest numbers of the same side below and above, and their districts.
	const near: { below: Side | null; above: Side | null } = { below: null, above: null };
	for (let index = 0; index + 1 < value.length; index += 2) {
		const at = value[index] ?? 0;
		const district = value[index + 1] ?? 0;
		if (at === number) {
			exact.add(district);
			continue;
		}
		if (at % 2 !== number % 2) continue;
		const key = at < number ? "below" : "above";
		const side = near[key];
		const closer = !side || Math.abs(at - number) < Math.abs(side.at - number);
		if (side && side.at === at) side.districts.add(district);
		else if (closer) near[key] = { at, districts: new Set([district]) };
	}
	const only = (set: Set<number>) =>
		set.size === 1 ? (districts[[...set][0] ?? -1] ?? null) : null;
	if (exact.size > 0) return only(exact);
	const sides = [near.below, near.above].filter((side): side is Side => side !== null);
	const reached =
		sides.length === 2 ? sides : sides.filter((side) => Math.abs(side.at - number) <= NUMBER_REACH);
	if (reached.length === 0) return null;
	const found = new Set(reached.map((side) => only(side.districts)));
	return found.size === 1 ? ([...found][0] ?? null) : null;
}

type Indexed = {
	value: number | number[];
	strict: StreetWord[];
	loose: StreetWord[];
};

/** A list's street, then each part of it (`naselje Sopnica - Jelkovec, Ulica Mladena Pozajića`). */
function partsOf(street: string): string[] {
	const parts = street
		.split(",")
		.map((part) => part.trim())
		.filter(Boolean);
	return parts.length > 1 ? [street, ...parts] : [street];
}

/** The streets, indexed for the run: Zagreb's by settlement, the settlements' around it. */
export class HrStreetIndex {
	private readonly zagreb = new Map<string, Indexed[]>();
	private readonly around = new Map<string, StreetWord[][]>();

	constructor(readonly streets: HrStreets) {
		for (const [settlement, named] of Object.entries(streets.zagreb)) {
			this.zagreb.set(
				foldLabel(settlement),
				Object.entries(named).map(([name, value]) => ({
					value,
					strict: streetWords(name),
					loose: streetWords(name, true),
				})),
			);
		}
		for (const [settlement, names] of Object.entries(streets.around)) {
			this.around.set(
				settlement,
				names.map((name) => streetWords(name, true)),
			);
		}
	}

	/**
	 * The streets of a list of the register's a list's street names, at the best tier
	 * (`streetMatch`) any of them reaches, the kinds of street (`cesta`, `trg`) left out on both
	 * sides when none matches with them.
	 */
	private static matching(
		streets: readonly Indexed[],
		written: string,
	): { streets: Indexed[]; tier: 0 | 1 | 2 } | null {
		for (const loose of [false, true]) {
			const words = streetWords(written, loose);
			if (words.length === 0) continue;
			let best: { streets: Indexed[]; tier: 0 | 1 | 2 } | null = null;
			for (const street of streets) {
				const tier = streetMatch(words, loose ? street.loose : street.strict);
				if (tier === null || (best && tier > best.tier)) continue;
				if (!best || tier < best.tier) best = { streets: [street], tier };
				else best.streets.push(street);
			}
			if (best) return best;
		}
		return null;
	}

	/**
	 * The Zagreb district of a street and house number as a list writes them: among the streets
	 * of the settlement the list names (`Zagreb` for the city as a whole), else among the city's
	 * other settlements'. Null when no street of Zagreb has that name, or its streets of that name
	 * disagree, or the number's district cannot be told. `exact` when the list writes the
	 * register's name word for word.
	 */
	district(
		street: string | null,
		number: string | null,
		settlement: string | null = null,
	): { code: string; exact: boolean } | null {
		if (!street) return null;
		const own = foldLabel(settlement ?? "");
		const named = this.zagreb.get(own === "grad zagreb" || !own ? "zagreb" : own);
		const others = [...this.zagreb]
			.filter(([key]) => this.zagreb.get(key) !== named)
			.flatMap(([, streets]) => streets);
		for (const part of partsOf(street)) {
			for (const streets of [named ?? [], others]) {
				const found = HrStreetIndex.matching(streets, part);
				if (!found) continue;
				const codes = new Set(
					found.streets.map((candidate) =>
						districtOfNumber(candidate.value, houseDigits(number), this.streets.districts),
					),
				);
				const [code] = [...codes];
				return codes.size === 1 && code ? { code, exact: found.tier === 0 } : null;
			}
		}
		return null;
	}

	/**
	 * True when the register lists streets in a settlement of this name around Zagreb and none of
	 * them is the list's street, however either writes it; false when one is, or when it lists
	 * none (a village whose houses are numbered without streets).
	 */
	lacksStreet(settlement: string | null, street: string | null): boolean {
		if (!settlement || !street) return false;
		const streets = this.around.get(foldLabel(settlement));
		if (!streets || streets.length === 0) return false;
		return !partsOf(street).some((part) => {
			const words = streetWords(part, true);
			return streets.some(
				(register) =>
					streetMatch(words, register) !== null || streetMatch(register, words) !== null,
			);
		});
	}
}
