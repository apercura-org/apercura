/**
 * The directory index's total (#282): the market's distinct practitioners, from its country-wide
 * listing pages, not the sum of its departments, which counts a practitioner with places in
 * several departments once in each (Estonia: 2,370 for 1,986 pages). A fake database answers
 * the two queries.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }));

const department = (id: number, name: string, practitionerCount: number) => ({
	id,
	kind: "department",
	code: String(id),
	name,
	slug: name.toLowerCase(),
	departmentCode: String(id),
	practitionerCount,
	regionCode: "37",
	regionName: "Harju maakond",
	regionSlug: "harju-maakond",
});

vi.mock("~/server/db", () => {
	const sql = async (strings: TemplateStringsArray) =>
		strings.join("?").includes("place_id IS NULL")
			? [{ total: 3 }]
			: // A provider with places in both municipalities is counted in each.
				[department(1, "Tallinn", 3), department(2, "Maardu linn", 1)];
	return { getSql: () => sql, hasDatabaseUrl: () => true };
});

describe("the directory index", () => {
	it("counts each practitioner once, whatever the departments of their places", async () => {
		const { getDirectoryIndex } = await import("./hubs");
		const index = await getDirectoryIndex("EE");
		expect(index.total).toBe(3);
		expect(index.regions[0]?.departments.map((item) => item.practitionerCount)).toEqual([3, 1]);
	});
});
