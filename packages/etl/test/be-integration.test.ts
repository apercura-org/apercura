/**
 * End-to-end Belgian import over the SYNTHETIC fixtures (`fixtures/generate-be.ts`), next to the
 * French one, against a real PostgreSQL + PostGIS database with the migrations applied.
 *
 * Opt-in and DESTRUCTIVE for the directory tables: it only runs when ETL_TEST_DATABASE_URL is
 * set (CI sets it to a throwaway service container).
 */
import { copyFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { writeFixtures } from "../fixtures/generate";
import { flemishCollection, NEVER_READ, writeBeFixtures } from "../fixtures/generate-be";
import { buildBeOptions, buildFrOptions } from "../src/config";
import { runBe } from "../src/run-be";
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

function beDir(): string {
	const dir = tempDir("be");
	writeBeFixtures(dir);
	return dir;
}

function frDir(): string {
	const dir = tempDir("fr");
	writeFixtures(dir);
	for (const name of FR_PLACE_FILES) copyFileSync(join(FR_FIXTURES, name), join(dir, name));
	return dir;
}

const env = () => ({ DATABASE_URL_ETL: url });
const offline = (dir: string, flags: Record<string, string | true>) =>
	new Map<string, string | true>([
		["source-dir", dir],
		["offline", true],
		...Object.entries(flags),
	]);
const runBelgium = (dir: string, flags: Record<string, string | true> = {}) =>
	runBe(buildBeOptions(offline(dir, flags), env()), () => {});
const runFrance = (dir: string) => runFr(buildFrOptions(offline(dir, {}), env()), () => {});

describe.skipIf(!url)("etl:be on synthetic fixtures, next to France", () => {
	const sql = postgres(url ?? "", { max: 1, onnotice: () => {} });
	const base = beDir();

	const snapshot = async () => {
		const [row] = await sql<{ people: number; indexable: number; hash: string }[]>`
			SELECT count(*)::integer AS people, count(*) FILTER (WHERE p.indexable)::integer AS indexable,
				md5(string_agg(p.id || ':' || p.updated_at, ',' ORDER BY p.id)) AS hash
			FROM directory.practitioners p WHERE p.country = 'BE'
		`;
		return row;
	};
	const place = async (nationalId: string) => {
		const [row] = await sql<
			{
				slug: string;
				status: string;
				listing_slug: string;
				place_code: string | null;
				department_code: string | null;
				precision: string | null;
				commune_label: string | null;
				address_line: string | null;
				phone: string | null;
			}[]
		>`
			SELECT p.slug, p.status, p.listing_slug, pl.code AS place_code,
				pl.department_code, s.geo_precision AS precision, s.commune_label, s.address_line,
				s.phone
			FROM directory.practitioners p
			LEFT JOIN directory.activities a ON a.practitioner_id = p.id AND a.removed_at IS NULL
			LEFT JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
			LEFT JOIN directory.places pl ON pl.id = s.place_id
			WHERE p.country = 'BE' AND p.national_id = ${nationalId}
		`;
		return row;
	};

	beforeAll(async () => {
		await sql.unsafe(`
			TRUNCATE directory.etl_runs, directory.invalidation_outbox, directory.geocode_cache,
				directory.suppressions, directory.places RESTART IDENTITY CASCADE
		`);
		await sql`DELETE FROM directory.meta WHERE key = 'be:locator'`;
		expect((await runFrance(frDir())).status).toBe("succeeded");
	});

	afterAll(async () => {
		await sql.end();
	});

	it("imports the places, then every Flemish site and Walloon care home, placed and located", async () => {
		const outcome = await runBelgium(base);
		expect(outcome.status).toBe("succeeded");
		expect(outcome.sourceErrors).toEqual({});
		const [places] = await sql<{ departments: number; communes: number }[]>`
			SELECT count(*) FILTER (WHERE kind = 'department')::integer AS departments,
				count(*) FILTER (WHERE kind = 'commune')::integer AS communes
			FROM directory.places WHERE country = 'BE'
		`;
		expect(places).toEqual({ departments: 11, communes: 20 });
		expect((await snapshot())?.people).toBe(173);

		expect(await place("99910")).toMatchObject({
			slug: "wzc-voorbeeldhof-v99910",
			listing_slug: "woonzorgcentra",
			place_code: "44021",
			department_code: "40000",
			precision: "address",
			commune_label: "Gent",
			address_line: "Voorbeeldstraat 12",
		});
		// A care home in Laeken, recognised by Flanders: in the City of Brussels.
		expect(await place("99908")).toMatchObject({
			place_code: "21004",
			commune_label: "Bruxelles / Brussel",
		});
		// A Walloon home of Bastogne's former municipality: in today's Bastogne, its landline kept.
		expect(await place("182003903")).toMatchObject({ place_code: "82039", phone: "+3261212345" });
		// A home without a point: at its municipality's centre.
		expect((await place("193088904"))?.precision).toBe("city");
		// A mobile number is never kept.
		expect((await place("192094902"))?.phone).toBeNull();
		// Service flats and day centres are not listed.
		const [{ others } = { others: -1 }] = await sql<{ others: number }[]>`
			SELECT count(*)::integer AS others FROM directory.practitioners
			WHERE country = 'BE' AND (last_name LIKE '%(RS)%' OR last_name LIKE '%(CJ)%')
		`;
		expect(others).toBe(0);
	});

	it("never stores a director's, a representative's or an organising body's name or e-mail", async () => {
		const [found] = await sql<{ n: number }[]>`
			SELECT count(*)::integer AS n FROM directory.practitioners p
			LEFT JOIN directory.activities a ON a.practitioner_id = p.id
			LEFT JOIN directory.sites s ON s.id = a.site_id
			WHERE p.country = 'BE' AND (
				p.first_name <> '' OR concat_ws('|', p.last_name, s.name, s.address_line, s.phone)
					ILIKE ANY (${NEVER_READ.map((word) => `%${word}%`)}::text[])
			)
		`;
		expect(found?.n).toBe(0);
	});

	it("changes nothing on a second run over the same files", async () => {
		const before = await snapshot();
		const outcome = await runBelgium(base, { force: true });
		expect(outcome.status).toBe("succeeded");
		expect(await snapshot()).toEqual(before);
		expect((await runBelgium(base)).status).toBe("skipped");
	});

	it("removes a care home after two runs without it, and keeps the other list's pages", async () => {
		const dir = beDir();
		const collection = flemishCollection() as { features: { properties: { LINK2: string } }[] };
		collection.features = collection.features.filter(
			(feature) => !feature.properties.LINK2.endsWith("WVG_VAZG99910"),
		);
		writeFileSync(join(dir, "vazg-zorgvoorzieningen.json"), JSON.stringify(collection));
		const flemishOnly = { sources: "vlaanderen", force: true } as const;
		expect((await runBelgium(dir, flemishOnly)).status).toBe("succeeded");
		expect((await place("99910"))?.status).toBe("active");
		expect((await runBelgium(dir, flemishOnly)).status).toBe("succeeded");
		expect((await place("99910"))?.status).toBe("removed");
		// Wallonia's homes were not read, and stay.
		expect((await place("162063901"))?.status).toBe("active");
		expect((await runBelgium(base, { force: true })).status).toBe("succeeded");
		expect((await place("99910"))?.status).toBe("active");
	});
});
