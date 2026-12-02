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
import {
	flemishCollection,
	INAMI_ALL,
	inamiWorkbook,
	NEVER_READ,
	walloonCsv,
	walloonRecords,
	writeBeFixtures,
} from "../fixtures/generate-be";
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
		// 330 places: a home's site at the home's own address is the home's page (merged); 156 of
		// INAMI's centres have a page of their own.
		expect((await snapshot())?.people).toBe(330);
		expect(outcome.stats.batch).toMatchObject({
			matching: { centres: 159, own: 156, matched: 1, ambiguous: 2 },
			placement: { withoutPoint: 159, unplaced: 1 },
		});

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

	it("gives INAMI's centres a page each at their municipality's centre, and credits it on the place a centre is", async () => {
		expect(await place("89900101")).toMatchObject({
			slug: "maison-medicale-exemple-du-midi-r89900101",
			listing_slug: "wijkgezondheidscentra",
			place_code: "21004",
			precision: "city",
			commune_label: "Bruxelles / Brussel",
			address_line: "Rue de l'Exemple 12 / 3",
		});
		const [indexable] = await sql<{ n: number }[]>`
			SELECT count(*)::integer AS n FROM directory.practitioners
			WHERE country = 'BE' AND id_scheme = 'BE-RIZIV' AND indexable
		`;
		expect(indexable?.n).toBe(156);
		// The centre that is a Flemish home nursing service, the two that are both one care home,
		// the one named after a doctor and the nursing-only one: no page.
		for (const nationalId of ["89900909", "89901010", "89901111", "89900808", "89900707"]) {
			expect(await place(nationalId)).toBeUndefined();
		}
		const credits = await sql<{ source: string; site: string }[]>`
			SELECT a.source, s.source AS site FROM directory.activities a
			JOIN directory.practitioners p ON p.id = a.practitioner_id
			JOIN directory.sites s ON s.id = a.site_id
			WHERE p.country = 'BE' AND p.national_id = '99906' AND a.removed_at IS NULL
			ORDER BY a.source
		`;
		expect(credits).toEqual([
			{ source: "be-inami-mm", site: "be-vazg-zorg" },
			{ source: "be-vazg-zorg", site: "be-vazg-zorg" },
		]);
		expect((await place("99906"))?.listing_slug).toBe("thuisverpleging");
	});

	it("redirects a centre's page to the place it turns out to be, and drops the credit when it no longer is", async () => {
		const dir = beDir();
		const renamed = INAMI_ALL.map((row) =>
			row[0] === "89900909"
				? ([
						row[0],
						row[1],
						"Wijkgezondheidscentrum Voorbeeldzorg",
						row[3],
						row[4],
						row[5],
					] as const)
				: row,
		);
		writeFileSync(join(dir, "inami-maisons-medicales.xlsx"), inamiWorkbook(renamed));
		expect((await runBelgium(dir, { force: true })).status).toBe("succeeded");
		expect((await place("89900909"))?.status).toBe("active");
		const [credit] = await sql<{ n: number }[]>`
			SELECT count(*)::integer AS n FROM directory.activities a
			JOIN directory.practitioners p ON p.id = a.practitioner_id
			WHERE p.national_id = '99906' AND a.source = 'be-inami-mm' AND a.removed_at IS NULL
		`;
		expect(credit?.n).toBe(0);

		const merged = await runBelgium(base, { force: true });
		expect(merged.status).toBe("succeeded");
		const [pointer] = await sql<{ status: string; into: string | null }[]>`
			SELECT p.status, t.national_id AS into FROM directory.practitioners p
			LEFT JOIN directory.practitioners t ON t.id = p.merged_into_id
			WHERE p.country = 'BE' AND p.id_scheme = 'BE-RIZIV' AND p.national_id = '89900909'
		`;
		expect(pointer).toEqual({ status: "removed", into: "99906" });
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

	it("merges a page into its home's when the list makes it the home's site at its address, and redirects it there", async () => {
		const pointer = async (nationalId: string) => {
			const [row] = await sql<{ status: string; indexable: boolean; into: string | null }[]>`
				SELECT p.status, p.indexable, t.national_id AS into
				FROM directory.practitioners p
				LEFT JOIN directory.practitioners t ON t.id = p.merged_into_id
				WHERE p.country = 'BE' AND p.id_scheme = 'BE-AVIQ' AND p.national_id = ${nationalId}
			`;
			return row;
		};
		// An earlier edition listed the site as a home of its own: a page of its own.
		const dir = beDir();
		const records = walloonRecords().map((record) =>
			(record as { spw_id: string }).spw_id === "MR/162063906"
				? { ...record, etat: "OUV", lien_et: null }
				: record,
		);
		writeFileSync(join(dir, "spw-etab-aines.csv"), walloonCsv(records));
		expect((await runBelgium(dir, { force: true })).status).toBe("succeeded");
		expect(await pointer("162063906")).toEqual({ status: "active", indexable: true, into: null });

		// The list now gives it as the Liège home's site at the home's address: removed at once,
		// pointing at the home's page, which stays.
		const merged = await runBelgium(base, { force: true });
		expect(merged.status).toBe("succeeded");
		expect(merged.stats.merged).toEqual({ removed: 1, pointed: 1 });
		expect(await pointer("162063906")).toEqual({
			status: "removed",
			indexable: false,
			into: "162063901",
		});
		expect((await place("162063901"))?.status).toBe("active");
		const [page] = await sql<{ n: number }[]>`
			SELECT count(*)::integer AS n FROM directory.practitioner_pages pg
			JOIN directory.practitioners p ON p.id = pg.practitioner_id
			WHERE p.country = 'BE' AND p.national_id = '162063906'
		`;
		expect(page?.n).toBe(0);
		// A second run changes nothing.
		const again = await runBelgium(base, { force: true });
		expect(again.stats.merged).toEqual({ removed: 0, pointed: 0 });

		// Listed on its own again: its page comes back, without the pointer.
		expect((await runBelgium(dir, { force: true })).status).toBe("succeeded");
		expect(await pointer("162063906")).toEqual({ status: "active", indexable: true, into: null });
		expect((await runBelgium(base, { force: true })).status).toBe("succeeded");
	});
});
