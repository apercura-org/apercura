import { countryAdapter } from "@apercura/core/country";
import { MT_HEALTH_CENTRE } from "@apercura/core/taxonomy";
import { inMalta } from "./pharmacies";
import { emptyResult, type ParseResult } from "./types";

// These identities and primary-care classification were checked against the provider list.
export const REVIEWED_MT_NODES = [
	"156496732v14",
	"1154318268v5",
	"1154652196v8",
	"13103546382v3",
] as const;
export const MT_MAPPED_URL = `https://api.openstreetmap.org/api/0.6/nodes.json?nodes=${REVIEWED_MT_NODES.join(",")}`;

export function parseMtMapped(
	text: string,
	reviewed: readonly string[] = REVIEWED_MT_NODES,
): ParseResult {
	const input = JSON.parse(text) as { elements?: unknown[] };
	if (!Array.isArray(input.elements) || input.elements.length !== reviewed.length)
		throw new Error("Incomplete reviewed map selection");
	const expected = new Set(reviewed);
	const addresses = new Set<string>();
	const result = emptyResult("mapped");
	for (const raw of input.elements) {
		const n = raw as {
			type?: string;
			id?: number;
			version?: number;
			lat?: number;
			lon?: number;
			visible?: boolean;
			tags?: Record<string, string>;
		};
		const t = n.tags ?? {};
		const name = t.name?.trim();
		const street = [t["addr:street"]?.trim(), t["addr:housenumber"]?.trim()]
			.filter(Boolean)
			.join(" ");
		const locality = t["addr:city"]?.trim();
		const postcode = t["addr:postcode"]?.trim() || null;
		const latitude = n.lat ?? NaN,
			longitude = n.lon ?? NaN;
		if (
			n.type !== "node" ||
			n.visible === false ||
			!expected.delete(`${n.id}v${n.version}`) ||
			!name ||
			!street ||
			!locality ||
			!inMalta(latitude, longitude) ||
			t.disused ||
			t.abandoned ||
			!["clinic", "hospital"].includes(t.healthcare ?? "") ||
			(postcode && !/^[A-Z]{3} ?\d{4}$/.test(postcode))
		)
			throw new Error("Invalid reviewed primary-care map object");
		const key = `${street}|${locality}`.toLowerCase();
		if (addresses.has(key)) throw new Error("Duplicate reviewed centre address");
		addresses.add(key);
		result.lines++;
		result.rows.push({
			source: "mapped",
			lineNo: result.lines,
			nationalId: `n${n.id}`,
			professionCode: MT_HEALTH_CENTRE,
			name,
			street,
			locality,
			postcode,
			latitude,
			longitude,
			phone: countryAdapter("MT").phone.toE164(t.phone ?? t["contact:phone"] ?? ""),
		});
	}
	return result;
}
