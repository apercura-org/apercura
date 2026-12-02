/**
 * End-to-end Icelandic import over the SYNTHETIC fixtures (`fixtures/generate-is.ts`), next to
 * the French one, against a real PostgreSQL + PostGIS database with the migrations applied.
 *
 * Opt-in and DESTRUCTIVE for the directory tables: it only runs when ETL_TEST_DATABASE_URL is
 * set (CI sets it to a throwaway service container).
 */
import { copyFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IS_PHARMACY } from "@apercura/core/taxonomy";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { writeFixtures } from "../fixtures/generate";
import {
	IS_FIXTURE_PHARMACIST,
	medicalCentres,
	pharmacies,
	writeIsFixtures,
} from "../fixtures/generate-is";
import { buildFrOptions, buildIsOptions } from "../src/config";
import { runFr } from "../src/run-fr";
import { runIs } from "../src/run-is";
import { isPlaceKey } from "../src/sources/is/lists";

const url = process.env.ETL_TEST_DATABASE_URL;
const FR_FIXTURES = join(import.meta.dirname, "..", "fixtures", "fr");
const FR_PLACE_FILES = [
	"regions.json",
	"departements.json",
	"communes.json",
	"arrondissements.json",
];

const tempDir = (name: string) => mkdtempSync(join(tmpdir(), `apercura-etl-${name}-test-`));

type Entry = Record<string, unknown>;

function isDir(lists: { pharmacies?: Entry[]; medicalCentres?: Entry[] } = {}): string {
	const dir = tempDir("is");
	writeIsFixtures(dir, lists);
	return dir;
}

function frDir(): string {
	const dir = tempDir("fr");
	writeFixtures(dir);
	for (const name of FR_PLACE_FILES) copyFileSync(join(FR_FIXTURES, name), join(dir, name));
	return dir;
}

const env = () => ({ DATABASE_URL_ETL: url });
const flagsOf = (dir: string, flags: Record<string, string | true>) =>
	new Map<string, string | true>([
		["source-dir", dir],
		["offline", true],
		...Object.entries(flags),
	]);
const runIceland = (dir: string, flags: Record<string, string | true> = {}) =>
	runIs(buildIsOptions(flagsOf(dir, flags), env()), () => {});
const runFrance = (dir: string, flags: Record<string, string | true> = {}) =>
	runFr(buildFrOptions(flagsOf(dir, flags), env()), () => {});

/** The fixtures' places: 66 pharmacies, 26 branches and 9 medical centres, one of them unplaced. */
const PLACED = 66 + 26 + 9 - 1;

