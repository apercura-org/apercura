/**
 * `etl:postcodes` (#366) against a real PostgreSQL + PostGIS database with the migrations applied,
 * as production runs it: under the import's restricted role (`apercura_etl`, migration 0004), set
 * by the `role` startup parameter, which postgres.js takes from the URL. Migration 0055 grants
 * the role the writes the import makes, and nothing here may need more.
 *
 * SYNTHETIC places, places of care and points only (codes `T366-…`), removed after, with every
 * postcode of the two markets the test writes (Slovenia's and the UK's).
 * Opt-in: runs when ETL_TEST_DATABASE_URL is set.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect, type Sql } from "../src/lib/db";
import { importPostcodes, type PostcodesOptions } from "../src/run-postcodes";

const url = process.env.ETL_TEST_DATABASE_URL;

/** As production connects: the `role` startup parameter. */
const asImportRole = (base: string) => {
	const roleUrl = new URL(base);
	roleUrl.searchParams.set("role", "apercura_etl");
	return roleUrl.toString();
};

/** A row of GeoNames' postal codes. */
const row = (country: string, code: string, name: string, lat: number, lon: number) =>
	[country, code, name, "", "", "", "", "", "", String(lat), String(lon), "4"].join("\t");

const SI = (extra: string[] = []) =>
	[
		// Two localities: the code's point is their mean, beside Ljubljana-366.
		row("SI", "1000", "Ljubljana", 46.05, 14.5),
		row("SI", "1000", "Ljubljana - dostava", 46.06, 14.52),
		// Kranj-366's places of care have it; no place lists it.
		row("SI", "4000", "Kranj", 46.24, 14.36),
		// No place lists it, no place of care has it: the nearest place's centre, within 30 km.
		row("SI", "1360", "Vrhnika", 45.96, 14.3),
		// Far from every place: in none.
		row("SI", "9999", "Nowhere", 47.5, 19.0),
		...extra,
	].join("\n");

const GB = [
	row("GB", "BT1", "Belfast", 54.6, -5.93),
	row("GB", "SW1A", "London", 51.5, -0.13),
].join("\n");

const CODEPOINT = [
	'"SW1A 1AA",10,529000,179600,"E92000001","","","","E09000033",""',
	'"SW1A 2AA",10,530000,180000,"E92000001","","","","E09000033",""',
].join("\n");

