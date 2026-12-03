/**
 * What a search for a kind of care in a place that lists none of it offers instead (#347), against
 * a real, migrated database of its own (DATABASE_URL_TEST): the department's listing and its count,
 * and the department's places that list the kind, nearest first. Synthetic rows only; skipped
 * when the variable is unset.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";
import type { PlaceSuggestion } from "./search";

const url = process.env.DATABASE_URL_TEST;

describe.skipIf(!url)("the places around a place with none of a kind (database)", () => {
	const isolated = isolatedDatabase("none_here");
	let sql: ReturnType<typeof postgres>;
	let search: typeof import("./search");
	const ids = new Map<string, number>();

	const place = async (
		code: string,
		name: string,
		kind: "department" | "commune",
		point: [number, number] | null,
	) => {
		const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code, centroid)
			VALUES ('SI', ${kind}, ${code}, ${name}, ${name.toLowerCase()},
				${kind === "department" ? code : "11"},
				${point ? sql`ST_SetSRID(ST_MakePoint(${point[0]}, ${point[1]}), 4326)::geography` : null})
			RETURNING id
		`;
		ids.set(name, row?.id as number);
		return row?.id as number;
	};

	const listing = async (name: string, count: number) => {
		const id = ids.get(name) as number;
		await sql`
			INSERT INTO directory.landing_pages (key, country, listing_slug, place_id,
				practitioner_count, payload, indexable, content_hash)
			VALUES (${`druzinski-zdravnik:${id}`}, 'SI', 'druzinski-zdravnik', ${id}, ${count},
				'{}'::jsonb, true, 'x')
		`;
	};

	const suggestion = (
		name: string,
		kind: PlaceSuggestion["kind"] = "commune",
	): PlaceSuggestion => ({
		id: ids.get(name) as number,
		kind,
		code: name,
		name,
		slug: name.toLowerCase(),
		departmentCode: "11",
		departmentName: "Goriška",
		departmentSlug: "goriska",
		regionCode: null,
		population: null,
		alias: null,
	});

	beforeAll(async () => {
		const database = await isolated.create();
		sql = postgres(database, { max: 1, onnotice: () => {} });
		process.env.DATABASE_URL = database;
		search = await import("./search");
		// A region of the Soča valley, its towns along it (longitude, latitude).
		await place("11", "Goriška", "department", null);
		await place("BOV", "Bovec", "commune", [13.552, 46.338]);
		await place("KOB", "Kobarid", "commune", [13.581, 46.247]);
		await place("TOL", "Tolmin", "commune", [13.733, 46.183]);
		await place("NGO", "Nova Gorica", "commune", [13.648, 45.956]);
		await place("NOP", "Nowhere", "commune", null);
		await listing("Goriška", 60);
		await listing("Nova Gorica", 30);
		await listing("Tolmin", 8);
		await listing("Kobarid", 2);
		await listing("Nowhere", 40);
	});

	afterAll(async () => {
		await sql?.end();
		const { getDb } = await import("~/server/db");
		await getDb().$client.end();
		await isolated.drop();
	});

	it("offers the department's listing and its places that list the kind, nearest first", async () => {
		const around = await search.listingAround("druzinski-zdravnik", suggestion("Bovec"), "SI");
		expect(around?.department).toEqual({
			name: "Goriška",
			slug: "goriška",
			code: "11",
			practitionerCount: 60,
		});
		// By distance from Bovec, a place without a centre last.
		expect(around?.nearest.map((item) => [item.name, item.practitionerCount])).toEqual([
			["Kobarid", 2],
			["Tolmin", 8],
			["Nova Gorica", 30],
			["Nowhere", 40],
		]);
		expect(around?.nearest[0]?.departmentSlug).toBe("goriška");
	});

	it("offers nothing for a kind the department lists nowhere, nor for a department", async () => {
		expect(await search.listingAround("zobozdravnik", suggestion("Bovec"), "SI")).toBeNull();
		expect(
			await search.listingAround("druzinski-zdravnik", suggestion("Goriška", "department"), "SI"),
		).toBeNull();
	});
});
