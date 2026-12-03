/**
 * End-to-end UK import over the SYNTHETIC fixtures (`fixtures/generate-gb.ts`), next to the
 * French and Austrian ones, against a real PostgreSQL + PostGIS database with the migrations
 * applied.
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
import { writeAtFixtures } from "../fixtures/generate-at";
import { GB_PRACTICES, type GbFixtureSet, writeGbFixtures } from "../fixtures/generate-gb";
import { buildAtOptions, buildFrOptions, buildGbOptions } from "../src/config";
import { runAt } from "../src/run-at";
import { runFr } from "../src/run-fr";
import { runGb } from "../src/run-gb";

const url = process.env.ETL_TEST_DATABASE_URL;
const FR_FIXTURES = join(import.meta.dirname, "..", "fixtures", "fr");
const FR_PLACE_FILES = [
	"regions.json",
	"departements.json",
	"communes.json",
	"arrondissements.json",
];

function gbDir(set: GbFixtureSet = GB_PRACTICES): string {
	const dir = mkdtempSync(join(tmpdir(), "apercura-etl-gb-test-"));
	writeGbFixtures(dir, set);
	return dir;
}

function frDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "apercura-etl-fr-test-"));
	writeFixtures(dir);
	for (const name of FR_PLACE_FILES) copyFileSync(join(FR_FIXTURES, name), join(dir, name));
	return dir;
}

function atDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "apercura-etl-at-test-"));
	writeAtFixtures(dir);
	return dir;
}

const offline = (dir: string, flags: Record<string, string | true>) =>
	new Map<string, string | true>([
		["source-dir", dir],
		["offline", true],
		...Object.entries(flags),
	]);

/**
 * As production runs it: under the import's restricted role (`apercura_etl`, migration 0004), set
 * for the session by the `role` startup parameter, which postgres.js takes from the URL (#343):
 * a write the role may not make (a page's slug) fails here as it would there (#358).
 */
const importRoleEnv = () => {
	const roleUrl = new URL(url ?? "");
	roleUrl.searchParams.set("role", "apercura_etl");
	return { DATABASE_URL_ETL: roleUrl.toString() };
};
const runUk = (dir: string, flags: Record<string, string | true> = {}) =>
	runGb(buildGbOptions(offline(dir, flags), importRoleEnv()), () => {});
const runFrance = (dir: string, flags: Record<string, string | true> = {}) =>
	runFr(buildFrOptions(offline(dir, flags), { DATABASE_URL_ETL: url }), () => {});
const runAustria = (dir: string, flags: Record<string, string | true> = {}) =>
	runAt(buildAtOptions(offline(dir, flags), { DATABASE_URL_ETL: url }), () => {});