describe.skipIf(!url)("etl:postcodes as apercura_etl (#366)", () => {
	let admin: postgres.Sql;
	let sql: Sql;
	let dir: string;
	const ids: Record<string, number> = {};
	const logs: string[] = [];

	const options = (overrides: Partial<PostcodesOptions> = {}): PostcodesOptions => ({
		countries: ["SI", "GB"],
		sourceDir: dir,
		dryRun: false,
		geonamesUrl: "http://localhost:1/never",
		gbCodePointUrl: "http://localhost:1/never",
		...overrides,
	});

	const cleanUp = async () => {
		await admin`DELETE FROM directory.postcodes WHERE country IN ('SI', 'GB')`;
		await admin`
			DELETE FROM directory.sites WHERE source_key LIKE 'T366-%'
		`;
		await admin`DELETE FROM directory.places WHERE code LIKE 'T366-%'`;
	};

	const placeOf = async (country: string, code: string) => {
		const [found] = await admin<{ name: string | null }[]>`
			SELECT p.name FROM directory.postcodes pc
			LEFT JOIN directory.places p ON p.id = pc.place_id
			WHERE pc.country = ${country} AND pc.code = ${code}
		`;
		return found?.name;
	};

	beforeAll(async () => {
		admin = postgres(url as string, { max: 1, onnotice: () => {} });
		sql = connect(asImportRole(url as string));
		dir = mkdtempSync(join(tmpdir(), "apercura-etl-postcodes-test-"));
		writeFileSync(join(dir, "SI.txt"), SI());
		writeFileSync(join(dir, "GB.txt"), GB);
		writeFileSync(join(dir, "GB-codepoint.csv"), CODEPOINT);
		await cleanUp();
		const place = async (
			country: string,
			code: string,
			name: string,
			lat: number,
			lon: number,
			postcodes: string[],
		) => {
			const [inserted] = await admin<{ id: number }[]>`
				INSERT INTO directory.places (country, kind, code, name, slug, centroid, postcodes)
				VALUES (${country}, 'commune', ${code}, ${name}, ${code.toLowerCase()},
					ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326)::geography, ${postcodes}::text[])
				RETURNING id
			`;
			ids[code] = Number(inserted?.id);
		};
		await place("SI", "T366-LJ", "Ljubljana-366", 46.0511, 14.5051, ["1000"]);
		await place("SI", "T366-MV", "Medvode-366", 46.1422, 14.4114, ["1000", "1215"]);
		await place("SI", "T366-KR", "Kranj-366", 46.2389, 14.3556, []);
		await place("SI", "T366-VR", "Vrhnika-366", 45.9636, 14.2953, []);
		await place("GB", "T366-LON", "London-366", 51.5074, -0.1278, []);
		const site = async (key: string, placeCode: string, postcode: string) => {
			await admin`
				INSERT INTO directory.sites (source, source_key, kind, place_id, postcode)
				VALUES ('test', ${key}, 'office', ${ids[placeCode] ?? 0}, ${postcode})
			`;
		};
		await site("T366-S1", "T366-KR", "4000");
		await site("T366-S2", "T366-KR", "4000");
		await site("T366-S3", "T366-LON", "SW1A 1AA");
	});

	afterAll(async () => {
		await cleanUp();
		await sql?.end();
		await admin?.end();
		if (dir) rmSync(dir, { recursive: true, force: true });
	});

	it("runs as the import's role", async () => {
		const [who] = await sql<{ role: string }[]>`SELECT current_user AS role`;
		expect(who?.role).toBe("apercura_etl");
	});

	it("rolls a dry run back, with the counts it would write", async () => {
		const results = await importPostcodes(sql, options({ dryRun: true }), (line) =>
			logs.push(line),
		);
		expect(results.SI).toMatchObject({ codes: 4, before: 0, after: 4, inserted: 4, removed: 0 });
		const [count] = await admin<{ n: number }[]>`
			SELECT count(*)::integer AS n FROM directory.postcodes WHERE country IN ('SI', 'GB')
		`;
		expect(count?.n).toBe(0);
	});

	it("writes each code's point and places it", async () => {
		const results = await importPostcodes(sql, options(), (line) => logs.push(line));
		expect(results.SI).toMatchObject({
			codes: 4,
			before: 0,
			after: 4,
			inserted: 4,
			updated: 0,
			removed: 0,
			placed: { own: 1, sites: 1, area: 0, nearest: 1, none: 1 },
		});
		// The place whose list has it, the nearest of the two that do.
		expect(await placeOf("SI", "1000")).toBe("Ljubljana-366");
		// The place its places of care are in.
		expect(await placeOf("SI", "4000")).toBe("Kranj-366");
		// The nearest place's centre.
		expect(await placeOf("SI", "1360")).toBe("Vrhnika-366");
		expect(await placeOf("SI", "9999")).toBeNull();
		const [ljubljana] = await admin<{ lat: number; lon: number; name: string; source: string }[]>`
			SELECT ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lon, name, source
			FROM directory.postcodes WHERE country = 'SI' AND code = '1000'
		`;
		expect(ljubljana).toMatchObject({ name: "Ljubljana", source: "geonames" });
		expect(Number(ljubljana?.lat)).toBeCloseTo(46.055, 6);
		expect(Number(ljubljana?.lon)).toBeCloseTo(14.51, 6);

		// Great Britain's sectors and outward codes from Code-Point Open, converted to WGS 84 and
		// named after GeoNames' outward codes; Northern Ireland's from GeoNames.
		const gb = await admin<{ code: string; source: string; name: string | null; lat: number }[]>`
			SELECT code, source, name, ST_Y(location::geometry) AS lat
			FROM directory.postcodes WHERE country = 'GB' ORDER BY code
		`;
		expect(gb.map(({ code, source, name }) => ({ code, source, name }))).toEqual([
			{ code: "BT1", source: "geonames", name: "Belfast" },
			{ code: "SW1A", source: "gb-codepoint", name: "London" },
			{ code: "SW1A 1", source: "gb-codepoint", name: "London" },
			{ code: "SW1A 2", source: "gb-codepoint", name: "London" },
		]);
		expect(Number(gb.find((point) => point.code === "SW1A 1")?.lat)).toBeCloseTo(51.5, 1);
		// The sector and the outward code of a place of care's postcode: its place.
		expect(await placeOf("GB", "SW1A 1")).toBe("London-366");
		expect(await placeOf("GB", "SW1A")).toBe("London-366");
	});

	it("replaces a market's codes: removed, moved, unchanged", async () => {
		writeFileSync(
			join(dir, "SI.txt"),
			SI()
				.replace(/\n[^\n]*\t9999\t[^\n]*/, "")
				.replace("45.96\t14.3", "45.97\t14.3"),
		);
		const results = await importPostcodes(sql, options({ countries: ["SI"] }), (line) =>
			logs.push(line),
		);
		expect(results.SI).toMatchObject({
			codes: 3,
			before: 4,
			after: 3,
			inserted: 0,
			updated: 1,
			removed: 1,
			replaced: 0,
		});
	});

	it("never wipes a market's codes on an empty download", async () => {
		writeFileSync(join(dir, "SI.txt"), "");
		await expect(
			importPostcodes(sql, options({ countries: ["SI"] }), (line) => logs.push(line)),
		).rejects.toThrow(/failed for SI/);
		const [count] = await admin<{ n: number }[]>`
			SELECT count(*)::integer AS n FROM directory.postcodes WHERE country = 'SI'
		`;
		expect(count?.n).toBe(3);
		const [run] = await admin<{ status: string; error: string }[]>`
			SELECT status, error FROM directory.etl_runs WHERE source = 'si-postcodes'
			ORDER BY id DESC LIMIT 1
		`;
		expect(run?.status).toBe("failed");
	});
});