describe.skipIf(!url)("etl:is on synthetic fixtures, next to France", () => {
	const sql = postgres(url ?? "", { max: 1, onnotice: () => {} });
	const base = isDir();

	const count = async (query: string) => {
		const [row] = await sql.unsafe<{ n: number }[]>(`SELECT count(*)::integer AS n FROM ${query}`);
		return row?.n ?? 0;
	};
	const snapshot = async (country: string) => {
		const [row] = await sql<{ people: number; indexable: number; pages: number; hash: string }[]>`
			SELECT count(*)::integer AS people, count(*) FILTER (WHERE p.indexable)::integer AS indexable,
				(SELECT count(*) FROM directory.practitioner_pages WHERE country = ${country})::integer AS pages,
				md5(string_agg(p.id || ':' || p.updated_at, ',' ORDER BY p.id)) AS hash
			FROM directory.practitioners p WHERE p.country = ${country}
		`;
		return row;
	};
	const place = async (name: string) => {
		const [row] = await sql<
			{
				slug: string;
				id_scheme: string;
				national_id: string;
				first_name: string;
				profession_code: string;
				listing_slug: string;
				status: string;
				missing_runs: number;
				place_code: string | null;
				precision: string | null;
				postcode: string | null;
				phone: string | null;
				commune_label: string | null;
				locality: string | null;
			}[]
		>`
			SELECT p.slug, p.id_scheme, p.national_id, p.first_name, p.profession_code, p.listing_slug,
				p.status, p.missing_runs, pl.code AS place_code, s.geo_precision AS precision,
				s.postcode, s.phone, s.commune_label,
				pp.payload -> 'activities' -> 0 -> 'site' ->> 'locality' AS locality
			FROM directory.practitioners p
			LEFT JOIN directory.activities a ON a.practitioner_id = p.id AND a.removed_at IS NULL
			LEFT JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
			LEFT JOIN directory.places pl ON pl.id = s.place_id
			LEFT JOIN directory.practitioner_pages pp ON pp.practitioner_id = p.id
			WHERE p.country = 'IS' AND p.last_name = ${name}
		`;
		return row;
	};

	beforeAll(async () => {
		await sql.unsafe(`
			TRUNCATE directory.etl_runs, directory.invalidation_outbox, directory.geocode_cache,
				directory.suppressions, directory.places RESTART IDENTITY CASCADE
		`);
		expect((await runFrance(frDir())).status).toBe("succeeded");
	});

	afterAll(async () => {
		await sql.end();
	});

	it("imports places, pharmacies, branches and medical centres without touching France", async () => {
		const france = await snapshot("FR");
		const outcome = await runIceland(base);
		expect(outcome.status).toBe("succeeded");
		expect(outcome.sourceErrors).toEqual({});
		const totals = outcome.stats.totals as Record<string, unknown>;
		expect(totals.places).toBe(PLACED);
		expect(totals.indexable).toBe(PLACED);
		expect(totals.byProfession).toEqual({
			IS_PHARMACY: 66,
			IS_PHARMACY_BRANCH: 26,
			IS_MEDICAL_CENTRE: 8,
		});
		expect(outcome.stats.batch).toMatchObject({
			placement: { byPostcode: 97, byTown: 3, unplaced: 1 },
		});
		expect(await snapshot("FR")).toEqual(france);
		expect(await count("directory.places WHERE country = 'IS' AND kind = 'department'")).toBe(8);
		expect(await count("directory.places WHERE country = 'IS' AND kind = 'commune'")).toBe(14);
		// Nothing of a name, a street or a person is kept, in the stats or anywhere in the directory.
		expect(
			await count("directory.etl_runs WHERE source = 'is' AND stats::text ~ 'Dæma|Prófun'"),
		).toBe(0);
		for (const table of ["practitioners", "sites", "practitioner_pages"]) {
			expect(
				await count(
					`directory.${table} t WHERE t::text ~ '${IS_FIXTURE_PHARMACIST}|example\\.invalid|000000-0000'`,
				),
			).toBe(0);
		}
	});

	it("keys a place by its kind and name, at its postcode's point, with its post town and phone", async () => {
		expect(await place("Dæmaapótek Reykjavík 1")).toMatchObject({
			id_scheme: "IS-APOTEK",
			national_id: isPlaceKey(IS_PHARMACY, "Dæmaapótek Reykjavík 1"),
			first_name: "",
			profession_code: "IS_PHARMACY",
			listing_slug: "lyfjabudir",
			slug: `daemaapotek-reykjavik-1-a${isPlaceKey(IS_PHARMACY, "Dæmaapótek Reykjavík 1")}`,
			place_code: "0000",
			precision: "city",
			postcode: "101",
			commune_label: "Reykjavík",
			// The post town is the municipality's name: printed once, no locality.
			locality: null,
			phone: "+3544109000",
		});
		// Húsavík lies in Norðurþing: the page prints the post town.
		const [husavik] = await sql<{ place_code: string; commune_label: string; locality: string }[]>`
			SELECT pl.code AS place_code, s.commune_label,
				pp.payload -> 'activities' -> 0 -> 'site' ->> 'locality' AS locality
			FROM directory.sites s
			JOIN directory.places pl ON pl.id = s.place_id
			JOIN directory.activities a ON a.site_id = s.id
			JOIN directory.practitioner_pages pp ON pp.practitioner_id = a.practitioner_id
			WHERE s.source = 'is-lyfjastofnun-apotek' AND s.postcode = '640' LIMIT 1
		`;
		expect(husavik).toEqual({ place_code: "6100", commune_label: "Húsavík", locality: "Húsavík" });
		expect(await place("Dæmalæknastöðin")).toMatchObject({
			id_scheme: "IS-LAEKNASTOD",
			listing_slug: "laeknastodvar",
			place_code: "0000",
		});
		// The centre at a rural postcode no town tells is left out.
		expect(await place("Sveitalæknastöð Dæmis")).toBeUndefined();
		const branch = await sql<{ listing_slug: string }[]>`
			SELECT listing_slug FROM directory.practitioners
			WHERE country = 'IS' AND id_scheme = 'IS-UTIBU' LIMIT 1
		`;
		expect(branch[0]?.listing_slug).toBe("lyfjautibu");
	});

	it("skips unchanged lists, and changes nothing when forced over the same ones", async () => {
		const before = await snapshot("IS");
		expect((await runIceland(base)).status).toBe("skipped");
		expect((await runIceland(base, { force: true })).status).toBe("succeeded");
		expect(await snapshot("IS")).toEqual(before);
	});

	it("removes a place missing from two runs in a row", async () => {
		const name = "Sýnisapótekið Kópavogi 7";
		const without = pharmacies().filter((entry) => entry.nafn !== name);
		expect((await runIceland(isDir({ pharmacies: without }), { force: true })).status).toBe(
			"succeeded",
		);
		expect(await place(name)).toMatchObject({ status: "active", missing_runs: 1 });
		expect((await runIceland(isDir({ pharmacies: without }), { force: true })).status).toBe(
			"succeeded",
		);
		expect(await place(name)).toMatchObject({ status: "removed" });
		// Back in the list: back on its page.
		expect((await runIceland(base, { force: true })).status).toBe("succeeded");
		expect(await place(name)).toMatchObject({ status: "active", missing_runs: 0 });
	});

	it("keeps a suppressed place out", async () => {
		const name = "Apótek Dæmis Garðabær 8";
		await sql`
			INSERT INTO directory.suppressions (country, id_scheme, national_id, reason)
			VALUES ('IS', 'IS-APOTEK', ${isPlaceKey(IS_PHARMACY, name)}, 'test objection')
		`;
		expect((await runIceland(base, { force: true })).status).toBe("succeeded");
		expect(await place(name)).toBeUndefined();
	});

	it("blocks a list that lost many of its places", async () => {
		const outcome = await runIceland(isDir({ pharmacies: pharmacies().slice(0, 52) }), {
			force: true,
		});
		expect(outcome.status).toBe("blocked");
		expect(outcome.guards.find((check) => check.name === "apotek.places")?.ok).toBe(false);
	});

	it("fails when the medical centres' answer is not the list, and changes nothing", async () => {
		const before = await snapshot("IS");
		const dir = isDir({ medicalCentres: medicalCentres().map(({ nafn: _, ...rest }) => rest) });
		const outcome = await runIceland(dir, { force: true });
		expect(outcome.status).toBe("failed");
		expect(outcome.sourceErrors.laeknastodvar).toMatch(/nafn/);
		expect(await snapshot("IS")).toEqual(before);
	});
});
