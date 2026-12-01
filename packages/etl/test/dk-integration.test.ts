/**
 * End-to-end Danish import over the SYNTHETIC fixtures (`fixtures/generate-dk.ts`), next to the
 * French one, against a real PostgreSQL + PostGIS database with the migrations applied.
 *
 * Opt-in and DESTRUCTIVE for the directory tables: it only runs when ETL_TEST_DATABASE_URL is
 * set (CI sets it to a throwaway service container).
 */
import { copyFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { writeFixtures } from "../fixtures/generate";
import { listRows, writeDkFixtures } from "../fixtures/generate-dk";
import { buildDkOptions, buildFrOptions } from "../src/config";
import { runDk } from "../src/run-dk";
import { runFr } from "../src/run-fr";

const url = process.env.ETL_TEST_DATABASE_URL;
const FR_FIXTURES = join(import.meta.dirname, "..", "fixtures", "fr");
const FR_PLACE_FILES = [
	"regions.json",
	"departements.json",
	"communes.json",
	"arrondissements.json",
];

const tempDir = (name: string) => mkdtempSync(join(tmpdir(), `apercura-etl-${name}-test-`));

function dkDir(rows: string[][] = listRows()): string {
	const dir = tempDir("dk");
	writeDkFixtures(dir, rows);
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
const runDenmark = (dir: string, flags: Record<string, string | true> = {}) =>
	runDk(buildDkOptions(flagsOf(dir, flags), env()), () => {});
const runFrance = (dir: string, flags: Record<string, string | true> = {}) =>
	runFr(buildFrOptions(flagsOf(dir, flags), env()), () => {});

/** The fixture's rows that are listed: all but the online-only pharmacy. */
const LISTED = listRows().filter((row) => row[7] !== "Internet-apotek").length;

describe.skipIf(!url)("etl:dk on synthetic fixtures, next to France", () => {
	const sql = postgres(url ?? "", { max: 1, onnotice: () => {} });
	const base = dkDir();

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
	const unit = async (nationalId: string) => {
		const [row] = await sql<
			{
				slug: string;
				last_name: string;
				first_name: string;
				profession_code: string;
				listing_slug: string;
				status: string;
				missing_runs: number;
				place_code: string | null;
				precision: string | null;
				address_line: string | null;
				postcode: string | null;
				phone: string | null;
				commune_label: string | null;
				locality: string | null;
			}[]
		>`
			SELECT p.slug, p.last_name, p.first_name, p.profession_code, p.listing_slug, p.status,
				p.missing_runs, pl.code AS place_code, s.geo_precision AS precision, s.address_line,
				s.postcode, s.phone, s.commune_label,
				pp.payload -> 'activities' -> 0 -> 'site' ->> 'locality' AS locality
			FROM directory.practitioners p
			LEFT JOIN directory.activities a ON a.practitioner_id = p.id AND a.removed_at IS NULL
			LEFT JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
			LEFT JOIN directory.places pl ON pl.id = s.place_id
			LEFT JOIN directory.practitioner_pages pp ON pp.practitioner_id = p.id
			WHERE p.country = 'DK' AND p.national_id = ${nationalId}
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

	it("imports places, pharmacies and branches without touching France", async () => {
		const france = await snapshot("FR");
		const outcome = await runDenmark(base);
		expect(outcome.status).toBe("succeeded");
		expect(outcome.sourceErrors).toEqual({});
		const totals = outcome.stats.totals as Record<string, unknown>;
		expect(totals.pharmacies).toBe(LISTED);
		expect(totals.indexable).toBe(LISTED);
		expect(totals.unlocated).toBe(0);
		expect(outcome.stats.batch).toMatchObject({
			placement: { byPostcode: LISTED, byTown: 0, unplaced: 0 },
		});
		expect(outcome.stats.list).toEqual({
			title: "Liste over receptekspederende enheder pr. 1. oktober 2026.",
			listDate: "2026-10-01",
		});
		expect(await snapshot("FR")).toEqual(france);
		expect(await count("directory.places WHERE country = 'DK' AND kind = 'department'")).toBe(4);
		expect(await count("directory.places WHERE country = 'DK' AND kind = 'commune'")).toBe(10);
		// Nothing of a name or a street is kept in the run's stats.
		expect(
			await count("directory.etl_runs WHERE source = 'dk' AND stats::text ~ 'Eksempel|Prøve'"),
		).toBe(0);
	});

	it("keys a unit by its numbers, at its postcode's point, with the list's postal district", async () => {
		expect(await unit("9001")).toMatchObject({
			last_name: "København Eksempel Apotek",
			first_name: "",
			profession_code: "DK_PHARMACY",
			listing_slug: "apoteker",
			slug: "koebenhavn-eksempel-apotek-ap9001",
			place_code: "101",
			precision: "city",
			postcode: "1050",
			commune_label: "København K",
			// The postal district is not the municipality's name: the page prints it.
			locality: "København K",
			phone: null,
		});
		expect(await unit("9002f1")).toMatchObject({
			profession_code: "DK_PHARMACY_BRANCH",
			listing_slug: "apoteker",
		});
		// Hellerup's district lies in Gentofte.
		const [hellerup] = await sql<{ place_code: string; commune_label: string }[]>`
			SELECT pl.code AS place_code, s.commune_label FROM directory.sites s
			JOIN directory.places pl ON pl.id = s.place_id
			WHERE s.source = 'dk-lmst-apoteker' AND s.postcode = '2900' LIMIT 1
		`;
		expect(hellerup).toEqual({ place_code: "157", commune_label: "Hellerup" });
		// A district named as its municipality is printed once: no locality.
		const [koege] = await sql<{ locality: string | null }[]>`
			SELECT pp.payload -> 'activities' -> 0 -> 'site' ->> 'locality' AS locality
			FROM directory.practitioner_pages pp
			JOIN directory.activities a ON a.practitioner_id = pp.practitioner_id
			JOIN directory.sites s ON s.id = a.site_id
			WHERE s.source = 'dk-lmst-apoteker' AND s.commune_label = 'Køge' LIMIT 1
		`;
		expect(koege?.locality ?? null).toBeNull();
		// The online-only pharmacy has no page.
		expect(
			await count("directory.practitioners WHERE country = 'DK' AND last_name ~ 'Internet'"),
		).toBe(0);
	});

	it("skips an unchanged list, and changes nothing when forced over the same one", async () => {
		const before = await snapshot("DK");
		expect((await runDenmark(base)).status).toBe("skipped");
		expect((await runDenmark(base, { force: true })).status).toBe("succeeded");
		expect(await snapshot("DK")).toEqual(before);
	});

	it("removes a unit missing from two editions in a row", async () => {
		const rows = listRows().filter((row) => !(row[1] === "9003" && row[2] === ""));
		const first = await runDenmark(dkDir(rows), { force: true });
		expect(first.status).toBe("succeeded");
		expect(await unit("9003")).toMatchObject({ status: "active", missing_runs: 1 });
		expect((await runDenmark(dkDir(rows), { force: true })).status).toBe("succeeded");
		expect(await unit("9003")).toMatchObject({ status: "removed" });
		// Back in the list: back on its page.
		expect((await runDenmark(base, { force: true })).status).toBe("succeeded");
		expect(await unit("9003")).toMatchObject({ status: "active", missing_runs: 0 });
	});

	it("keeps a suppressed unit out", async () => {
		await sql`
			INSERT INTO directory.suppressions (country, id_scheme, national_id, reason)
			VALUES ('DK', 'DK-LMST', '9004', 'test objection')
		`;
		expect((await runDenmark(base, { force: true })).status).toBe("succeeded");
		expect(await unit("9004")).toBeUndefined();
	});

	it("blocks a list that lost most of its units", async () => {
		const outcome = await runDenmark(dkDir(listRows().slice(0, 302)), { force: true });
		expect(outcome.status).toBe("blocked");
		expect(outcome.guards.find((check) => check.name === "apoteker.pharmacies")?.ok).toBe(false);
	});
});
