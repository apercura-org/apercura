/**
 * The place hubs and the listing pages of a place (#225) against a real, migrated database of
 * its own (DATABASE_URL_TEST): what a region, a province, a commune and a city list, and that
 * every query they run reads the sites and the listing pages through an index on their place
 * (or their own key), never every row of every market. Synthetic rows only; skipped when the
 * variable is unset.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";
import type { PlaceRef } from "./types";

vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }));

/** Every query the app's pool runs, with its parameters, to EXPLAIN them afterwards. */
const captured: { query: string; parameters: unknown[] }[] = [];

vi.mock("~/server/db", async () => {
	const { default: connect } = await import("postgres");
	let pool: ReturnType<typeof connect> | undefined;
	return {
		getSql: () => {
			pool ??= connect(process.env.DATABASE_URL as string, {
				max: 2,
				onnotice: () => {},
				debug: (_connection, query, parameters) => {
					captured.push({ query, parameters: parameters as unknown[] });
				},
			});
			return pool;
		},
		hasDatabaseUrl: () => true,
		closePool: () => pool?.end(),
	};
});

const url = process.env.DATABASE_URL_TEST;

type PlanNode = {
	"Node Type": string;
	"Relation Name"?: string;
	"Actual Rows": number;
	"Actual Loops": number;
	"Rows Removed by Filter"?: number;
	"Rows Removed by Index Recheck"?: number;
	Plans?: PlanNode[];
};

/** Rows each table's scans in an executed plan read: the rows kept and those filtered out. */
function rowsRead(node: PlanNode, read: Map<string, number> = new Map()): Map<string, number> {
	const table = node["Relation Name"];
	if (table) {
		const rows =
			(node["Actual Rows"] +
				(node["Rows Removed by Filter"] ?? 0) +
				(node["Rows Removed by Index Recheck"] ?? 0)) *
			node["Actual Loops"];
		read.set(table, (read.get(table) ?? 0) + rows);
	}
	for (const child of node.Plans ?? []) rowsRead(child, read);
	return read;
}

