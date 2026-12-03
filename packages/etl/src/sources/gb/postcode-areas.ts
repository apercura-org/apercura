/**
 * The points of Great Britain's postcode sectors and outward codes, from Ordnance Survey
 * Code-Point Open (Open Government Licence; `./postcodes.ts` reads the same archive for the
 * practices' own postcodes): the mean of the points of every current postcode unit of the sector
 * (`SW1A 1` for `SW1A 1AA`) and of the outward code (`SW1A`), in British National Grid
 * (EPSG:27700), which the database converts. A sector holds a few hundred addresses: a search for
 * `SW1A 1AA` starts from a few hundred metres of it in a town, never from its whole city. The
 * units themselves (1.7 million) are not kept.
 */
import { normalizeGbPostcode } from "@apercura/core";
import { zipEntries } from "../../lib/zip";
import type { PostcodePoint } from "../geonames/postcodes";
import { csvRecords, decodeText } from "./types";

/** Code-Point Open's "no coordinates" quality: the postcode is not located. */
const NO_COORDINATES = 90;

/** The sectors and outward codes of a Code-Point Open archive (or of one CSV of it, for fixtures). */
export function readCodePointAreas(archive: Buffer): PostcodePoint[] {
	const sums = new Map<string, { x: number; y: number; n: number }>();
	const add = (code: string, x: number, y: number) => {
		const sum = sums.get(code) ?? { x: 0, y: 0, n: 0 };
		sum.x += x;
		sum.y += y;
		sum.n += 1;
		sums.set(code, sum);
	};
	const isZip = archive.length > 4 && archive.readUInt32LE(0) === 0x04034b50;
	const texts = isZip
		? (function* () {
				for (const entry of zipEntries(archive, (name) => /^Data\/CSV\/[a-z]+\.csv$/i.test(name))) {
					yield decodeText(entry.data);
				}
			})()
		: [decodeText(archive)];
	let files = 0;
	for (const text of texts) {
		files++;
		for (const { fields } of csvRecords(text)) {
			const postcode = normalizeGbPostcode(fields[0]);
			if (!postcode) continue;
			const x = Number(fields[2]);
			const y = Number(fields[3]);
			if (Number(fields[1]) >= NO_COORDINATES || !Number.isFinite(x) || !Number.isFinite(y)) {
				continue;
			}
			if (x <= 0 || y <= 0) continue;
			const [outward] = postcode.split(" ");
			if (!outward) continue;
			add(postcode.slice(0, -2), x, y);
			add(outward, x, y);
		}
	}
	if (files === 0) throw new Error("Code-Point Open: no postcode file in the archive");
	return [...sums.entries()]
		.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
		.map(([code, sum]) => ({
			code,
			name: null,
			x: sum.x / sum.n,
			y: sum.y / sum.n,
			srid: 27700,
			source: "gb-codepoint",
		}));
}
