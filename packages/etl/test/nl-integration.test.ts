/**
 * End-to-end Dutch import over the SYNTHETIC fixtures (`fixtures/generate-nl.ts`), next to the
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
	NL_HOSPITALS,
	NL_PHARMACIES,
	NL_PHARMACIST,
	NL_POSTS,
	pharmaciesCsv,
	writeNlFixtures,
} from "../fixtures/generate-nl";
import { buildFrOptions, buildNlOptions } from "../src/config";
import { runFr } from "../src/run-fr";
import { runNl } from "../src/run-nl";

const url = process.env.ETL_TEST_DATABASE_URL;
const FR_FIXTURES = join(import.meta.dirname, "..", "fixtures", "fr");
const FR_PLACE_FILES = [
	"regions.json",
	"departements.json",
	"communes.json",
	"arrondissements.json",
];

const tempDir = (name: string) => mkdtempSync(join(tmpdir(), `apercura-etl-${name}-test-`));

function nlDir(): string {
	const dir = tempDir("nl");
	writeNlFixtures(dir);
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
/**
 * As production runs it: under the import's restricted role (`apercura_etl`, migration 0004), set
 * for the session by the `role` startup parameter, which postgres.js takes from the URL (#343):
 * a write the role may not make (a page's slug) fails here as it would there (#357).
 */
const importRoleEnv = () => {
	const roleUrl = new URL(url ?? "");
	roleUrl.searchParams.set("role", "apercura_etl");
	return { DATABASE_URL_ETL: roleUrl.toString() };
};
const runNetherlands = (dir: string, flags: Record<string, string | true> = {}) =>
	runNl(buildNlOptions(offline(dir, flags), importRoleEnv()), () => {});
const runFrance = (dir: string) => runFr(buildFrOptions(offline(dir, {}), env()), () => {});

