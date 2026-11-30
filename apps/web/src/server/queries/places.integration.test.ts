/**
 * Places by postcode in every market's format, and the search never moving to another market
 * because a local postcode happens to exist there (#219), against a real, migrated database of
 * its own (DATABASE_URL_TEST): the search page's matching (`matchPlaces`) and the suggestions'
 * (`suggestPlaces`) agree, the postcodes of places that carry none are their places of care's,
 * and the lookup of a name across the other markets is one indexed query, bound in time, never
 * run for a text no place name normalises to. An unknown place answers at once at production
 * volumes (#255): every place lookup it runs stays on its indexes, in the plan PostgreSQL keeps
 * for the statement after its first runs too. Synthetic rows only; skipped when the variable is
 * unset.
 */
import { parseSearchQuery } from "@apercura/core";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { marketOf } from "~/i18n/locales";
import { isolatedDatabase } from "~/test/isolated-database";

const url = process.env.DATABASE_URL_TEST;

/** The statements the app's pool sent, with their parameters, for their plans. */
const sent = vi.hoisted(() => [] as { query: string; parameters: unknown[]; types: number[] }[]);

// The app's pool, as `getSql()` makes it, recording each statement it sends. One connection:
// a statement's plan becomes generic after five runs on a connection, and the tests see that plan.
vi.mock("~/server/db", async () => {
	const { default: postgres } = await import("postgres");
	const { APP_SESSION_SETTINGS } =
		await vi.importActual<typeof import("~/server/db")>("~/server/db");
	let pool: ReturnType<typeof postgres> | undefined;
	const getSql = () => {
		pool ??= postgres(process.env.DATABASE_URL as string, {
			max: 1,
			onnotice: () => {},
			// The app's sessions, as `getDb()` opens them.
			connection: APP_SESSION_SETTINGS,
			debug: (_connection, query, parameters, types) => {
				sent.push({ query, parameters: parameters as unknown[], types: types as number[] });
			},
		});
		return pool;
	};
	return { getSql, getDb: () => ({ $client: getSql() }) };
});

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
		// A server that compiles every plan, as production's does any plan estimated above
		// `jit_above_cost` (#255): the app's sessions must never compile theirs. The sessions open
		// after this, the app's among them, start with it.
		await sql.unsafe(`ALTER DATABASE "${isolated.name}" SET jit_above_cost = 0`);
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

		// Production's volumes (#255): 100,000 places over the markets, regions among them,
		// 300,000 other names (GeoNames' localities) and 300,000 places of care.
		await sql`
			INSERT INTO directory.places (country, kind, code, name, slug, postcodes)
			SELECT c.code, CASE WHEN g <= 12 THEN 'region' ELSE 'commune' END, 'synthetic-' || g,
				-- Letters only: a figure in a name would match a postcode typed.
				'Synthetic ' || translate(md5(c.code || g), '0123456789', 'ghijklmnop'),
				'synthetic-place-' || g, '{}'
			FROM unnest(ARRAY['FR','AT','GB','CZ','ES','IT','DE','CH','EE','PL','NO','IE','FI','LT',
				'SI','CY','LV','SE','MT','HR']) AS c(code)
			CROSS JOIN generate_series(1, 5000) AS g
		`;
		await sql`
			INSERT INTO directory.place_names (place_id, country, name, source)
			SELECT p.id, p.country,
				(ARRAY['Nieder', 'Ober', 'Saint', 'Agios', 'Gornji', 'Kato'])[1 + n % 6] || ' '
					|| translate(md5(p.id || '-' || n), '0123456789', 'ghijklmnop'),
				'synthetic'
			FROM directory.places p
			CROSS JOIN generate_series(1, 3) AS n
			WHERE p.code LIKE 'synthetic-%'
		`;
		await sql`
			INSERT INTO directory.sites (source, source_key, kind, name, place_id, postcode)
			-- A postcode of no market's format: never one a test types.
			SELECT 'synthetic', p.id || '-' || n, 'office', 'Synthetic site', p.id, 'Q' || p.id
			FROM directory.places p
			CROSS JOIN generate_series(1, 3) AS n
			WHERE p.code LIKE 'synthetic-%' AND p.kind = 'commune'
		`;
		await sql`ANALYZE directory.places`;
		await sql`ANALYZE directory.place_names`;
		await sql`ANALYZE directory.sites`;
		// Migrating and writing production's volumes take longer than a hook's default 10 s.
	}, 120_000);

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

		// The plan of the statement itself: the B-tree on the normalised name, never a read of
		// every place.
		const plan = await planOf((query) => query.includes("AS exact"));
		expect(plan.text).toContain("places_name_norm_idx");
		expect(plan.text).toContain("place_names_key_idx");
		expect(plan.text).not.toContain('"Seq Scan"');
		expect(plan.cost).toBeLessThan(JIT_ABOVE_COST);
	});

	/** The default `jit_above_cost`: a plan estimated above it is compiled first (#255). */
	const JIT_ABOVE_COST = 100_000;

	/**
	 * The plan of the last statement the app sent that `matches`, with its parameters: the
	 * generic one PostgreSQL keeps for it after five runs on a connection, when it is no costlier
	 * than the plans for each run's parameters (`custom`, those of the first runs).
	 */
	const planOf = async (
		matches: (query: string) => boolean,
		mode: "generic" | "custom" = "generic",
	) => {
		const statement = sent.findLast(({ query }) => matches(query));
		if (!statement) throw new Error("No such statement was sent");
		const reserved = await sql.reserve();
		try {
			// The parameters' types as the app's statement declared them.
			const types = await reserved<{ name: string }[]>`
				SELECT t.oid::regtype::text AS name
				FROM unnest(${statement.types}::oid[]) WITH ORDINALITY AS t(oid, n) ORDER BY t.n
			`;
			// In the simple protocol: its markers are the prepared statement's, not this message's.
			await reserved
				.unsafe(`PREPARE probe (${types.map(({ name }) => name).join(", ")}) AS ${statement.query}`)
				.simple();
			try {
				await reserved.unsafe(`SET plan_cache_mode = force_${mode}_plan`);
				// EXPLAIN EXECUTE takes no parameters of its own: the values, as the app sent them, as
				// literals.
				const values = statement.parameters
					.map((value, index) =>
						value === null
							? `NULL::${types[index]?.name}`
							: `'${String(value).replaceAll("'", "''")}'::${types[index]?.name}`,
					)
					.join(", ");
				const [row] = await reserved
					.unsafe<{ "QUERY PLAN": { Plan: { "Total Cost": number } }[] }[]>(
						`EXPLAIN (FORMAT JSON) EXECUTE probe(${values})`,
					)
					.simple();
				const plan = row?.["QUERY PLAN"][0]?.Plan;
				return {
					text: JSON.stringify(plan),
					cost: plan?.["Total Cost"] ?? Number.POSITIVE_INFINITY,
				};
			} finally {
				await reserved.unsafe("RESET plan_cache_mode");
				await reserved.unsafe("DEALLOCATE probe");
			}
		} finally {
			reserved.release();
		}
	};

	/** What the search page runs for a place no market knows: the redirect, the place, the suggestions. */
	const unknownPlace = async (locale: "fr" | "sv-SE" | "fi-FI", who: string, where: string) => {
		const country = marketOf(locale);
		const query = parseSearchQuery({ quoi: who, ou: where }, country);
		const started = performance.now();
		const target = await redirect.searchRedirect(query, 1, locale);
		const { places } = await redirect.placesOfQuery(country, query);
		const suggestions = await search.suggestPlaces(query.where || query.postcode || "", 5, country);
		return { target, places, suggestions, ms: performance.now() - started };
	};

	it("never compiles the app's queries, on a server that compiles every plan (#255)", async () => {
		const { getSql } = await import("~/server/db");
		const [app] = await getSql()<{ jit: string; threshold: string }[]>`
			SELECT current_setting('jit') AS jit, current_setting('jit_above_cost') AS threshold
		`;
		expect(app).toEqual({ jit: "off", threshold: "0" });
	});

	it("answers an unknown place at once, at production volumes (#255)", async () => {
		const cases = [
			["sv-SE", "apotek", "zzqx"],
			["fr", "dentiste", "zzqx"],
			["sv-SE", "apotek", "98765"],
			["fr", "dentiste", "99999"],
			["fi-FI", "hammaslääkäri", "Tamperre"],
		] as const;
		// Eight rounds: from the sixth, each statement runs with its generic plan.
		for (let round = 0; round < 8; round++) {
			for (const [locale, who, where] of cases) {
				const { target, places, suggestions, ms } = await unknownPlace(locale, who, where);
				expect(target, where).toBeNull();
				expect(places, where).toEqual([]);
				// A near spelling still suggests the place meant.
				expect(suggestions.map((place) => place.name)).toEqual(
					where === "Tamperre" ? ["Tampere"] : [],
				);
				// Before #255: 0.7 to 1.2 s on this volume, seconds on production's.
				expect(ms, `${where} in round ${round}`).toBeLessThan(250);
			}
		}
	});

	it("suggests places through their indexes, in the plan kept for the statement", async () => {
		await search.suggestPlaces("Tamperre", 5, "FI");
		const byName = await planOf((query) => query.includes("AS matched"));
		expect(byName.text).toContain("places_name_trgm_idx");
		expect(byName.text).toContain("place_names_key_trgm_idx");
		expect(byName.text).not.toContain('"Seq Scan"');
		expect(byName.cost).toBeLessThan(JIT_ABOVE_COST);

		// A postcode being typed: its places' postcodes and their places of care's, by index too
		// (an index range for a pattern needs its value: that statement keeps its custom plans).
		expect(await suggested("FI", "331")).toEqual(["Tampere", "Nokia"]);
		const byPostcode = await planOf((query) => query.includes("AS matched"), "custom");
		expect(byPostcode.text).toContain("places_postcodes_trgm_idx");
		expect(byPostcode.text).toContain("sites_postcode_place_idx");
		expect(byPostcode.cost).toBeLessThan(JIT_ABOVE_COST);
	});
});
