/**
 * End-to-end Croatian import over the SYNTHETIC fixtures (`fixtures/generate-hr.ts`), next to the
 * French ones, against a real PostgreSQL + PostGIS database with the migrations applied.
 *
 * Opt-in and DESTRUCTIVE for the directory tables: it only runs when ETL_TEST_DATABASE_URL is
 * set (CI sets it to a throwaway service container).
 */
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { writeFixtures } from "../fixtures/generate";
import {
	type HrFixtureOptions,
	type HrInstitutionFixtureOptions,
	writeHrFixtures,
} from "../fixtures/generate-hr";
import { buildFrOptions, buildHrOptions } from "../src/config";
import { runFr } from "../src/run-fr";
import { runHr } from "../src/run-hr";

const url = process.env.ETL_TEST_DATABASE_URL;
const FR_FIXTURES = join(import.meta.dirname, "..", "fixtures", "fr");
const FR_PLACE_FILES = [
	"regions.json",
	"departements.json",
	"communes.json",
	"arrondissements.json",
];

const tempDir = (name: string) => mkdtempSync(join(tmpdir(), `apercura-etl-${name}-test-`));

function hrDir(
	options: HrFixtureOptions = {},
	institutions: HrInstitutionFixtureOptions = {},
): string {
	const dir = tempDir("hr");
	writeHrFixtures(dir, options, institutions);
	return dir;
}

function frDir(): string {
	const dir = tempDir("fr");
	writeFixtures(dir);
	for (const name of FR_PLACE_FILES) copyFileSync(join(FR_FIXTURES, name), join(dir, name));
	return dir;
}

const offline = (dir: string, flags: Record<string, string | true>) =>
	new Map<string, string | true>([
		["source-dir", dir],
		["offline", true],
		...Object.entries(flags),
	]);

const env = () => ({ DATABASE_URL_ETL: url });
/**
 * As production runs it: under the import's restricted role (`apercura_etl`, migration 0004), set
 * for the session by the `role` startup parameter, which postgres.js takes from the URL (#343):
 * a write the role may not make (a page's slug) fails here as it would there (#350).
 */
const importRoleEnv = () => {
	const roleUrl = new URL(url ?? "");
	roleUrl.searchParams.set("role", "apercura_etl");
	return { DATABASE_URL_ETL: roleUrl.toString() };
};
const runCroatia = (dir: string, flags: Record<string, string | true> = {}) =>
	runHr(buildHrOptions(offline(dir, flags), importRoleEnv()), () => {});
const runFrance = (dir: string, flags: Record<string, string | true> = {}) =>
	runFr(buildFrOptions(offline(dir, flags), env()), () => {});

