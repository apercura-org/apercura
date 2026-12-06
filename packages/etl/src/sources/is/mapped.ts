import { countryAdapter } from "@apercura/core/country";
import { IS_HEALTH_CENTRE } from "@apercura/core/taxonomy";
import { clean, emptyResult, type ParseResult } from "./types";

/** Reviewed map objects, pinned to the version independently compared with the provider list.
 * IDs/versions only: the names and contact fields are read from OSM at import time. */
export const REVIEWED_IS_NODES = [
	"325957323v9",
	"326416069v3",
	"828001317v7",
	"1268980149v6",
	"2066330234v4",
	"2125794210v4",
	"2303511227v4",
	"2333577252v5",
	"4637209517v5",
	"5045514566v3",
	"5314675792v3",
	"6688311738v5",
	"11401932364v5",
	"13017119216v2",
	"13591181917v2",
] as const;
export const IS_MAPPED_URL = `https://api.openstreetmap.org/api/0.6/nodes.json?nodes=${REVIEWED_IS_NODES.join(",")}`;

export function parseIsMapped(
	text: string,
	reviewed: readonly string[] = REVIEWED_IS_NODES,
): ParseResult {
	const value = JSON.parse(text) as { elements?: unknown[] };
	if (!Array.isArray(value.elements) || value.elements.length !== reviewed.length) {
		throw new Error("Incomplete reviewed map selection");
	}
	const result = emptyResult("mapped");
	const expected = new Set(reviewed);
	const addresses = new Set<string>();
	for (const raw of value.elements) {
		const node = raw as {
			type?: string;
			id?: number;
			version?: number;
			lat?: number;
			lon?: number;
			tags?: Record<string, string>;
			visible?: boolean;
		};
		const version = `${node.id}v${node.version}`;
		if (node.type !== "node" || !expected.delete(version) || node.visible === false)
			throw new Error("Unreviewed map object");
		const t = node.tags ?? {};
		const name = clean(t.name);
		const street = [clean(t["addr:street"]), clean(t["addr:housenumber"])]
			.filter(Boolean)
			.join(" ");
		const postcode = clean(t["addr:postcode"]);
		const town = clean(t["addr:city"]);
		const lat = node.lat ?? NaN;
		const lon = node.lon ?? NaN;
		if (
			t.healthcare !== "clinic" ||
			t.amenity !== "clinic" ||
			t.disused ||
			t.abandoned ||
			!/^Heilsugæslan\s/u.test(name) ||
			!t["addr:street"] ||
			!t["addr:housenumber"] ||
			!/^\d{3}$/.test(postcode) ||
			!town ||
			!(lat >= 63 && lat <= 67 && lon >= -25 && lon <= -13)
		) {
			throw new Error("Reviewed centre has invalid clinical or address fields");
		}
		const address = `${street}|${postcode}`.toLocaleLowerCase("is");
		if (addresses.has(address)) throw new Error("Duplicate reviewed centre address");
		addresses.add(address);
		result.lines++;
		result.rows.push({
			lineNo: result.lines,
			source: "mapped",
			idScheme: "IS-OSM",
			nationalId: `n${node.id}`,
			professionCode: IS_HEALTH_CENTRE,
			name,
			street,
			postcode,
			town,
			phone: countryAdapter("IS").phone.toE164(clean(t.phone ?? t["contact:phone"])),
			mappedPoint: { latitude: lat, longitude: lon },
		});
	}
	result.counters.kinds[IS_HEALTH_CENTRE] = result.rows.length;
	return result;
}