describe.skipIf(!url)("place hubs (database)", () => {
	const isolated = isolatedDatabase("place_hubs");
	let sql: ReturnType<typeof postgres>;
	const ids: Record<string, number> = {};
	const refs: Record<string, PlaceRef> = {};

	const place = async (
		key: string,
		row: {
			country: string;
			kind: string;
			code: string;
			name: string;
			department?: string;
			region?: string;
			parent?: string;
		},
	) => {
		const [inserted] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code, region_code, parent_id)
			VALUES (${row.country}, ${row.kind}, ${row.code}, ${row.name}, ${key},
				${row.department ?? null}, ${row.region ?? null}, ${row.parent ? (ids[row.parent] ?? null) : null})
			RETURNING id
		`;
		ids[key] = inserted?.id as number;
		refs[key] = {
			id: ids[key] as number,
			kind: row.kind,
			code: row.code,
			name: row.name,
			slug: key,
			departmentCode: row.department ?? null,
		} as PlaceRef;
	};

	const site = async (
		key: string,
		placeKey: string,
		options: { slug?: boolean; removed?: boolean; kind?: string } = {},
	) => {
		const [inserted] = await sql<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, slug, place_id, removed_at)
			VALUES ('test', ${key}, ${options.kind ?? "hospital"}, ${`Site ${key}`},
				${options.slug === false ? null : `site-${key}`}, ${ids[placeKey] as number},
				${options.removed ? sql`now()` : null})
			RETURNING id
		`;
		ids[key] = inserted?.id as number;
	};

	/** A practitioner with a page, listed under `listing`, working at each site. */
	const practitioner = async (
		key: string,
		country: string,
		listing: string,
		sites: string[],
		practiceKind = "hospital",
	) => {
		const [inserted] = await sql<{ id: number }[]>`
			INSERT INTO directory.practitioners (
				country, id_scheme, national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, listing_slug, slug, indexable
			) VALUES (
				${country}, 'TEST', ${key}, 'Test', ${`Person ${key}`}, 'Test', ${`Person ${key}`}, '10',
				${listing}, ${`test-${key}`}, true
			)
			RETURNING id
		`;
		const id = inserted?.id as number;
		for (const siteKey of sites) {
			await sql`
				INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind)
				VALUES (${id}, ${ids[siteKey] as number}, 'test', ${`${key}-${siteKey}`}, ${practiceKind})
			`;
		}
	};

	beforeAll(async () => {
		const database = await isolated.create();
		sql = postgres(database, { max: 1, onnotice: () => {} });
		process.env.DATABASE_URL = database;

		// Italy: two provinces of Friuli-Venezia Giulia, one of Campania.
		await place("friuli", {
			country: "IT",
			kind: "region",
			code: "06",
			name: "Friuli",
			region: "06",
		});
		await place("campania", {
			country: "IT",
			kind: "region",
			code: "15",
			name: "Campania",
			region: "15",
		});
		await place("udine", {
			country: "IT",
			kind: "department",
			code: "030",
			name: "Udine",
			department: "030",
			region: "06",
			parent: "friuli",
		});
		await place("trieste", {
			country: "IT",
			kind: "department",
			code: "032",
			name: "Trieste",
			department: "032",
			region: "06",
			parent: "friuli",
		});
		await place("napoli", {
			country: "IT",
			kind: "department",
			code: "063",
			name: "Napoli",
			department: "063",
			region: "15",
			parent: "campania",
		});
		for (const [key, department, region, parent] of [
			["udine-city", "030", "06", "udine"],
			["cividale", "030", "06", "udine"],
			["trieste-city", "032", "06", "trieste"],
			["napoli-city", "063", "15", "napoli"],
		] as const) {
			await place(key, {
				country: "IT",
				kind: "commune",
				code: `X${key}`,
				name: key,
				department,
				region,
				parent,
			});
		}
		// France: a city of two arrondissements.
		await place("69-rhone", {
			country: "FR",
			kind: "department",
			code: "69",
			name: "Rhône",
			department: "69",
		});
		await place("lyon", {
			country: "FR",
			kind: "commune",
			code: "69123",
			name: "Lyon",
			department: "69",
			parent: "69-rhone",
		});
		await place("lyon-1er", {
			country: "FR",
			kind: "arrondissement",
			code: "69381",
			name: "Lyon 1er",
			department: "69",
			parent: "lyon",
		});
		await place("lyon-2e", {
			country: "FR",
			kind: "arrondissement",
			code: "69382",
			name: "Lyon 2e",
			department: "69",
			parent: "lyon",
		});

		await site("h-udine", "udine-city");
		await site("h-cividale", "cividale");
		await site("h-udine-removed", "udine-city", { removed: true });
		await site("o-udine", "udine-city", { slug: false, kind: "office" });
		await site("h-trieste", "trieste-city");
		await site("h-napoli", "napoli-city");
		await site("h-lyon-1er", "lyon-1er");
		await site("o-lyon-2e", "lyon-2e", { slug: false, kind: "office" });

		await practitioner("u1", "IT", "ospedali", ["h-udine"]);
		await practitioner("u2", "IT", "ospedali", ["h-udine"]);
		await practitioner("u3", "IT", "ospedali", ["h-cividale", "h-udine-removed"]);
		await practitioner("u4", "IT", "farmacie", ["o-udine"], "office");
		await practitioner("t1", "IT", "ospedali", ["h-trieste"]);
		await practitioner("n1", "IT", "ospedali", ["h-napoli"]);
		await practitioner("l1", "FR", "medecin-generaliste", ["h-lyon-1er"]);
		await practitioner("l2", "FR", "medecin-generaliste", ["o-lyon-2e"], "office");

		await sql`SELECT directory.refresh_landing_pages(NULL)`;

		// Another market's volume, so that the planner sees tables where reading every row costs
		// more than an index: 2,000 communes, 40,000 hospitals with a page (one practitioner each) and 40,000 listing pages.
		await place("de-filler", {
			country: "DE",
			kind: "department",
			code: "09162",
			name: "Filler",
			department: "09162",
		});
		await sql`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code, parent_id)
			SELECT 'DE', 'commune', 'F' || i, 'Filler ' || i, 'filler-' || i, '09162', ${ids["de-filler"] as number}
			FROM generate_series(1, 2000) i
		`;
		await sql`
			INSERT INTO directory.sites (source, source_key, kind, name, slug, place_id)
			SELECT 'filler', 'f' || i, 'hospital', 'Filler ' || i, 'filler-site-' || i, p.id
			FROM generate_series(1, 40000) i
			JOIN directory.places p ON p.country = 'DE' AND p.code = 'F' || (1 + i % 2000)
		`;
		await sql`
			INSERT INTO directory.practitioners (
				country, id_scheme, national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, listing_slug, slug, indexable
			)
			SELECT 'DE', 'FILLER', 'f' || i, 'Filler', 'Filler', 'Filler', 'Filler', '10',
				'krankenhaus', 'filler-' || i, true
			FROM generate_series(1, 40000) i
		`;
		await sql`
			INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind)
			SELECT p.id, s.id, 'filler', p.national_id, 'hospital'
			FROM directory.practitioners p
			JOIN directory.sites s ON s.source = 'filler' AND s.source_key = p.national_id
			WHERE p.id_scheme = 'FILLER'
		`;
		await sql`
			INSERT INTO directory.landing_pages (key, listing_slug, place_id, country, practitioner_count, payload, indexable, content_hash)
			SELECT 'filler-' || i || ':' || p.id, 'filler-' || i, p.id, 'DE', 3, '{}'::jsonb, true, 'x'
			FROM generate_series(1, 20) i
			JOIN directory.places p ON p.country = 'DE' AND p.kind = 'commune'
		`;
		await sql`VACUUM ANALYZE directory.places, directory.sites, directory.landing_pages, directory.practitioners, directory.activities`;
		// Writing that volume takes 3 to 6 s on a runner as busy as CI's and up to 9.5 s on a
		// slower one (issue #271): more than a hook's default 10 s leaves room for.
	}, 30_000);

	afterAll(async () => {
		await sql?.end();
		const db = (await import("~/server/db")) as unknown as { closePool: () => Promise<void> };
		await db.closePool();
		await isolated.drop();
	});

	it("lists a region's provinces, and no establishment of theirs", async () => {
		const { getPlaceHub } = await import("./hubs");
		const hub = await getPlaceHub("IT", refs.friuli as PlaceRef, false);
		expect(hub.total).toBe(5);
		expect(hub.places.map((row) => [row.slug, row.practitionerCount])).toEqual([
			["udine", 4],
			["trieste", 1],
		]);
		expect(hub.establishments).toEqual([]);
	});

	it("lists a province's communes and the establishments with a page in them", async () => {
		const { getPlaceHub } = await import("./hubs");
		const hub = await getPlaceHub("IT", refs.udine as PlaceRef, false);
		expect(hub.listings.map((row) => [row.listingSlug, row.practitionerCount])).toEqual([
			["ospedali", 3],
			["farmacie", 1],
		]);
		expect(hub.places.map((row) => [row.slug, row.practitionerCount])).toEqual([
			["udine-city", 3],
			["cividale", 1],
		]);
		// Not the removed site, the site without a page, nor another province's.
		expect(hub.establishments.map((row) => [row.slug, row.practitionerCount])).toEqual([
			["site-h-udine", 2],
			["site-h-cividale", 1],
		]);
	});

	it("lists a city's arrondissements and the establishments in them", async () => {
		const { getPlaceHub } = await import("./hubs");
		const hub = await getPlaceHub("FR", refs.lyon as PlaceRef, true);
		expect(hub.places.map((row) => row.slug)).toEqual(["lyon-1er", "lyon-2e"]);
		expect(hub.establishments.map((row) => row.slug)).toEqual(["site-h-lyon-1er"]);
		const commune = await getPlaceHub("IT", refs.cividale as PlaceRef, false);
		expect(commune.establishments.map((row) => row.slug)).toEqual(["site-h-cividale"]);
	});

	it("lists the practitioners of a region's and a province's places on their listing pages", async () => {
		const { getLandingPage } = await import("./landing");
		const scope = { country: "IT", listingSlug: "ospedali", isCity: false, page: 1 };
		const region = await getLandingPage({ ...scope, place: refs.friuli as PlaceRef });
		expect(region?.rows.map((row) => row.slug).sort()).toEqual([
			"test-t1",
			"test-u1",
			"test-u2",
			"test-u3",
		]);
		expect(region?.establishments).toEqual([]);
		const province = await getLandingPage({ ...scope, place: refs.udine as PlaceRef });
		expect(province?.rows.map((row) => row.slug).sort()).toEqual(["test-u1", "test-u2", "test-u3"]);
		expect(province?.establishments.map((row) => row.slug)).toEqual([
			"site-h-udine",
			"site-h-cividale",
		]);
		const city = await getLandingPage({
			country: "FR",
			listingSlug: "medecin-generaliste",
			place: refs.lyon as PlaceRef,
			isCity: true,
			page: 1,
		});
		expect(city?.rows.map((row) => row.slug).sort()).toEqual(["test-l1", "test-l2"]);
		expect(city?.establishments.map((row) => row.slug)).toEqual(["site-h-lyon-1er"]);
	});

	it("reads the places, sites and listing pages of the place only", async () => {
		const { getPlaceHub } = await import("./hubs");
		const { getLandingPage } = await import("./landing");
		captured.length = 0;
		await getPlaceHub("IT", refs.friuli as PlaceRef, false);
		await getPlaceHub("IT", refs.udine as PlaceRef, false);
		await getPlaceHub("FR", refs.lyon as PlaceRef, true);
		await getPlaceHub("IT", refs.cividale as PlaceRef, false);
		for (const key of ["friuli", "udine"] as const) {
			await getLandingPage({
				country: "IT",
				listingSlug: "ospedali",
				place: refs[key] as PlaceRef,
				isCity: false,
				page: 1,
			});
		}
		const queries = captured.splice(0);
		expect(queries.length).toBeGreaterThanOrEqual(12);

		// Every page of the place reads a few rows of these tables, as the place has: never the
		// other market's 2,000 communes, 40,000 sites and 40,000 listing pages (a read of every row
		// of every market, seconds on a production volume), with a custom plan or a generic one
		// (postgres.js prepares its statements: after five runs Postgres may keep a generic plan).
		const unindexed: string[] = [];
		for (const mode of ["auto", "force_generic_plan"]) {
			await sql.begin(async (tx) => {
				await tx.unsafe(`SET LOCAL plan_cache_mode = ${mode}`);
				for (const { query, parameters } of queries) {
					const [row] = await tx.unsafe<{ "QUERY PLAN": [{ Plan: PlanNode }] }[]>(
						`EXPLAIN (ANALYZE, FORMAT JSON) ${query}`,
						parameters as never[],
					);
					const read = rowsRead(row?.["QUERY PLAN"][0]?.Plan as PlanNode);
					for (const table of ["places", "sites", "landing_pages"]) {
						const rows = read.get(table) ?? 0;
						if (rows > 200) unindexed.push(`${mode}: ${rows} rows of ${table}\n${query}`);
					}
				}
			});
		}
		expect(unindexed).toEqual([]);
	});
});
