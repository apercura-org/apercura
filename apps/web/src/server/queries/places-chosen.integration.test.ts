/**
 * The place a search means among the places of one name (#288), against a real, migrated
 * database of its own (DATABASE_URL_TEST): the place chosen among homonyms (`lieu`, its id) and a
 * department's code in any market's format (`Keswick (E06000063)`, `(40000)`, `(6)`) each name
 * one place, and a name the register writes with a qualifier in brackets ("Küsnacht (ZH)",
 * "Rabat (Gozo)") is found by the name people type. Synthetic rows only; skipped when the
 * variable is unset.
 */
import { parseSearchQuery } from "@apercura/core";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";

const url = process.env.DATABASE_URL_TEST;

describe.skipIf(!url)("the place a search means (database)", () => {
	const isolated = isolatedDatabase("places_chosen");
	let sql: ReturnType<typeof postgres>;
	let search: typeof import("./search");
	let redirect: typeof import("../search-redirect");
	const ids = new Map<string, number>();

	const place = async (
		country: string,
		code: string,
		name: string,
		departmentCode: string | null,
		kind = "commune",
	) => {
		const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code, postcodes,
				population)
			VALUES (${country}, ${kind}, ${code}, ${name}, ${`${code}-${name}`.toLowerCase()},
				${departmentCode}, '{}', 1000)
			RETURNING id
		`;
		const id = row?.id as number;
		ids.set(`${country}:${code}`, id);
		return id;
	};

	beforeAll(async () => {
		const database = await isolated.create();
		sql = postgres(database, { max: 1, onnotice: () => {} });
		process.env.DATABASE_URL = database;
		search = await import("./search");
		redirect = await import("../search-redirect");
		// The UK, Ireland and Cyprus: homonyms in two departments, each with its own code.
		await place("GB", "osgb1", "Keswick", "E06000063");
		await place("GB", "osgb2", "Keswick", "E07000148");
		await place("IE", "29321", "Newtown", "40000");
		await place("IE", "22496", "Newtown", "150000");
		await place("CY", "1307", "Αγία Μαρίνα", "1");
		await place("CY", "6203", "Αγία Μαρίνα", "6");
		// Lithuania: two villages of one name in one municipality, which only `lieu` tells apart.
		await place("LT", "12016", "Birštonas", "12");
		await place("LT", "12019", "Birštonas", "12");
		// Switzerland and Malta name homonyms with a qualifier; Poland a rural commune beside its town.
		await place("CH", "151", "Küsnacht (ZH)", "112");
		await place("CH", "4001", "Buchs (AG)", "101");
		await place("CH", "3271", "Buchs (SG)", "172");
		await place("MT", "MT-27", "Rabat (Malta)", "MT-W");
		await place("MT", "MT-62", "Rabat (Gozo)", "MT-G");
		await place("PL", "0201011", "Bolesławiec", "0201");
		await place("PL", "0201022", "Bolesławiec (gmina wiejska)", "0201");
	});

	afterAll(async () => {
		await sql?.end();
		const { getDb } = await import("~/server/db");
		await getDb().$client.end();
		await isolated.drop();
	});

	const named = async (country: string, ou: string, lieu?: string) => {
		const query = parseSearchQuery({ ou, lieu }, country);
		const { places } = await redirect.placesOfQuery(country as "GB", query);
		return places.map((found) => [found.name, found.departmentCode]);
	};

	it("asks which place a name means, then lists the one chosen, in every market (#288)", async () => {
		for (const [country, ou] of [
			["GB", "Keswick"],
			["IE", "Newtown"],
			["CY", "Αγία Μαρίνα"],
			["LT", "Birštonas"],
		] as const) {
			expect(await named(country, ou), ou).toHaveLength(2);
		}
		expect(await named("GB", "Keswick", String(ids.get("GB:osgb2")))).toEqual([
			["Keswick", "E07000148"],
		]);
		expect(await named("LT", "Birštonas", String(ids.get("LT:12019")))).toEqual([
			["Birštonas", "12"],
		]);
		// A place of another name, or of another market: every place of the name typed.
		expect(await named("GB", "Keswick", String(ids.get("IE:29321")))).toHaveLength(2);
	});

	it("reads every market's department code after the name (#288)", async () => {
		expect(await named("GB", "Keswick (E06000063)")).toEqual([["Keswick", "E06000063"]]);
		expect(await named("IE", "Newtown (40000)")).toEqual([["Newtown", "40000"]]);
		expect(await named("CY", "Αγία Μαρίνα (6)")).toEqual([["Αγία Μαρίνα", "6"]]);
	});

	it("finds a name written with a qualifier in brackets by the name typed (#288)", async () => {
		expect(await named("CH", "Küsnacht")).toEqual([["Küsnacht (ZH)", "112"]]);
		expect(await named("CH", "Kusnacht")).toEqual([["Küsnacht (ZH)", "112"]]);
		// As the suggestions write it, too.
		expect(await named("CH", "Küsnacht (ZH)")).toEqual([["Küsnacht (ZH)", "112"]]);
		expect((await named("CH", "Buchs")).map(([name]) => name).sort()).toEqual([
			"Buchs (AG)",
			"Buchs (SG)",
		]);
		expect((await named("MT", "Rabat")).map(([name]) => name).sort()).toEqual([
			"Rabat (Gozo)",
			"Rabat (Malta)",
		]);
		expect(await named("MT", "Rabat (Gozo)", String(ids.get("MT:MT-62")))).toEqual([
			["Rabat (Gozo)", "MT-G"],
		]);
		// A place bearing the name itself comes before one that only starts with it.
		expect(await named("PL", "Bolesławiec")).toEqual([["Bolesławiec", "0201"]]);
		// From another market's page, the market whose place it is.
		const across = await search.matchPlacesAcross(["FR", "CH", "AT"], "Küsnacht");
		expect([...across.keys()]).toEqual(["CH"]);
	});
});
