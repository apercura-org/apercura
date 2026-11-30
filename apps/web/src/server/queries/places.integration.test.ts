/**
 * Places by postcode in every market's format, and the search never moving to another market
 * because a local postcode happens to exist there (#219), against a real, migrated database of
 * its own (DATABASE_URL_TEST): the search page's matching (`matchPlaces`) and the suggestions'
 * (`suggestPlaces`) agree, the postcodes of places that carry none are their places of care's,
 * and the lookup of a name across the other markets is one indexed query, bound in time, never
 * run for a text no place name normalises to. Synthetic rows only; skipped when the variable is
 * unset.
 */
import { parseSearchQuery } from "@apercura/core";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { marketOf } from "~/i18n/locales";
import { isolatedDatabase } from "~/test/isolated-database";

const url = process.env.DATABASE_URL_TEST;

describe.skipIf(!url)("places by postcode and across markets (database)", () => {
	const isolated = isolatedDatabase("search_places");
	let sql: ReturnType<typeof postgres>;
	let search: typeof import("./search");
	let redirect: typeof import("../search-redirect");

	const place = async (country: string, code: string, name: string, postcodes: string[] = []) => {
		const slug = `${name.toLowerCase().replace(/[^a-z]+/g, "-")}-${code}`;
		const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code, postcodes)
			VALUES (${country}, 'commune', ${code}, ${name}, ${slug}, NULL, ${postcodes})
			RETURNING id
		`;
		return row?.id as number;
	};

	let siteKey = 0;
	/** `count` places of care at `postcode` in a place. */
	const sites = async (placeId: number, postcode: string, count = 1) => {
		for (let index = 0; index < count; index++) {
			siteKey += 1;
			await sql`
				INSERT INTO directory.sites (source, source_key, kind, name, place_id, postcode)
				VALUES ('test', ${`s${siteKey}`}, 'office', ${`Site ${siteKey}`}, ${placeId}, ${postcode})
			`;
		}
	};

	beforeAll(async () => {
		const database = await isolated.create();
		sql = postgres(database, { max: 1, onnotice: () => {} });
		// The queries read the app's pool (`getSql`), created on first use from DATABASE_URL.
		process.env.DATABASE_URL = database;
		search = await import("./search");
		redirect = await import("../search-redirect");

		// France: the only market whose places all carry their postcodes, 33100 and 75008 among them.
		await place("FR", "33063", "Bordeaux", ["33000", "33100"]);
		await place("FR", "75056", "Paris", ["75008"]);
		await place("FR", "69123", "Lyon", ["01100"]);
		// Their own postcode lists: Slovenia, Croatia, Cyprus, Switzerland.
		await place("SI", "202", "Ormož", ["2270"]);
		await place("HR", "3193935", "Križevci", ["48260"]);
		await place("CY", "5281", "Paralimni", ["5281"]);
		await place("CH", "261", "Zürich", ["8001"]);
		// Markets whose places carry none: their places of care's postcodes.
		const tampere = await place("FI", "837", "Tampere");
		await sites(tampere, "33100", 11);
		// One address misplaced in Nokia: not a reason to ask which place.
		await sites(await place("FI", "536", "Nokia"), "33100");
		await sites(await place("SE", "0380", "Uppsala"), "750 08", 2);
		await sites(await place("SE", "1480", "Göteborg"), "411 22");
		await sites(await place("LT", "13", "Vilnius"), "LT-01100");
		await sites(await place("PL", "1218033", "Łącko"), "33-390");
		await sites(await place("CZ", "550787", "Vimperk"), "385 01");
		await sites(await place("LV", "0010000", "Rīga"), "LV-1050");
		await sites(await place("AT", "90001", "Wien"), "1090");
		await sites(await place("NO", "0301", "Oslo"), "0150");
		await sites(await place("DE", "09162000", "München"), "80331");
		await sites(await place("IT", "058091", "Roma"), "00184");
		await sites(await place("ES", "28079", "Madrid"), "28001");
		await sites(await place("EE", "0784", "Tallinn"), "10117");
		const penzance = await place("GB", "E04011553", "Penzance");
		await sites(penzance, "TR18 4EL");
		await sites(penzance, "TR18 2AA");
		await sites(await place("IE", "D02", "Dublin"), "D02 X285");
		await sites(await place("MT", "MSD", "Msida"), "MSD 1000");

		// Enough places in every market for the planner to choose its indexes.
		await sql`
			INSERT INTO directory.places (country, kind, code, name, slug, postcodes)
			SELECT c.code, 'commune', 'synthetic-' || g,
				-- Letters only: a figure in a name would match a postcode typed.
				'Synthetic ' || translate(md5(g::text), '0123456789', 'ghijklmnop'),
				'synthetic-place-' || g, '{}'
			FROM unnest(ARRAY['FR','AT','GB','CZ','ES','IT','DE','CH','EE','PL','NO','IE','FI','LT',
				'SI','CY','LV','SE','MT','HR']) AS c(code)
			CROSS JOIN generate_series(1, 1500) AS g
		`;
		await sql`ANALYZE directory.places`;
		await sql`ANALYZE directory.sites`;
	});

	afterAll(async () => {
		await sql?.end();
		const { getDb } = await import("~/server/db");
		await getDb().$client.end();
		await isolated.drop();
	});

	/** The places the search page finds for "Où ?" in a market, by name. */
	const matched = async (country: string, typed: string) => {
		const query = parseSearchQuery({ ou: typed }, country);
		const places = await search.matchPlaces({
			country,
			where: query.where,
			...(query.postcode ? { postcode: query.postcode } : {}),
		});
		return places.map((row) => row.name);
	};
	const suggested = async (country: string, typed: string) =>
		(await search.suggestPlaces(typed, 8, country)).map((row) => row.name);

	const POSTCODES: [string, string, string[]][] = [
		["FR", "33100", ["Bordeaux"]],
		["FI", "33100", ["Tampere"]],
		["SE", "75008", ["Uppsala"]],
		["SE", "411 22", ["Göteborg"]],
		["SE", "41122", ["Göteborg"]],
		["LT", "01100", ["Vilnius"]],
		["LT", "LT-01100", ["Vilnius"]],
		["SI", "2270", ["Ormož"]],
		["CY", "5281", ["Paralimni"]],
		["CH", "8001", ["Zürich"]],
		["PL", "33-390", ["Łącko"]],
		["PL", "33390", ["Łącko"]],
		["CZ", "385 01", ["Vimperk"]],
		["LV", "LV-1050", ["Rīga"]],
		["AT", "1090", ["Wien"]],
		["NO", "0150", ["Oslo"]],
		["DE", "80331", ["München"]],
		["IT", "00184", ["Roma"]],
		["ES", "28001", ["Madrid"]],
		["EE", "10117", ["Tallinn"]],
		["GB", "TR18 4EL", ["Penzance"]],
		// A postcode no place of care has: its outward code's places.
		["GB", "TR18 9ZZ", ["Penzance"]],
		["GB", "TR18", ["Penzance"]],
		["IE", "D02 X285", ["Dublin"]],
		["IE", "D02", ["Dublin"]],
		["MT", "MSD 1000", ["Msida"]],
		["HR", "48260", ["Križevci"]],
	];
	for (const [country, typed, names] of POSTCODES) {
		it(`finds “${typed}” in ${country}, in the search and its suggestions alike`, async () => {
			expect(await matched(country, typed)).toEqual(names);
			expect(await suggested(country, typed)).toEqual(names);
		});
	}

	it("never reads another market's postcode", async () => {
		// 33100 is Bordeaux's in France: no Finnish place outside Tampere, no French one in Finland.
		expect(await matched("SE", "33100")).toEqual([]);
		expect(await matched("FR", "2270")).toEqual([]);
		expect(await matched("FR", "LV-1050")).toEqual([]);
	});

	it("suggests the places of a postcode being typed, by their places of care", async () => {
		expect(await suggested("FI", "331")).toEqual(["Tampere", "Nokia"]);
		expect(await suggested("SE", "4112")).toEqual(["Göteborg"]);
		expect(await suggested("PL", "333")).toEqual(["Łącko"]);
		expect(await suggested("FR", "331")).toEqual(["Bordeaux"]);
	});

	it("keeps every search in its market when the postcode is local (the misroutes of #219)", async () => {
		for (const [locale, who, where] of [
			["fi-FI", "hammaslääkäri", "33100"],
			["sv-SE", "apotek", "75008"],
			["lt-LT", "odontologas", "01100"],
		] as const) {
			const target = await redirect.searchRedirect(
				parseSearchQuery({ quoi: who, ou: where }, marketOf(locale)),
				1,
				locale,
			);
			expect(target === null || marketOf(target.locale) === marketOf(locale), locale).toBe(true);
		}
	});

	it("still moves a place name the market does not know to the market that does", async () => {
		// Vimperk, no main city of Europe: found by the one lookup across the other markets.
		const target = await redirect.searchRedirect(parseSearchQuery({ ou: "Vimperk" }), 1, "fr");
		expect(target && marketOf(target.locale)).toBe("CZ");
		// Known at home: it stays, even when another market has a place of that name.
		expect(
			await redirect.searchRedirect(parseSearchQuery({ ou: "Vilnius" }, "LT"), 1, "lt-LT"),
		).toBeNull();
	});

	it("finds nothing, at once, for a Cyrillic name no place goes by", async () => {
		const started = performance.now();
		expect(await search.matchPlaces({ country: "EE", where: "Нарва" })).toEqual([]);
		expect(await search.suggestPlaces("Нарва", 8, "EE")).toEqual([]);
		expect((await search.matchPlacesAcross(["LV", "LT", "FR"], "Рига")).size).toBe(0);
		const target = await redirect.searchRedirect(
			parseSearchQuery({ quoi: "стоматолог", ou: "Нарва" }, "EE"),
			1,
			"et-EE",
		);
		expect(target).toBeNull();
		expect(performance.now() - started).toBeLessThan(500);
	});

	it("looks a name up across the other markets in one indexed query", async () => {
		const others = ["AT", "GB", "CZ", "ES", "IT", "DE", "CH", "EE", "PL", "NO", "IE", "FI", "LT"];
		const started = performance.now();
		const found = await search.matchPlacesAcross(others, "Tampere");
		expect(performance.now() - started).toBeLessThan(search.PLACES_ACROSS_TIMEOUT_MS);
		expect([...found.keys()]).toEqual(["FI"]);
		expect(found.get("FI")?.map((row) => row.name)).toEqual(["Tampere"]);

		// The plan: the B-tree on the normalised name, never a read of every place.
		const [plan] = await sql<{ "QUERY PLAN": unknown }[]>`
			EXPLAIN (FORMAT JSON)
			SELECT p.id FROM directory.places p
			WHERE p.country = ANY (${others}::text[])
				AND p.kind IN ('commune', 'arrondissement', 'department') AND p.removed_at IS NULL
				AND directory.text_norm(p.name) = ANY (ARRAY(SELECT directory.text_norm('Tampere')))
		`;
		const text = JSON.stringify(plan?.["QUERY PLAN"]);
		expect(text).toContain("places_name_norm_idx");
		expect(text).not.toContain('"Seq Scan"');
	});
});
