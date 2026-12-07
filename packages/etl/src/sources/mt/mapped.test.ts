import { describe, expect, it } from "vitest";
import { parseMtMapped } from "./mapped";

const node = {
	type: "node",
	id: 123,
	version: 1,
	lat: 35.9,
	lon: 14.5,
	tags: {
		name: "Example Health Centre",
		healthcare: "hospital",
		"addr:street": "Example Street",
		"addr:city": "Example City",
	},
};
const parse = (elements: unknown[]) => parseMtMapped(JSON.stringify({ elements }), ["123v1"]);
describe("reviewed Maltese mapped centres", () => {
	it("uses the reviewed primary-care classification instead of the hospital tag", () => {
		expect(parse([node]).rows[0]).toMatchObject({
			nationalId: "n123",
			professionCode: "MT_HEALTH_CENTRE",
			postcode: null,
		});
	});
	it("rejects incomplete or unreviewed objects", () => {
		expect(() => parse([])).toThrow();
		expect(() => parse([{ ...node, version: 2 }])).toThrow();
		expect(() => parse([{ ...node, lat: 2 }])).toThrow();
		expect(() => parse([{ ...node, tags: { ...node.tags, "addr:street": "" } }])).toThrow();
	});
});
