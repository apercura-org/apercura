/**
 * End-to-end Slovak import over the SYNTHETIC fixtures (`fixtures/generate-sk.ts`), next to the
 * French one, against a real PostgreSQL + PostGIS database with the migrations applied.
 *
 * Opt-in and DESTRUCTIVE for the directory tables: it only runs when ETL_TEST_DATABASE_URL is
 * set (CI sets it to a throwaway service container).
 */
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { writeFixtures } from "../fixtures/generate";
import { generateSkFixtures } from "../fixtures/generate-sk";
import { buildFrOptions, buildSkOptions } from "../src/config";
import { runFr } from "../src/run-fr";
import { runSk } from "../src/run-sk";

const url = process.env.ETL_TEST_DATABASE_URL;
const FR_FIXTURES = join(import.meta.dirname, "..", "fixtures", "fr");
const FR_PLACE_FILES = [
	"regions.json",
	"departements.json",
	"communes.json",
	"arrondissements.json",
];

const tempDir = (name: string) => mkdtempSync(join(tmpdir(), `apercura-etl-${name}-test-`));

type Feature = { attributes: Record<string, unknown> };

/** The fixtures, with a layer's features changed by `edit` and its item's licence replaced. */
function skDir(
	edit: Partial<Record<string, (features: Feature[]) => Feature[]>> = {},
	licences: Partial<Record<string, string>> = {},
): string {
	const dir = tempDir("sk");
	generateSkFixtures(dir);
	for (const [layer, change] of Object.entries(edit)) {
		if (!change) continue;
		const file = join(dir, `sk-${layer}.json`);
		const { features } = JSON.parse(readFileSync(file, "utf8")) as { features: Feature[] };
		writeFileSync(file, JSON.stringify({ features: change(features) }));
	}
	for (const [layer, licence] of Object.entries(licences)) {
		writeFileSync(join(dir, `sk-${layer}.item.json`), JSON.stringify({ licenseInfo: licence }));
	}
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
const runSlovakia = (dir: string, flags: Record<string, string | true> = {}) =>
	runSk(buildSkOptions(flagsOf(dir, flags), env()), () => {});
const runFrance = (dir: string, flags: Record<string, string | true> = {}) =>
	runFr(buildFrOptions(flagsOf(dir, flags), env()), () => {});

/** The fixtures' pages: 1,010 facility rows less an ambulance base, a closed practice and a second
 * row of one practice; 85 + 75 pharmacies; 590 Trnava rows less the closed sampling point. */
const PAGES = 1_007 + 85 + 589 + 75;

describe.skipIf(!url)("etl:sk on synthetic fixtures, next to France", () => {
	const sql = postgres(url ?? "", { max: 1, onnotice: () => {} });
	const base = skDir();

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
	const page = async (where: string) => {
		const [row] = await sql.unsafe<
			{
				id_scheme: string;
				national_id: string;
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
				activity_source: string | null;
			}[]
		>(`
			SELECT p.id_scheme, p.national_id, p.slug, p.last_name, p.first_name, p.profession_code,
				p.listing_slug, p.status, p.missing_runs, pl.code AS place_code,
				s.geo_precision AS precision, s.address_line, s.postcode, s.phone, s.commune_label,
				a.source AS activity_source
			FROM directory.practitioners p
			LEFT JOIN directory.activities a ON a.practitioner_id = p.id AND a.removed_at IS NULL
			LEFT JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
			LEFT JOIN directory.places pl ON pl.id = s.place_id
			WHERE p.country = 'SK' AND ${where}
		`);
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

	it("imports places, facilities and pharmacies of both regions without touching France", async () => {
		const france = await snapshot("FR");
		const outcome = await runSlovakia(base);
		expect(outcome.status).toBe("succeeded");
		expect(outcome.sourceErrors).toEqual({});
		const totals = outcome.stats.totals as Record<string, unknown>;
		expect(totals.facilities).toBe(PAGES);
		expect(totals.indexable).toBe(PAGES);
		expect(outcome.stats.batch).toMatchObject({
			placement: { byPostcode: 0, unplaced: 0, outsideRegion: 0 },
		});
		const sources = outcome.stats.sources as Record<string, { listDate: string; licence: string }>;
		expect(sources["ttsk-zariadenia"]).toMatchObject({
			listDate: "2023-08-03",
			licence: "Creative Commons Attribution 4.0 International (CC BY 4.0), eVUC",
		});
		expect(sources["bbsk-zariadenia"]).toMatchObject({ listDate: "2026-11-24", licence: "CC BY" });
		expect(await snapshot("FR")).toEqual(france);
		expect(await count("directory.places WHERE country = 'SK' AND kind = 'region'")).toBe(8);
		expect(await count("directory.places WHERE country = 'SK' AND kind = 'department'")).toBe(14);
		expect(await count("directory.places WHERE country = 'SK' AND kind = 'commune'")).toBe(16);
		// Every region's places, those of the six not covered too: a search there finds its place.
		expect(
			await count(
				"directory.places WHERE country = 'SK' AND kind = 'commune' AND region_code = 'SK042'",
			),
		).toBe(1);
		// Nothing of a name or a street is kept in the run's stats.
		expect(
			await count("directory.etl_runs WHERE source = 'sk' AND stats::text ~ 'Príklad|Vzor'"),
		).toBe(0);
		// The layers are dated by their last edit, the places by the day they were read.
		const [run] = await sql<{ files: Record<string, { lastModified: string }> }[]>`
			SELECT files FROM directory.etl_runs WHERE source = 'sk' AND status = 'succeeded'
			ORDER BY id DESC LIMIT 1
		`;
		expect(run?.files["sk-ttsk-lekarne"]?.lastModified).toBe("2024-12-16T11:23:00.000Z");
		expect(run?.files["sk-geonames"]?.lastModified).toBe("2026-11-30");
	});

	it("keeps a facility's name as the register gives it, under its kind, at the layer's point", async () => {
		expect(await page("p.last_name LIKE '%MUDr. Ján Príklad%'")).toMatchObject({
			id_scheme: "SK-BBSK",
			first_name: "",
			last_name: "Všeobecná ambulancia pre dospelých, MUDr. Ján Príklad, Zvolen, (Vzor Med s.r.o.)",
			profession_code: "SK_GP",
			listing_slug: "vseobecni-lekari-pre-dospelych",
			place_code: "518158",
			precision: "address",
			address_line: "Príkladová 12/3",
			postcode: "960 01",
			commune_label: "Zvolen",
			phone: "+421455550101",
			activity_source: "sk-bbsk-zariadenia",
		});
		expect(await page("p.id_scheme = 'SK-TTSK-LEK' AND p.national_id = '99501'")).toMatchObject({
			slug: "lekaren-priklad-1-tl99501",
			profession_code: "SK_PHARMACY",
			listing_slug: "lekarne",
			place_code: "506745",
		});
		// A facility without the layer's point is at its municipality's (no map pin).
		expect(await page("p.last_name LIKE 'Poliklinika Vzor%'")).toMatchObject({
			profession_code: "SK_POLYCLINIC",
			precision: "city",
			place_code: "518263",
		});
		// Never a person's field: no mobile number, no professional representative, no e-mail.
		expect(await count("directory.sites WHERE source = 'sk-evuc' AND phone LIKE '+4219%'")).toBe(0);
		expect(
			await count(
				"directory.practitioner_pages WHERE country = 'SK' AND payload::text ~ 'Mária Vzorová|Peter Vzor|example.org'",
			),
		).toBe(0);
		// Left out: the ambulance base and the closed practices.
		expect(
			await count(
				"directory.practitioners WHERE country = 'SK' AND last_name ~ 'rýchlej zdravotnej|Vzor Neuro|Mobilné odberové'",
			),
		).toBe(0);
	});

	it("skips unchanged layers, and changes nothing when forced over the same ones", async () => {
		const before = await snapshot("SK");
		expect((await runSlovakia(base)).status).toBe("skipped");
		expect((await runSlovakia(base, { force: true })).status).toBe("succeeded");
		expect(await snapshot("SK")).toEqual(before);
	});

	it("leaves out a layer whose item no longer names an open licence, and keeps its pages", async () => {
		const pharmacies = await count(
			"directory.practitioners WHERE country = 'SK' AND id_scheme = 'SK-BBSK-LEK' AND status = 'active'",
		);
		const outcome = await runSlovakia(skDir({}, { "bbsk-lekarne": "<p>CC BY-NC</p>" }), {
			force: true,
		});
		expect(outcome.status).toBe("succeeded");
		expect(outcome.sourceErrors["bbsk-lekarne"]).toMatch(/licence changed/);
		expect(
			await count(
				"directory.practitioners WHERE country = 'SK' AND id_scheme = 'SK-BBSK-LEK' AND status = 'active' AND missing_runs = 0",
			),
		).toBe(pharmacies);
	});

	it("removes a facility missing from two runs in a row", async () => {
		const without = skDir({
			"ttsk-lekarne": (features) =>
				features.filter((feature) => feature.attributes.F_ID_lekárne_ !== 99502),
		});
		expect((await runSlovakia(without, { force: true })).status).toBe("succeeded");
		const where = "p.id_scheme = 'SK-TTSK-LEK' AND p.national_id = '99502'";
		expect(await page(where)).toMatchObject({ status: "active", missing_runs: 1 });
		expect((await runSlovakia(without, { force: true })).status).toBe("succeeded");
		expect(await page(where)).toMatchObject({ status: "removed" });
		// Back in the layer: back on its page.
		expect((await runSlovakia(base, { force: true })).status).toBe("succeeded");
		expect(await page(where)).toMatchObject({ status: "active", missing_runs: 0 });
	});

	it("keeps a suppressed facility out", async () => {
		await sql`
			INSERT INTO directory.suppressions (country, id_scheme, national_id, reason)
			VALUES ('SK', 'SK-TTSK', '990001', 'test objection')
		`;
		expect((await runSlovakia(base, { force: true })).status).toBe("succeeded");
		expect(await page("p.id_scheme = 'SK-TTSK' AND p.national_id = '990001'")).toBeUndefined();
	});

	it("blocks a layer that lost a fifth of its facilities", async () => {
		const outcome = await runSlovakia(
			skDir({ "ttsk-zariadenia": (features) => features.slice(0, 520) }),
			{ force: true },
		);
		expect(outcome.status).toBe("blocked");
		expect(outcome.guards.find((check) => check.name === "ttsk-zariadenia.people")?.ok).toBe(false);
	});
});