describe.skipIf(!url)("etl:gb on synthetic fixtures, next to France and Austria", () => {
	const sql = postgres(url ?? "", { max: 1, onnotice: () => {} });
	const base = gbDir();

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
	const practice = async (scheme: string, id: string) => {
		const [row] = await sql<
			{
				id: number;
				slug: string;
				last_name: string;
				first_name: string;
				listing_slug: string;
				status: string;
				indexable: boolean;
				missing_runs: number;
			}[]
		>`
			SELECT id, slug, last_name, first_name, listing_slug, status, indexable, missing_runs
			FROM directory.practitioners WHERE country = 'GB' AND id_scheme = ${scheme} AND national_id = ${id}
		`;
		return row;
	};
	const siteOf = async (source: string, key: string) => {
		const [row] = await sql<
			{
				place: string | null;
				kind: string | null;
				department: string | null;
				precision: string | null;
				geo_source: string | null;
				lat: number | null;
				lon: number | null;
				address_line: string | null;
				phone: string | null;
			}[]
		>`
			SELECT p.name AS place, p.kind, p.department_code AS department, s.geo_precision AS precision,
				s.geo_source, ST_Y(s.location::geometry) AS lat, ST_X(s.location::geometry) AS lon,
				s.address_line, s.phone
			FROM directory.sites s LEFT JOIN directory.places p ON p.id = s.place_id
			WHERE s.source = ${source} AND s.source_key = ${key}
		`;
		return row;
	};

	beforeAll(async () => {
		await sql.unsafe(`
			TRUNCATE directory.etl_runs, directory.invalidation_outbox, directory.geocode_cache,
				directory.suppressions, directory.places RESTART IDENTITY CASCADE
		`);
		expect((await runFrance(frDir())).status).toBe("succeeded");
		expect((await runAustria(atDir())).status).toBe("succeeded");
	});

	afterAll(async () => {
		await sql.end();
	});

	it("imports the seventeen lists without touching France or Austria", async () => {
		const france = await snapshot("FR");
		const austria = await snapshot("AT");
		const outcome = await runUk(base);
		expect(outcome.status).toBe("succeeded");
		expect(outcome.sourceErrors).toEqual({});
		const totals = outcome.stats.totals as Record<string, unknown>;
		expect(totals.bySource).toEqual({
			"GB-ODS-GP": 307,
			"GB-ODS-DENT": 503,
			"GB-ODS-PHARM": 501,
			"GB-PHS-GP": 42,
			"GB-PHS-DENT": 51,
			"GB-PHS-PHARM": 61,
			"GB-BSO-GP": 18,
			"GB-BSO-DENT": 17,
			"GB-ODS-OPT": 302,
			"GB-ODS-CARE": 51,
			// The CQC's 510 locations less a home care agency and two dentists of NHS England's list.
			"GB-CQC": 507,
			"GB-CI": 51,
			"GB-PHS-HOSP": 13,
			"GB-RQIA": 26,
			"GB-BSO-OPT": 17,
			"GB-BSO-PHARM": 27,
		});
		expect(await snapshot("FR")).toEqual(france);
		expect(await snapshot("AT")).toEqual(austria);
		expect(await count("directory.places WHERE country = 'GB' AND kind = 'region'")).toBe(6);
		expect(await count("directory.places WHERE country = 'GB' AND kind = 'department'")).toBe(8);
		// Hamlets and suburbs are not towns; Cardiff is listed under its English name.
		expect(
			await count(
				"directory.places WHERE country = 'GB' AND kind = 'commune' AND name = 'Cardiff'",
			),
		).toBe(1);
		expect(
			await count(
				"directory.places WHERE country = 'GB' AND name IN ('Exampleby', 'Kentish Town')",
			),
		).toBe(0);
		// The other markets' runs keep the UK as it is.
		const uk = await snapshot("GB");
		expect((await runFrance(frDir(), { force: true })).status).toBe("succeeded");
		expect((await runAustria(atDir(), { force: true })).status).toBe("succeeded");
		expect(await snapshot("GB")).toEqual(uk);
	});

	it("never stores the name of a person a practice is named after", async () => {
		expect(await practice("GB-ODS-GP", "A99002")).toMatchObject({
			last_name: "Fictional Medical Centre",
			first_name: "",
			slug: "fictional-medical-centre-a99002",
		});
		expect(await practice("GB-ODS-GP", "A99009")).toMatchObject({
			last_name: "GP practice, 9 Placeholder Road",
		});
		expect(await practice("GB-BSO-GP", "901")).toMatchObject({
			last_name: "Example Group Practice",
		});
		expect(
			await count(
				`directory.practitioners WHERE country = 'GB' AND (last_name ~* '(^|[^a-z])(dr|drs|mr|mrs|miss)[ .]'
					OR last_name_source ~* 'partners')`,
			),
		).toBe(0);
		expect(await count("directory.sites WHERE source LIKE 'gb-%' AND name ~* 'example &'")).toBe(0);
	});

	it("places practices by postcode, town, nearest town or local authority", async () => {
		const surgery = await siteOf("gb-ods-gp", "A99001");
		expect(surgery).toMatchObject({
			place: "Stockton-on-Tees",
			kind: "commune",
			department: "E06000004",
			precision: "street",
			geo_source: "postcode",
			phone: "+441632960001",
		});
		expect(surgery?.lat).toBeGreaterThan(54.5);
		expect(surgery?.lat).toBeLessThan(54.6);
		expect(surgery?.lon).toBeGreaterThan(-1.4);
		expect(surgery?.lon).toBeLessThan(-1.2);
		// The branch surgery is a site of its practice, in its own town.
		expect(await siteOf("gb-ods-branch", "A9B1Z")).toMatchObject({ place: "Billingham" });
		expect(
			await count("directory.sites WHERE source = 'gb-ods-branch' AND source_key = 'A9B2Z'"),
		).toBe(0);
		expect(await siteOf("gb-ods-gp", "A99008")).toMatchObject({ place: "Yarm" });
		// A village its address names before the post town ("25 Sample High Street, Yarm,
		// Stockton-on-Tees"): placed there, its address without the town the page prints (#358).
		expect(await siteOf("gb-ods-dent", "V99004")).toMatchObject({
			place: "Yarm",
			address_line: "25 Sample High Street",
		});
		// A London borough without a town of OS Open Names: the authority itself.
		expect(await siteOf("gb-ods-gp", "A99005")).toMatchObject({
			place: "Camden",
			kind: "department",
		});
		// Scotland: the post town, else a locality line (`Shawlands, Glasgow`).
		expect(await siteOf("gb-phs-gp", "89001")).toMatchObject({ place: "Glasgow" });
		expect(await siteOf("gb-phs-dent", "8901")).toMatchObject({
			place: "Glasgow",
			department: "S12000049",
		});
		// Northern Ireland: no postcode point, the town's centre, at city precision.
		expect(await siteOf("gb-bso-gp", "901")).toMatchObject({
			place: "Belfast",
			department: "N09000003",
			precision: "city",
			geo_source: "centroid",
		});
		// No town in its address ("Placeholder Health Centre, Sample Road, BT35 9ZW"): the town in
		// which the other sites of its postcode sector are placed, never the district (#286).
		expect(await siteOf("gb-bso-gp", "903")).toMatchObject({ place: "Newry", kind: "commune" });
		expect(await count("directory.sites WHERE source LIKE 'gb-%' AND place_id IS NULL")).toBe(0);
	});

	it("lists a dispensing GP practice once, as a GP practice that dispenses (#286)", async () => {
		expect(await practice("GB-PHS-PHARM", "89001")).toBeUndefined();
		const surgery = await practice("GB-PHS-GP", "89001");
		expect(
			await count(
				`directory.practitioner_qualifications WHERE practitioner_id = ${surgery?.id ?? 0}
					AND source = 'gb-dispensing'`,
			),
		).toBe(1);
		const [page] = await sql<{ dispensing: boolean }[]>`
			SELECT payload -> 'qualifications' @> '[{"source": "gb-dispensing"}]'::jsonb AS dispensing
			FROM directory.practitioner_pages WHERE practitioner_id = ${surgery?.id ?? 0}
		`;
		expect(page?.dispensing).toBe(true);
		// Scottish pharmacies are named by their trading name, never their contractor company.
		expect(await practice("GB-PHS-PHARM", "8999")).toMatchObject({
			last_name: "Example Chemists",
		});
		expect(
			await count(
				"directory.practitioners WHERE id_scheme = 'GB-PHS-PHARM' AND last_name ~* '\\mltd\\M'",
			),
		).toBe(0);
	});

	it("lists opticians, care homes, hospitals, hospices and urgent care centres (#325)", async () => {
		expect(await practice("GB-CQC", "990000001")).toMatchObject({
			last_name: "Example Lodge Care Home",
			listing_slug: "care-homes",
			indexable: true,
		});
		expect(await practice("GB-CQC", "RX901")).toMatchObject({
			last_name: "Example General Hospital",
			listing_slug: "hospital-services",
			slug: "example-general-hospital-cqrx901",
		});
		expect((await practice("GB-CQC", "990000004"))?.listing_slug).toBe("hospices");
		expect((await practice("GB-CQC", "990000005"))?.listing_slug).toBe("urgent-care-centres");
		expect(await practice("GB-ODS-OPT", "TX001")).toMatchObject({
			last_name: "Example Opticians",
			listing_slug: "opticians",
			slug: "example-opticians-optx001",
		});
		expect(await practice("GB-ODS-CARE", "VX001")).toMatchObject({
			last_name: "Example House Care Home",
			listing_slug: "care-homes",
		});
		expect((await practice("GB-PHS-HOSP", "Z901H"))?.listing_slug).toBe("hospital-services");
		expect(await siteOf("gb-ci", "CS2099000001")).toMatchObject({ place: "Glasgow" });
		expect(await siteOf("gb-rqia", "99001")).toMatchObject({
			place: "Belfast",
			precision: "city",
		});
		expect(await practice("GB-BSO-PHARM", "9901")).toMatchObject({
			last_name: "Sample Road Pharmacy",
			listing_slug: "pharmacies",
		});
		// A holding company is no trading name: the pharmacy is named by its place.
		expect((await practice("GB-BSO-PHARM", "9902"))?.last_name).toBe("Pharmacy, Carryduff");
		expect((await practice("GB-BSO-OPT", "635498d8b6"))?.listing_slug).toBe("opticians");
		// Left out: a domiciliary optician, a closed one, a Scottish head office, an English care home
		// of the Welsh list, a home care agency, a children's home, an inactive home, an agency, a home
		// registered twice, a dispensing doctor.
		for (const [scheme, id] of [
			["GB-ODS-OPT", "TX003"],
			["GB-ODS-OPT", "TX004"],
			["GB-ODS-OPT", "TX005"],
			["GB-ODS-CARE", "VX002"],
			["GB-CQC", "990000010"],
			["GB-CI", "CS2099000002"],
			["GB-CI", "CS2099000003"],
			["GB-RQIA", "99002"],
			["GB-RQIA", "99003"],
			["GB-BSO-PHARM", "9903"],
		] as const) {
			expect(await practice(scheme, id), `${scheme} ${id}`).toBeUndefined();
		}
	});

	it("gives a CQC dentist no second page, and its phone to the NHS page it matches (#325)", async () => {
		// A private practice keeps its page; a dentist at an NHS England practice's postcode has none.
		expect((await practice("GB-CQC", "990000006"))?.listing_slug).toBe("dental-practices");
		expect(await practice("GB-CQC", "990000007")).toBeUndefined();
		expect(await practice("GB-CQC", "990000008")).toBeUndefined();
		// Alone at its postcode with Yarm's NHS practice: the NHS page takes its phone.
		expect(await siteOf("gb-ods-dent", "V99004")).toMatchObject({ phone: "+441632960208" });
		// Several NHS practices at the postcode: none takes it.
		expect((await siteOf("gb-ods-dent", "V99001"))?.phone).toBeNull();
	});

	it("never stores a regulator's manager or provider, nor a mobile number (#325)", async () => {
		expect(await siteOf("gb-cqc", "990000009")).toMatchObject({ phone: null });
		expect(
			await count(
				"directory.practitioner_pages WHERE country = 'GB' AND payload::text ~ '(Manager|Provider) Example|manager@example'",
			),
		).toBe(0);
		expect(
			await count(
				"directory.practitioners WHERE country = 'GB' AND (last_name ~* '(Manager|Provider) Example' OR last_name ~* '\\mmrs? a example')",
			),
		).toBe(0);
		expect((await practice("GB-CQC", "990000002"))?.last_name).toBe(
			"Care home, 21 Placeholder Road",
		);
		expect((await practice("GB-BSO-OPT", "393efe0e5c"))?.last_name).toBe(
			"Optician, 12 Placeholder Rd",
		);
	});

	it("builds the UK's read models, with region listings", async () => {
		const surgery = await practice("GB-ODS-GP", "A99001");
		expect(surgery).toMatchObject({
			slug: "the-example-surgery-a99001",
			listing_slug: "gp-practices",
			indexable: true,
		});
		const [page] = await sql<{ country: string; sites: number; primary: string }[]>`
			SELECT country, jsonb_array_length(payload -> 'activities') AS sites,
				payload -> 'activities' -> 0 -> 'site' ->> 'placeName' AS primary
			FROM directory.practitioner_pages WHERE practitioner_id = ${surgery?.id ?? 0}
		`;
		// The practice's own address first, then its branch.
		expect(page).toEqual({ country: "GB", sites: 2, primary: "Stockton-on-Tees" });
		const listing = async (key: string) => {
			const [row] = await sql<{ country: string; n: number }[]>`
				SELECT country, practitioner_count AS n FROM directory.landing_pages WHERE key = ${key}
			`;
			return row;
		};
		expect((await listing("gp-practices:gb"))?.country).toBe("GB");
		const [northEast] = await sql<{ id: number }[]>`
			SELECT id FROM directory.places WHERE country = 'GB' AND kind = 'region' AND code = 'E12000001'
		`;
		const region = await listing(`gp-practices:${northEast?.id}`);
		expect(region?.country).toBe("GB");
		expect(region?.n).toBeGreaterThan(300);
		expect(await count("directory.landing_pages WHERE country = 'GB' AND key LIKE '%:fr'")).toBe(0);
		expect(await count("directory.search_docs WHERE country = 'GB'")).toBe(
			await count("directory.practitioners WHERE country = 'GB' AND status = 'active'"),
		);
		// France's and Austria's regions get no listing.
		expect(
			await count(
				"directory.landing_pages lp JOIN directory.places p ON p.id = lp.place_id WHERE p.kind = 'region' AND p.country <> 'GB'",
			),
		).toBe(0);
	});

	it("skips unchanged lists, and a forced rerun changes nothing", async () => {
		expect((await runUk(base)).status).toBe("skipped");
		const before = await snapshot("GB");
		const forced = await runUk(base, { force: true });
		expect(forced.status).toBe("succeeded");
		expect(forced.stats.practitioners).toEqual({ inserted: 0, updated: 0 });
		expect(await snapshot("GB")).toEqual(before);
	});

	it("dry-runs without writing", async () => {
		const before = await snapshot("GB");
		const set = { ...GB_PRACTICES, gp: GB_PRACTICES.gp.filter((row) => row.code !== "A99008") };
		expect((await runUk(gbDir(set), { "dry-run": true })).status).toBe("dry_run");
		expect(await snapshot("GB")).toEqual(before);
	});

	it("leaves out a list it cannot read and keeps its practices as they are", async () => {
		const dir = gbDir();
		writeFileSync(join(dir, "phs-gp.csv"), `${"not,the,expected,columns\n".repeat(80)}`);
		const outcome = await runUk(dir, { force: true });
		expect(outcome.status).toBe("succeeded");
		expect(Object.keys(outcome.sourceErrors)).toEqual(["phs-gp"]);
		expect(
			await count("directory.practitioners WHERE id_scheme = 'GB-PHS-GP' AND missing_runs > 0"),
		).toBe(0);
		expect(
			await count("directory.practitioners WHERE id_scheme = 'GB-PHS-GP' AND status = 'active'"),
		).toBe(42);
	});

	it("keeps the branch surgeries when only their report fails", async () => {
		const dir = gbDir();
		writeFileSync(join(dir, "ebranchs.csv"), `${'"short","line"\r\n'.repeat(80)}`);
		const outcome = await runUk(dir, { force: true });
		expect(Object.keys(outcome.sourceErrors)).toEqual(["ods-branches"]);
		expect(
			await count(
				"directory.activities WHERE source = 'gb-ods-branch' AND removed_at IS NULL AND source_key LIKE 'GB-ODS-GP:A99001@%'",
			),
		).toBe(1);
	});

	it("removes a practice after two consecutive runs without it", async () => {
		const set = { ...GB_PRACTICES, gp: GB_PRACTICES.gp.filter((row) => row.code !== "A99008") };
		const dir = gbDir(set);
		expect((await runUk(dir, { force: true })).status).toBe("succeeded");
		expect(await practice("GB-ODS-GP", "A99008")).toMatchObject({
			status: "active",
			missing_runs: 1,
		});
		expect((await runUk(dir, { force: true })).status).toBe("succeeded");
		expect((await practice("GB-ODS-GP", "A99008"))?.status).toBe("removed");
		expect(
			await count("directory.practitioner_pages WHERE slug = 'yarm-example-practice-a99008'"),
		).toBe(0);
	});

	it("always honours an objection: the lines are dropped and nothing else is kept", async () => {
		await sql`
			INSERT INTO directory.suppressions (country, id_scheme, national_id, reason)
			VALUES ('GB', 'GB-ODS-DENT', 'V99001', 'objection (test)')
		`;
		const outcome = await runUk(base, { force: true });
		expect(outcome.status).toBe("succeeded");
		expect(outcome.stats.suppressedLines).toMatchObject({
			"ods-dent": { idScheme: "GB-ODS-DENT", ids: 1, lines: 1 },
		});
		expect(outcome.guards.filter((check) => !check.ok)).toEqual([]);
		expect(await practice("GB-ODS-DENT", "V99001")).toBeUndefined();
		expect(
			await count("directory.sites WHERE source = 'gb-ods-dent' AND source_key = 'V99001'"),
		).toBe(0);
		expect((await runUk(base, { force: true })).status).toBe("succeeded");
		expect(await count("directory.practitioners WHERE national_id = 'V99001'")).toBe(0);
	});

	it("blocks a run that would modify more than 10% of the UK's pages until approved", async () => {
		const dir = gbDir({ ...GB_PRACTICES, fillerStreetSuffix: " WEST" });
		const blocked = await runUk(dir);
		expect(blocked.status).toBe("blocked");
		expect(blocked.guards.find((check) => check.name === "breaker.modified")?.ok).toBe(false);
		expect(await count("directory.sites WHERE address_line LIKE '% Filler Street West'")).toBe(0);
		const approved = await runUk(dir, { approve: String(blocked.runId) });
		expect(approved.status).toBe("succeeded");
		expect(await count("directory.sites WHERE address_line LIKE '% Filler Street West'")).toBe(300);
	});
});