describe.skipIf(!url)("etl:nl on synthetic fixtures, next to France", () => {
	const sql = postgres(url ?? "", { max: 1, onnotice: () => {} });
	const base = nlDir();
	// One post is RIVM's hospital at its door (`9904`): it gets no page of its own.
	const listed = NL_PHARMACIES.length + NL_HOSPITALS.length + NL_POSTS.length - 1;

	const snapshot = async () => {
		const [row] = await sql<{ people: number; indexable: number; hash: string }[]>`
			SELECT count(*)::integer AS people, count(*) FILTER (WHERE p.indexable)::integer AS indexable,
				md5(string_agg(p.id || ':' || p.updated_at, ',' ORDER BY p.id)) AS hash
			FROM directory.practitioners p WHERE p.country = 'NL'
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
				postcode: string | null;
				geo_source: string | null;
			}[]
		>`
			SELECT p.slug, p.status, p.listing_slug, pl.code AS place_code,
				pl.department_code, s.geo_precision AS precision, s.commune_label, s.address_line,
				s.postcode, s.geo_source
			FROM directory.practitioners p
			LEFT JOIN directory.activities a ON a.practitioner_id = p.id AND a.removed_at IS NULL
			LEFT JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
			LEFT JOIN directory.places pl ON pl.id = s.place_id
			WHERE p.country = 'NL' AND p.national_id = ${nationalId}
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

	it("imports the places, then every pharmacy site and hospital location, placed and located", async () => {
		// The French import's tags stay queued (no APP_URL here): this run's are looked at alone.
		await sql`TRUNCATE directory.invalidation_outbox`;
		const outcome = await runNetherlands(base);
		expect(outcome.status).toBe("succeeded");
		expect(outcome.sourceErrors).toEqual({});
		const [places] = await sql<{ departments: number; communes: number }[]>`
			SELECT count(*) FILTER (WHERE kind = 'department')::integer AS departments,
				count(*) FILTER (WHERE kind = 'commune')::integer AS communes
			FROM directory.places WHERE country = 'NL'
		`;
		expect(places).toEqual({ departments: 12, communes: 10 });
		expect((await snapshot())?.people).toBe(listed);

		const centrum = await place("990000000001");
		expect(centrum).toMatchObject({
			slug: "voorbeeldapotheek-centrum-a990000000001",
			listing_slug: "apotheek",
			place_code: "0363",
			department_code: "27",
			precision: "address",
			commune_label: "Amsterdam",
			address_line: "Voorbeeldstraat 12",
		});
		// Hellevoetsluis is no municipality: the BAG places it in Voorne aan Zee.
		expect((await place("990000000006"))?.place_code).toBe("1992");
		// An address the BAG does not know: at its postcode's centre.
		expect((await place("990000000012"))?.precision).toBe("street");
		expect((await place("990102"))?.listing_slug).toBe("buitenpolikliniek");
		expect((await place("990101"))?.listing_slug).toBe("ziekenhuis");
		// The Caribbean pharmacy is outside the market.
		expect(await place("990000000099")).toBeUndefined();
	});

	it("gives every GP out-of-hours post a page at its point, but the one another list gives", async () => {
		// Sneek is no municipality: the BAG puts the post's point in Súdwest-Fryslân, and names Sneek.
		expect(await place("9902")).toMatchObject({
			slug: "huisartsenpost-sneek-h9902",
			status: "active",
			listing_slug: "huisartsenpost",
			place_code: "1900",
			department_code: "21",
			precision: "address",
			geo_source: "rivm",
			commune_label: "Sneek",
			address_line: null,
			postcode: null,
		});
		expect((await place("9903"))?.commune_label).toBe("'s-Gravenhage");
		// No BAG address within a kilometre: placed by its town, at the municipality's centre.
		expect(await place("9905")).toMatchObject({ place_code: "0935", precision: "city" });
		// RIVM's hospital at its door: the hospital's page is the post's.
		expect(await place("9904")).toBeUndefined();
		const [listing] = await sql<{ pages: number }[]>`
			SELECT count(*)::integer AS pages FROM directory.landing_pages
			WHERE country = 'NL' AND listing_slug = 'huisartsenpost'
		`;
		expect(listing?.pages).toBeGreaterThan(0);
		const [phones] = await sql<{ n: number }[]>`
			SELECT count(*)::integer AS n FROM directory.sites
			WHERE source = 'nl-rivm-huisartsenposten' AND phone IS NOT NULL
		`;
		expect(phones?.n).toBe(0);
	});

	// #275: a market's first import, of facilities only (no practitioner list), well under the
	// coarse threshold: the home figures, directory index and hubs it fills are expired by the
	// market's own tags, and no other market's.
	it("queues its market's tag and its places' hub tags for the views it fills", async () => {
		const rows = await sql<{ tag: string }[]>`SELECT tag FROM directory.invalidation_outbox`;
		const tags = rows.map((row) => row.tag);
		expect(tags.length).toBeLessThan(20_000);
		expect(tags).toContain("market:nl");
		expect(tags.filter((tag) => tag.startsWith("market:"))).toEqual(["market:nl"]);
		const provinces = await sql<{ id: number }[]>`
			SELECT DISTINCT lp.place_id AS id FROM directory.landing_pages lp
			JOIN directory.places d ON d.id = lp.place_id AND d.kind = 'department'
			WHERE lp.country = 'NL'
		`;
		expect(provinces.length).toBeGreaterThan(0);
		for (const { id } of provinces) expect(tags).toContain(`hub:${id}`);
	});

	it("never stores a pharmacist's name or BIG number", async () => {
		const [found] = await sql<{ n: number }[]>`
			SELECT count(*)::integer AS n FROM directory.practitioners p
			WHERE p.country = 'NL' AND (
				p.last_name ILIKE ${`%${NL_PHARMACIST.surname}%`} OR p.first_name <> ''
				OR p.national_id = ${NL_PHARMACIST.big}
			)
		`;
		expect(found?.n).toBe(0);
	});

	it("names a pharmacy without the company form its register writes (#357)", async () => {
		// `Apotheek Proefhuis B.V.` in the register.
		const [pharmacy] = await sql<{ last_name: string; slug: string }[]>`
			SELECT last_name, slug FROM directory.practitioners
			WHERE country = 'NL' AND national_id = '990000000003'
		`;
		expect(pharmacy).toEqual({
			last_name: "Apotheek Proefhuis",
			slug: "apotheek-proefhuis-a990000000003",
		});
	});

	it("changes nothing on a second run over the same files", async () => {
		const before = await snapshot();
		const outcome = await runNetherlands(base, { force: true });
		expect(outcome.status).toBe("succeeded");
		expect(await snapshot()).toEqual(before);
		expect((await runNetherlands(base)).status).toBe("skipped");
	});

	it("matches the posts against the stored places of the lists a run leaves out", async () => {
		const before = await snapshot();
		const sources = "huisartsenposten";
		// The posts alone: the one at its municipality's centre is a fifth of the run's places, so
		// the points breaker blocks the run until it is approved.
		const blocked = await runNetherlands(base, { force: true, sources });
		expect(blocked.status).toBe("blocked");
		expect(blocked.guards.filter((check) => !check.ok).map((check) => check.name)).toEqual([
			"nl.points",
		]);
		const outcome = await runNetherlands(base, { sources, approve: String(blocked.runId) });
		expect(outcome.status).toBe("succeeded");
		expect(outcome.stats.batch).toMatchObject({
			matching: { matched: 1, ambiguous: 0, pairs: [{ post: "h9904", place: "z990201" }] },
		});
		expect(await snapshot()).toEqual(before);
	});

	it("removes a pharmacy after two runs without it", async () => {
		const dir = nlDir();
		writeFileSync(
			join(dir, "apothekersregister.csv"),
			pharmaciesCsv(NL_PHARMACIES.filter((row) => row.establishment !== "990000000011")),
		);
		expect((await runNetherlands(dir, { force: true })).status).toBe("succeeded");
		expect((await place("990000000011"))?.status).toBe("active");
		expect((await runNetherlands(dir, { force: true })).status).toBe("succeeded");
		expect((await place("990000000011"))?.status).toBe("removed");
		expect((await runNetherlands(base, { force: true })).status).toBe("succeeded");
		expect((await place("990000000011"))?.status).toBe("active");
	});
});