describe.skipIf(!url)("etl:hr on synthetic fixtures, next to France", () => {
	const sql = postgres(url ?? "", { max: 1, onnotice: () => {} });
	const dirs: string[] = [];
	const dir = (options: HrFixtureOptions = {}, institutions: HrInstitutionFixtureOptions = {}) => {
		const made = hrDir(options, institutions);
		dirs.push(made);
		return made;
	};
	const base = dir();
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
	const doctor = async (id: string) => {
		const [row] = await sql<
			{
				slug: string;
				first_name: string;
				last_name: string;
				profession_code: string;
				listing_slug: string;
				status: string;
				indexable: boolean;
				missing_runs: number;
			}[]
		>`
			SELECT slug, first_name, last_name, profession_code, listing_slug, status, indexable,
				missing_runs
			FROM directory.practitioners WHERE country = 'HR' AND id_scheme = 'HR-HZZO' AND national_id = ${id}
		`;
		return row;
	};
	const institution = async (scheme: string, id: string) => {
		const [row] = await sql<
			{
				slug: string;
				first_name: string;
				last_name: string;
				profession_code: string;
				listing_slug: string;
				status: string;
				indexable: boolean;
				missing_runs: number;
			}[]
		>`
			SELECT slug, first_name, last_name, profession_code, listing_slug, status, indexable,
				missing_runs
			FROM directory.practitioners WHERE country = 'HR' AND id_scheme = ${scheme} AND national_id = ${id}
		`;
		return row;
	};
	const page = async (id: string) => {
		const [row] = await sql<{ payload: Record<string, unknown> }[]>`
			SELECT pg.payload FROM directory.practitioner_pages pg
			JOIN directory.practitioners p ON p.id = pg.practitioner_id
			WHERE p.country = 'HR' AND p.national_id = ${id}
		`;
		return row?.payload as
			| {
					activities: {
						source: string;
						sectorCode: string | null;
						site: {
							name: string;
							addressLine: string | null;
							postcode: string | null;
							locality: string;
							placeName: string;
						};
					}[];
			  }
			| undefined;
	};

	beforeAll(async () => {
		await sql.unsafe(`
			TRUNCATE directory.etl_runs, directory.invalidation_outbox, directory.geocode_cache,
				directory.suppressions, directory.places RESTART IDENTITY CASCADE
		`);
		await sql`DELETE FROM directory.meta WHERE key = 'hr:locator'`;
		expect((await runFrance(frDir())).status).toBe("succeeded");
	});

	afterAll(async () => {
		await sql.end();
		for (const made of dirs) rmSync(made, { recursive: true, force: true });
	});

	it("imports the places, the locator and the nine lists without touching France", async () => {
		const france = await snapshot("FR");
		const outcome = await runCroatia(base);
		expect(outcome.status).toBe("succeeded");
		expect(outcome.sourceErrors).toEqual({});
		const totals = outcome.stats.totals as Record<string, unknown>;
		expect(totals.sites).toBe(869);
		expect(totals.placed).toBe(869);
		expect(totals.located).toBe(869);
		expect(totals.byProfession).toEqual({
			HR_FAMILY_DOCTOR: 723,
			HR_PAEDIATRICIAN: 102,
			HR_GYNAECOLOGIST: 101,
			HR_DENTIST: 682,
			HR_POLYCLINIC: 121,
			HR_SPECIALIST_PRACTICE: 121,
			HR_HEALTH_CENTRE: 1,
			HR_PUBLIC_HEALTH_INSTITUTE: 1,
			HR_HOME_PHYSIOTHERAPY: 2,
			HR_HOME_NURSING: 112,
			HR_LABORATORY: 47,
			HR_PHARMACY: 428,
			HR_PHARMACY_DEPOT: 1,
			HR_HOSPITAL: 25,
		});
		// The team without a named doctor is no page.
		expect((outcome.stats.sources as Record<string, { skipped: object }>).opca?.skipped).toEqual({
			"team without a named doctor": 1,
		});
		expect(await doctor("5559901")).toBeUndefined();
		expect(await snapshot("FR")).toEqual(france);
		expect(await count("directory.places WHERE country = 'HR' AND kind = 'department'")).toBe(21);
		expect(await count("directory.places WHERE country = 'HR' AND kind = 'commune'")).toBe(25);
		expect(await count("directory.meta WHERE key = 'hr:locator'")).toBe(1);
		// The City of Zagreb is found as "Zagreb", a village in its municipality.
		expect(
			await count(
				"directory.place_names n JOIN directory.places p ON p.id = n.place_id WHERE n.country = 'HR' AND n.name = 'Zagreb' AND p.kind = 'department' AND p.code = '21'",
			),
		).toBe(1);
		expect(
			await count(
				"directory.place_names n JOIN directory.places p ON p.id = n.place_id WHERE n.country = 'HR' AND n.name = 'Veliki Zdenci' AND p.code = '3199514'",
			),
		).toBe(1);
		const [run] = await sql<{ files: Record<string, { lastModified: string }> }[]>`
			SELECT files FROM directory.etl_runs WHERE source = 'hr' ORDER BY id DESC LIMIT 1
		`;
		expect(run?.files["hr-hzzo-opca"]?.lastModified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		expect(run?.files["hr-geonames"]?.lastModified).toBe("2026-11-20");
		// Zagreb's streets were read with the places: their sources are dated by the same day.
		expect(run?.files["hr-dgu-adrese"]?.lastModified).toBe("2026-11-20");
		expect(run?.files["hr-zagreb-cetvrti"]?.lastModified).toBe("2026-11-20");
		const croatia = await snapshot("HR");
		expect((await runFrance(frDir(), { force: true })).status).toBe("succeeded");
		expect(await snapshot("HR")).toEqual(croatia);
	});

	it("names each doctor and places each practice at its settlement", async () => {
		expect(await doctor("5550003")).toMatchObject({
			slug: "marija-ogledni-primjernic-hr5550003",
			first_name: "Marija",
			last_name: "Ogledni-Primjernić",
			profession_code: "HR_FAMILY_DOCTOR",
			listing_slug: "obiteljska-medicina",
			indexable: true,
		});
		// A code with a leading zero keeps it.
		expect((await doctor("0555008"))?.slug).toBe("nikolina-ogledic-hr0555008");
		const villager = await page("5550002");
		expect(villager?.activities.map((a) => [a.sectorCode, a.source])).toEqual([
			["opca", "hr-hzzo-opca"],
		]);
		// A village of Grubišno Polje: the address says the village, the place is the town. Its
		// post office is its own, as the register's addresses give it, never the head office
		// GeoNames' postal file gives it (43290, Grubišno Polje's), #350.
		expect(villager?.activities[0]?.site).toMatchObject({
			name: "Privatna ordinacija dr. Ana Uzorak",
			addressLine: null,
			postcode: "43293",
			locality: "Veliki Zdenci",
			placeName: "Grubišno Polje",
		});
		expect((await page("5550001"))?.activities[0]?.site).toMatchObject({
			// `O.DZ Primjer lok.Bjelovar-om.`, written as the health centre and its location.
			name: "Dom zdravlja Primjer, Bjelovar",
			addressLine: "Primjerna ulica 8",
			postcode: "43000",
			locality: "Bjelovar",
		});
		// Zagreb has several post offices: no postcode is guessed; the district is the place.
		expect((await page("5550006"))?.activities[0]?.site).toMatchObject({
			postcode: null,
			locality: "Zagreb",
			placeName: "Trešnjevka - sjever",
		});
		expect((await page("5550004"))?.activities[0]?.site?.placeName).toBe("Umag");
		// Nothing the page does not need: no phone, no e-mail, never the building.
		expect(
			await count(
				"directory.sites WHERE source = 'hr-hzzo' AND (phone IS NOT NULL OR email IS NOT NULL OR geo_precision <> 'city')",
			),
		).toBe(0);
		expect(
			await count(
				"directory.practitioner_pages WHERE country = 'FR' AND payload::text LIKE '%\"locality\"%'",
			),
		).toBe(0);
	});

	it("makes each institution one page, with a site per location and its activities", async () => {
		const polyclinic = await institution("HR-HZZO-SKZZ", "555100001");
		expect(polyclinic).toMatchObject({
			slug: "poliklinika-primjer-hrs555100001",
			first_name: "",
			last_name: "Poliklinika Primjer",
			profession_code: "HR_POLYCLINIC",
			listing_slug: "specijalisticka-zastita",
			status: "active",
			indexable: true,
		});
		const payload = (await page("555100001")) as
			| (Awaited<ReturnType<typeof page>> & {
					qualifications: { source: string; code: string; label: string }[];
			  })
			| undefined;
		expect(
			payload?.activities
				.map((activity) => [activity.source, activity.site.locality, activity.site.addressLine])
				.sort(),
		).toEqual([
			["hr-hzzo-skzz", "Rijeka", "Ogledni put 5"],
			["hr-hzzo-skzz", "Split", "Ogledna obala 3"],
		]);
		expect(payload?.activities[0]?.site.name).toBeNull();
		expect(payload?.qualifications.map((item) => [item.source, item.label])).toEqual([
			["hr-hzzo-djelatnost", "oftalmologija"],
			["hr-hzzo-djelatnost", "radiologija"],
		]);
		// One kind per list, each under its scheme and its letter.
		expect(await institution("HR-HZZO-FIZIO", "555100006")).toMatchObject({
			slug: "ustanova-za-zdravstvenu-njegu-u-kuci-primjer-hrf555100006",
			listing_slug: "fizikalna-terapija-u-kuci",
		});
		expect(await institution("HR-HZZO-NJEGA", "555200001")).toMatchObject({
			slug: "z-nj-uzorak-ana-hrn555200001",
			listing_slug: "zdravstvena-njega-u-kuci",
		});
		expect(await institution("HR-HZZO-LAB", "555300002")).toMatchObject({
			slug: "med-lab-uzorak-petra-hrl555300002",
			listing_slug: "laboratoriji",
		});
		// A row of several towns whose addresses cannot be told apart makes no page.
		expect(await institution("HR-HZZO-SKZZ", "555100004")).toBeUndefined();
		const [run] = await sql<{ stats: { sources: Record<string, { quarantined: number }> } }[]>`
			SELECT stats FROM directory.etl_runs WHERE source = 'hr' AND status = 'succeeded'
			ORDER BY id DESC LIMIT 1
		`;
		expect(run?.stats.sources.skzz?.quarantined).toBe(2);
		const [listed] = await sql<{ indexable: boolean }[]>`
			SELECT lp.indexable FROM directory.landing_pages lp
			JOIN directory.places p ON p.id = lp.place_id
			WHERE lp.listing_slug = 'specijalisticka-zastita' AND p.country = 'HR'
				AND p.kind = 'department' AND p.code = '17'
		`;
		expect(listed?.indexable).toBe(true);
	});

	it("reads the pharmacies and hospitals of HZZO's .xls files, each a page at its address", async () => {
		const [pharmacy] = await sql<{ slug: string; listing_slug: string; profession_code: string }[]>`
			SELECT slug, listing_slug, profession_code FROM directory.practitioners
			WHERE country = 'HR' AND id_scheme = 'HR-HZZO-LJEK' AND last_name = 'Ljekarna Petra Uzorak'
		`;
		expect(pharmacy).toMatchObject({ listing_slug: "ljekarne", profession_code: "HR_PHARMACY" });
		expect(pharmacy?.slug).toMatch(/^ljekarna-petra-uzorak-hrp[0-9a-f]{10}$/);
		const [hospital] = await sql<{ national_id: string; listing_slug: string }[]>`
			SELECT national_id, listing_slug FROM directory.practitioners
			WHERE country = 'HR' AND id_scheme = 'HR-HZZO-BOL' AND last_name = 'Specijalna bolnica Primjer'
		`;
		expect(hospital?.listing_slug).toBe("bolnice");
		const site = (await page(hospital?.national_id ?? ""))?.activities[0]?.site;
		// The directory writes only "Grad Zagreb": the district of its street, by the register.
		expect(site).toMatchObject({
			addressLine: "Uzorna cesta 3",
			postcode: "10000",
			locality: "Zagreb",
			placeName: "Novi Zagreb - zapad",
		});
		// An institution's seat beside its pharmacy is no page of its own; each of its pharmacies
		// and its depot is named by its street, its health centre in full (#350).
		const names = await sql<{ last_name: string }[]>`
			SELECT last_name FROM directory.practitioners
			WHERE country = 'HR' AND id_scheme = 'HR-HZZO-LJEK'
				AND (last_name LIKE 'Ljekarna Primjer%' OR last_name LIKE 'Ljekarna Ogledna%'
					OR last_name LIKE '%Primjer' AND last_name NOT LIKE 'Ljekarna%')
			ORDER BY last_name
		`;
		expect(names.map((row) => row.last_name)).toEqual([
			"Dom zdravlja Primjer",
			"Ljekarna Ogledna, Avenija Velika Gorica",
			"Ljekarna Ogledna, Nepoznata ulica",
			"Ljekarna Ogledna, Primjerna ulica 14",
			"Ljekarna Ogledna, Primjerna ulica 3",
			"Ljekarna Primjer, Ogledna ulica",
			"Ljekarna Primjer, Primjerna ulica",
			"Ljekarna Primjer, Uzorna ulica",
		]);
	});

	it("renames a page without moving it, under the import's role (#350)", async () => {
		// A page made before #350, named and slugged as the list wrote it: the rename keeps its slug,
		// which the import's role may not write.
		const [before] = await sql<{ id: number; slug: string }[]>`
			UPDATE directory.practitioners
			SET last_name = 'Ljekarna Petra Uzorak, mag. pharm.',
				slug = replace(slug, 'ljekarna-petra-uzorak-', 'ljekarna-petra-uzorak-mag-pharm-'),
				source_hash = NULL
			WHERE country = 'HR' AND id_scheme = 'HR-HZZO-LJEK' AND last_name = 'Ljekarna Petra Uzorak'
			RETURNING id, slug
		`;
		expect(before?.slug).toMatch(/^ljekarna-petra-uzorak-mag-pharm-hrp[0-9a-f]{10}$/);
		expect((await runCroatia(base, { force: true })).status).toBe("succeeded");
		const [after] = await sql<{ slug: string; last_name: string }[]>`
			SELECT slug, last_name FROM directory.practitioners WHERE id = ${before?.id ?? 0}
		`;
		expect(after).toEqual({ slug: before?.slug, last_name: "Ljekarna Petra Uzorak" });
	});

	it("places Zagreb's pharmacies in the district of their street, else in the city", async () => {
		const sites = await sql<
			{ address_line: string; postcode: string | null; kind: string; code: string }[]
		>`
			SELECT s.address_line, s.postcode, pl.kind, pl.code
			FROM directory.practitioners p
			JOIN directory.activities a ON a.practitioner_id = p.id AND a.removed_at IS NULL
			JOIN directory.sites s ON s.id = a.site_id
			JOIN directory.places pl ON pl.id = s.place_id
			WHERE p.country = 'HR' AND p.last_name LIKE 'Ljekarna Ogledna, %'
			ORDER BY s.address_line
		`;
		expect(sites).toEqual([
			// A Zagreb street the list gave its town's name: in Zagreb, without that town's post office.
			{ address_line: "Avenija Velika Gorica 5", postcode: null, kind: "commune", code: "8531826" },
			// A street the register does not know: the City of Zagreb, never a district by default.
			{ address_line: "Nepoznata ulica 1", postcode: "10000", kind: "department", code: "21" },
			{ address_line: "Primjerna ulica 14", postcode: "10000", kind: "commune", code: "8531826" },
			{ address_line: "Primjerna ulica 3", postcode: "10000", kind: "commune", code: "8531816" },
		]);
		// Placed in the city as a whole, the pharmacy is listed on the City of Zagreb's page.
		const [listed] = await sql<{ practitioner_count: number }[]>`
			SELECT lp.practitioner_count FROM directory.landing_pages lp
			JOIN directory.places p ON p.id = lp.place_id
			WHERE lp.listing_slug = 'ljekarne' AND p.country = 'HR' AND p.kind = 'department'
				AND p.code = '21'
		`;
		expect(listed?.practitioner_count).toBe(5);
		expect(
			await count(
				"directory.practitioners WHERE country = 'HR' AND last_name LIKE 'Ljekarna Ogledna, %' AND indexable",
			),
		).toBe(4);
	});

	it("lists Croatia by county and town", async () => {
		const listing = async (slug: string, kind: string, code: string) => {
			const [row] = await sql<{ indexable: boolean }[]>`
				SELECT lp.indexable FROM directory.landing_pages lp
				JOIN directory.places p ON p.id = lp.place_id
				WHERE lp.listing_slug = ${slug} AND p.country = 'HR' AND p.kind = ${kind} AND p.code = ${code}
			`;
			return row;
		};
		expect((await listing("obiteljska-medicina", "department", "7"))?.indexable).toBe(true);
		expect((await listing("obiteljska-medicina", "commune", "3203981"))?.indexable).toBe(true);
		expect(await count("directory.search_docs WHERE country = 'HR'")).toBe(
			await count("directory.practitioners WHERE country = 'HR' AND status = 'active'"),
		);
	});

	it("skips unchanged lists, and a forced rerun changes nothing", async () => {
		expect((await runCroatia(base)).status).toBe("skipped");
		const before = await snapshot("HR");
		const forced = await runCroatia(base, { force: true });
		expect(forced.status).toBe("succeeded");
		expect(forced.stats.practitioners).toEqual({ inserted: 0, updated: 0 });
		expect(forced.stats.sites).toEqual({ inserted: 0, updated: 0 });
		expect(await snapshot("HR")).toEqual(before);
		expect((await runCroatia(base, { "dry-run": true })).status).toBe("dry_run");
		expect(await snapshot("HR")).toEqual(before);
	});

	it("keeps a list left out as it was", async () => {
		const without = dir();
		rmSync(join(without, "hzzo-dent.xlsx"));
		const outcome = await runCroatia(without);
		expect(outcome.status).toBe("succeeded");
		expect(Object.keys(outcome.sourceErrors)).toEqual(["dent"]);
		expect(await doctor("5550007")).toMatchObject({ status: "active", missing_runs: 0 });
		const off = await runCroatia(base, { sources: "opca,ped,gin", force: true });
		expect(off.sourceErrors).toEqual({});
		expect(await doctor("5550007")).toMatchObject({ status: "active", missing_runs: 0 });
	});

	it("removes a doctor missing from their list twice, and honours an objection at once", async () => {
		const gone = dir({ without: ["5550006"] });
		expect((await runCroatia(gone, { force: true })).status).toBe("succeeded");
		expect(await doctor("5550006")).toMatchObject({ status: "active", missing_runs: 1 });
		expect((await runCroatia(gone, { force: true })).status).toBe("succeeded");
		expect(await doctor("5550006")).toMatchObject({ status: "removed", indexable: false });
		expect(await page("5550006")).toBeUndefined();

		await sql`
			INSERT INTO directory.suppressions (country, id_scheme, national_id, reason)
			VALUES ('HR', 'HR-HZZO', '5550005', 'objection')
		`;
		expect((await runCroatia(base, { force: true })).status).toBe("succeeded");
		expect(await page("5550005")).toBeUndefined();
		expect(
			await count(
				"directory.practitioners WHERE country = 'HR' AND national_id = '5550005' AND indexable",
			),
		).toBe(0);
	});

	it("keeps an institution's list left out, removes an institution missing twice and honours an objection", async () => {
		const off = await runCroatia(base, { sources: "opca,ped,gin,dent", force: true });
		expect(off.sourceErrors).toEqual({});
		expect(await institution("HR-HZZO-LAB", "555300002")).toMatchObject({
			status: "active",
			missing_runs: 0,
		});
		const gone = dir({}, { without: ["555300002"] });
		expect((await runCroatia(gone, { force: true })).status).toBe("succeeded");
		expect(await institution("HR-HZZO-LAB", "555300002")).toMatchObject({ missing_runs: 1 });
		expect((await runCroatia(gone, { force: true })).status).toBe("succeeded");
		expect(await institution("HR-HZZO-LAB", "555300002")).toMatchObject({
			status: "removed",
			indexable: false,
		});
		expect(await page("555300002")).toBeUndefined();

		// A private practice named after its nurse objects: the page goes under its own scheme, and
		// a doctor's or another list's code of the same digits is not touched.
		await sql`
			INSERT INTO directory.suppressions (country, id_scheme, national_id, reason)
			VALUES ('HR', 'HR-HZZO-NJEGA', '555200001', 'objection')
		`;
		expect((await runCroatia(base, { force: true })).status).toBe("succeeded");
		expect(await page("555200001")).toBeUndefined();
		expect(
			await count(
				"directory.practitioners WHERE country = 'HR' AND id_scheme = 'HR-HZZO-NJEGA' AND national_id = '555200001' AND indexable",
			),
		).toBe(0);
		expect(await institution("HR-HZZO-NJEGA", "555200002")).toMatchObject({ status: "active" });
	});
});
