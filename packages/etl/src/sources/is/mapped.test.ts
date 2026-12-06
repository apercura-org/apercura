import { describe, expect, it } from "vitest";
import { parseIsMapped } from "./mapped";

const node = {
	type: "node",
	id: 123,
	version: 1,
	lat: 64.1,
	lon: -21.9,
	tags: {
		name: "Heilsugæslan Dæmi",
		healthcare: "clinic",
		amenity: "clinic",
		"addr:street": "Dæmigata",
		"addr:housenumber": "1",
		"addr:postcode": "101",
		"addr:city": "Dæmibær",
	},
};
const parse = (elements: unknown[]) => parseIsMapped(JSON.stringify({ elements }), ["123v1"]);

describe("reviewed Icelandic map centres", () => {
	it("accepts the exact reviewed object and retains its point", () => {
		expect(parse([node]).rows[0]).toMatchObject({
			idScheme: "IS-OSM",
			nationalId: "n123",
			street: "Dæmigata 1",
			mappedPoint: { latitude: 64.1, longitude: -21.9 },
		});
	});
	it("rejects missing or changed objects rather than silently dropping centres", () => {
		expect(() => parse([])).toThrow();
		expect(() => parse([{ ...node, version: 2 }])).toThrow();
		expect(() => parse([{ ...node, lat: 2 }])).toThrow();
		expect(() => parse([{ ...node, tags: { ...node.tags, "addr:housenumber": "" } }])).toThrow();
		expect(() => parse([{ ...node, tags: { ...node.tags, disused: "yes" } }])).toThrow();
	});
});
