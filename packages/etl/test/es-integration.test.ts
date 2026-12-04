/**
 * End-to-end Spanish import over the SYNTHETIC fixtures (`fixtures/generate-es.ts`), next to the
 * French and Czech ones, against a real PostgreSQL + PostGIS database with the migrations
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
import { writeCzFixtures } from "../fixtures/generate-cz";
import {
	ES_ANCHORS,
	ES_CARE_HOME_PAGES,
	ES_CARE_HOME_POINT,
	ES_CARE_HOMES,
	ES_CATALAN_PHONE,
	ES_CENTRES,
	ES_MADRID_POINTS,
	ES_POINT_CASES,
	type EsFixtureSet,
	writeEsFixtures,
} from "../fixtures/generate-es";
import { buildCzOptions, buildEsOptions, buildFrOptions } from "../src/config";
import { utmToLonLat } from "../src/lib/utm";
import { runCz } from "../src/run-cz";
import { runEs } from "../src/run-es";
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

function esDir(set: EsFixtureSet = ES_CENTRES): string {
	const dir = tempDir("es");
	writeEsFixtures(dir, set);
	return dir;
}

function frDir(): string {
	const dir = tempDir("fr");
	writeFixtures(dir);
	for (const name of FR_PLACE_FILES) copyFileSync(join(FR_FIXTURES, name), join(dir, name));
	return dir;
}

function czDir(): string {
	const dir = tempDir("cz");
	writeCzFixtures(dir);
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
 * for the session by the `role` startup parameter, which postgres.js takes from the URL (#343).
 */
const importRoleEnv = () => {
	const roleUrl = new URL(url ?? "");
	roleUrl.searchParams.set("role", "apercura_etl");
	return { DATABASE_URL_ETL: roleUrl.toString() };
};
const runSpain = (dir: string, flags: Record<string, string | true> = {}) =>
	runEs(buildEsOptions(offline(dir, flags), env()), () => {});
const runSpainAsImportRole = (dir: string, flags: Record<string, string | true> = {}) =>
	runEs(buildEsOptions(offline(dir, flags), importRoleEnv()), () => {});
const runFrance = (dir: string, flags: Record<string, string | true> = {}) =>
	runFr(buildFrOptions(offline(dir, flags), env()), () => {});
const runCzechia = (dir: string, flags: Record<string, string | true> = {}) =>
	runCz(buildCzOptions(offline(dir, flags), env()), () => {});

/** The fixture set without one centre. */
const without = (id: string): EsFixtureSet => ({
	...ES_CENTRES,
	cases: ES_CENTRES.cases.filter((item) => item.id !== id),
});

describe.skipIf(!url)("etl:es on synthetic fixtures, next to France and Czechia", () => {
	const sql = postgres(url ?? "", { max: 1, onnotice: () => {} });
	const base = esDir();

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
	const centre = async (id: string) => {
		const [row] = await sql<
			{
				id: number;
				slug: string;
				last_name: string;
				first_name: string;
				profession_code: string;
				primary_specialty_code: string | null;
				listing_slug: string;
				status: string;
				indexable: boolean;
				missing_runs: number;
			}[]
		>`
			SELECT id, slug, last_name, first_name, profession_code, primary_specialty_code,
				listing_slug, status, indexable, missing_runs
			FROM directory.practitioners WHERE country = 'ES' AND id_scheme = 'ES-REGCESS' AND national_id = ${id}
		`;
		return row;
	};
	const siteOf = async (key: string) => {
		const [row] = await sql<
			{
				source: string;
				place: string | null;
				kind: string | null;
				code: string | null;
				precision: string | null;
				geo_source: string | null;
				lat: number | null;
				address_line: string | null;
				postcode: string | null;
				phone: string | null;
				commune_label: string | null;
			}[]
		>`
			SELECT s.source, p.name AS place, p.kind, p.code, s.geo_precision AS precision, s.geo_source,
				ST_Y(s.location::geometry) AS lat, s.address_line, s.postcode, s.phone, s.commune_label
			FROM directory.sites s LEFT JOIN directory.places p ON p.id = s.place_id
			WHERE s.source LIKE 'es-regcess-%' AND s.source_key = ${key} AND s.removed_at IS NULL
		`;
		return row;
	};
	const listing = async (slug: string, kind: string, code: string) => {
		const [row] = await sql<{ n: number; indexable: boolean }[]>`
			SELECT lp.practitioner_count AS n, lp.indexable FROM directory.landing_pages lp
			JOIN directory.places p ON p.id = lp.place_id
			WHERE lp.listing_slug = ${slug} AND p.country = 'ES' AND p.kind = ${kind} AND p.code = ${code}
		`;
		return row;
	};

	/** A Catalan care home's page and site (#374). */
	const careHome = async (id: string) => {
		const [row] = await sql<
			{
				slug: string;
				last_name: string;
				profession_code: string;
				listing_slug: string;
				status: string;
				missing_runs: number;
				source: string | null;
				place: string | null;
				precision: string | null;
				geo_source: string | null;
				lat: number | null;
				address_line: string | null;
				phone: string | null;
			}[]
		>`
			SELECT p.slug, p.last_name, p.profession_code, p.listing_slug, p.status, p.missing_runs,
				s.source, pl.code AS place, s.geo_precision AS precision, s.geo_source,
				ST_Y(s.location::geometry) AS lat, s.address_line, s.phone
			FROM directory.practitioners p
			LEFT JOIN directory.activities a ON a.practitioner_id = p.id AND a.removed_at IS NULL
			LEFT JOIN directory.sites s ON s.id = a.site_id
			LEFT JOIN directory.places pl ON pl.id = s.place_id
			WHERE p.country = 'ES' AND p.id_scheme = 'ES-CAT-RESES' AND p.national_id = ${id}
		`;
		return row;
	};

	beforeAll(async () => {
		await sql.unsafe(`
			TRUNCATE directory.etl_runs, directory.invalidation_outbox, directory.geocode_cache,
				directory.suppressions, directory.places RESTART IDENTITY CASCADE
		`);
		expect((await runFrance(frDir())).status).toBe("succeeded");
		expect((await runCzechia(czDir())).status).toBe("succeeded");
	});

	afterAll(async () => {
		await sql.end();
	});

	it("imports the register without touching France or Czechia", async () => {
		const others = { FR: await snapshot("FR"), CZ: await snapshot("CZ") };
		const outcome = await runSpain(base);
		expect(outcome.status).toBe("succeeded");
		expect(outcome.sourceErrors).toEqual({});
		const totals = outcome.stats.totals as Record<string, unknown>;
		expect(totals.centres).toBe(ES_CENTRES.cases.length + ES_CARE_HOME_PAGES);
		expect(totals.byProfession).toMatchObject({
			ES_HOSPITAL: 39,
			ES_DENTAL: 41,
			ES_PHARMACY: 46,
			ES_CARE_HOME: ES_CARE_HOME_PAGES,
			ES_HEALTH_CENTRE: 31,
			ES_LOCAL_CLINIC: 9,
		});
		expect(await snapshot("FR")).toEqual(others.FR);
		expect(await snapshot("CZ")).toEqual(others.CZ);
		const places = async (kind: string) =>
			count(`directory.places WHERE country = 'ES' AND kind = '${kind}'`);
		expect(await places("region")).toBe(5);
		expect(await places("department")).toBe(6);
		expect(await places("commune")).toBe(11);
		expect(await places("arrondissement")).toBe(0);
		// The other markets' runs keep Spain as it is.
		const spain = await snapshot("ES");
		expect((await runFrance(frDir(), { force: true })).status).toBe("succeeded");
		expect((await runCzechia(czDir(), { force: true })).status).toBe("succeeded");
		expect(await snapshot("ES")).toEqual(spain);
	});

	it("keeps a centre's name, kind and care units, and nothing it does not need", async () => {
		expect(await centre(ES_ANCHORS.dental)).toMatchObject({
			last_name: "Clinica Dental Ejemplo Centro",
			first_name: "",
			slug: `clinica-dental-ejemplo-centro-${ES_ANCHORS.dental}`,
			profession_code: "ES_DENTAL",
			listing_slug: "dentistas",
			indexable: true,
		});
		expect(await centre(ES_ANCHORS.cardiology)).toMatchObject({
			profession_code: "ES_MEDICAL_PRACTICE",
			primary_specialty_code: "U.7",
			listing_slug: "cardiologos",
		});
		expect(await centre(ES_ANCHORS.psychology)).toMatchObject({
			primary_specialty_code: "U.70",
			listing_slug: "psicologos",
		});
		expect((await centre(ES_ANCHORS.localClinic))?.listing_slug).toBe("centros-de-salud");
		expect((await centre(ES_ANCHORS.otherProfessional))?.listing_slug).toBe(
			"otros-profesionales-sanitarios",
		);
		const quals = await sql<{ code: string; label: string; source: string }[]>`
			SELECT q.code, q.label, q.source FROM directory.practitioner_qualifications q
			JOIN directory.practitioners p ON p.id = q.practitioner_id
			WHERE p.country = 'ES' AND p.national_id = ${ES_ANCHORS.hospital} ORDER BY q.source, q.code
		`;
		expect(quals).toContainEqual({ code: "PUBLIC", label: "Público", source: "dependencia" });
		expect(quals).toContainEqual({ code: "U.68", label: "Urgencias", source: "oferta" });
		expect(quals.filter((q) => q.source === "oferta")).toHaveLength(8);
		// E-mail, fax, web address, regional code, health area, authorisation dates.
		const leaks = await sql<{ n: number }[]>`
			SELECT count(*)::integer AS n FROM directory.practitioners p
			JOIN directory.activities a ON a.practitioner_id = p.id
			JOIN directory.sites s ON s.id = a.site_id
			WHERE p.country = 'ES' AND (
				concat_ws('|', p.last_name, p.last_name_source, s.address_line, s.name, s.legal_name,
					s.trade_name) ~ '(example\\.invalid|AREA FICTICIA|R-[0-9]|2003)'
				OR s.email IS NOT NULL OR s.fax IS NOT NULL OR s.siret IS NOT NULL
				OR s.phone = '+34919990000'
			)
		`;
		expect(leaks[0]?.n).toBe(0);
		expect(
			await count("directory.etl_runs WHERE source = 'es' AND stats::text ~ 'Ejemplar|example'"),
		).toBe(0);
		// A chain's number is no clinic's own.
		expect(
			await count("directory.sites WHERE source LIKE 'es-regcess-%' AND phone = '+34902999000'"),
		).toBe(0);
	});

	it("places centres by INE code, at their own point or their municipality's", async () => {
		// Madrid's list gives the dental clinic its point, at address precision (a map pin).
		expect(await siteOf(ES_ANCHORS.dental)).toMatchObject({
			source: "es-regcess-c2",
			place: "Madrid",
			kind: "commune",
			code: "28079",
			precision: "address",
			geo_source: "es-madrid-centros",
			address_line: "Calle Alcala, 10",
			postcode: "28014",
			phone: "+34910000001",
			commune_label: "Madrid",
		});
		const dental = utmToLonLat(ES_MADRID_POINTS.dental.x, ES_MADRID_POINTS.dental.y, 30);
		expect((await siteOf(ES_ANCHORS.dental))?.lat).toBeCloseTo(dental.latitude, 6);
		expect(await siteOf(ES_ANCHORS.pharmacy)).toMatchObject({
			source: "es-regcess-e",
			precision: "address",
			geo_source: "es-madrid-farmacias",
		});
		// The list puts the health centre in Getafe: the register's Madrid wins, at its point.
		expect(await siteOf(ES_POINT_CASES.madridOtherMunicipality)).toMatchObject({
			place: "Madrid",
			precision: "city",
			geo_source: "centroid",
		});
		expect((await siteOf(ES_POINT_CASES.madridOtherMunicipality))?.lat).toBeCloseTo(40.419026, 5);
		expect(await siteOf(ES_ANCHORS.hospital)).toMatchObject({
			source: "es-regcess-c1",
			// `S/N 0` in the register (#356).
			address_line: "Avenida de la Prueba, s/n",
		});
		// CartoCiudad: Valencia's numbered addresses at their entrance; Alicante's dental clinics
		// found only in Mutxamel stay in Alicante, at its point.
		expect(
			await count(
				"directory.sites s JOIN directory.places p ON p.id = s.place_id WHERE s.source LIKE 'es-regcess-%' AND p.code = '46250' AND s.geo_source = 'es-cartociudad' AND s.geo_precision = 'address'",
			),
		).toBeGreaterThan(15);
		expect(
			await count(
				"directory.sites s JOIN directory.places p ON p.id = s.place_id WHERE s.source LIKE 'es-regcess-%' AND p.code = '03014' AND s.geo_source IS DISTINCT FROM 'centroid'",
			),
		).toBe(0);
		const [run] = await sql<{ points: Record<string, unknown>; geocode: Record<string, number> }[]>`
			SELECT stats -> 'points' AS points, stats -> 'geocode' AS geocode FROM directory.etl_runs
			WHERE source = 'es' AND status = 'succeeded' ORDER BY id LIMIT 1
		`;
		expect(run?.geocode).toMatchObject({ pending: 0, cached: 0 });
		expect(run?.geocode.otherMunicipality).toBeGreaterThan(0);
		expect(run?.points).toMatchObject({
			lists: {
				"es-madrid-centros": { joined: 2, used: 1, suspect: { municipality: 1 } },
				"es-cat-dentals": { joined: 2, used: 1, suspect: { municipality: 1 } },
			},
		});
		// A municipality the places do not know: its province, without a point.
		expect(await siteOf(ES_ANCHORS.unknownMunicipality)).toMatchObject({
			kind: "department",
			code: "03",
			precision: null,
			lat: null,
		});
		// A municipality without a population centre: placed, without a point.
		expect(await siteOf(ES_ANCHORS.noPoint)).toMatchObject({
			place: "el Brull",
			kind: "commune",
			precision: null,
			lat: null,
		});
		expect(
			await count("directory.sites WHERE source LIKE 'es-regcess-%' AND place_id IS NULL"),
		).toBe(0);
		// Every precise point has its source.
		expect(
			await count(
				"directory.sites WHERE source LIKE 'es-regcess-%' AND geo_precision IS DISTINCT FROM 'city' AND location IS NOT NULL AND geo_source NOT IN ('es-madrid-centros', 'es-madrid-farmacias', 'es-cat-farmacies', 'es-cat-dentals', 'es-cartociudad')",
			),
		).toBe(0);
	});

	it("keeps the points of a list it cannot read, and goes back to a list's point after", async () => {
		const dir = esDir();
		writeFileSync(
			join(dir, "madrid-centros.csv"),
			"not;the;list\n1;2;3\n4;5;6\n7;8;9\n10;11;12\n13;14;15\n",
		);
		const outcome = await runSpain(dir, { force: true });
		expect(outcome.status).toBe("succeeded");
		expect(Object.keys(outcome.sourceErrors)).toEqual(["es-madrid-centros"]);
		expect(await siteOf(ES_ANCHORS.dental)).toMatchObject({
			precision: "address",
			geo_source: "es-madrid-centros",
		});
		expect((await runSpain(base)).status).toBe("succeeded");
		expect((await siteOf(ES_ANCHORS.dental))?.geo_source).toBe("es-madrid-centros");
	});

	it("imports Catalonia's care homes, located by its directory of facilities (#374)", async () => {
		expect(await careHome(ES_CARE_HOMES.located)).toMatchObject({
			slug: `residencia-exemple-${ES_CARE_HOMES.located.toLowerCase()}`,
			last_name: "Residència Exemple",
			profession_code: "ES_CARE_HOME",
			listing_slug: "residencias",
			status: "active",
			source: "es-cat-reses",
			place: "08019",
			precision: "address",
			geo_source: "es-cat-equipaments",
			address_line: "Carrer Ficticia, 12, baixos",
			// RESES gives it no number: the directory does.
			phone: `+34${ES_CARE_HOME_POINT.phone}`,
		});
		expect((await careHome(ES_CARE_HOMES.located))?.lat).toBeCloseTo(
			ES_CARE_HOME_POINT.latitude,
			6,
		);
		// No row in the directory, or a name two rows share: its municipality's point.
		expect(await careHome(ES_CARE_HOMES.unlocated)).toMatchObject({
			place: "08101",
			precision: "city",
			geo_source: "centroid",
			phone: "+34933990002",
		});
		expect(await careHome(ES_CARE_HOMES.ambiguous)).toMatchObject({
			place: "08019",
			geo_source: "centroid",
		});
		const quals = await sql<{ code: string; source: string }[]>`
			SELECT q.code, q.source FROM directory.practitioner_qualifications q
			JOIN directory.practitioners p ON p.id = q.practitioner_id
			WHERE p.country = 'ES' AND p.national_id = ${ES_CARE_HOMES.unlocated}
		`;
		expect(quals).toEqual([{ code: "PUBLIC", source: "dependencia" }]);
		// The other services (a home for people at risk of exclusion), a home in an unknown
		// municipality, the holders and their tax numbers: never stored.
		for (const id of [ES_CARE_HOMES.excluded, ES_CARE_HOMES.unknownMunicipality]) {
			expect(await count(`directory.practitioners WHERE national_id = '${id}'`)).toBe(0);
		}
		expect(
			await count(
				"directory.sites WHERE concat_ws('|', address_line, name, legal_name, trade_name, email) ~ '(Amagada|Titular|B00000000|example\\.invalid|Imaginaria)'",
			),
		).toBe(0);
		expect(
			await count("directory.etl_runs WHERE source = 'es' AND stats::text ~ 'Titular|B00000000'"),
		).toBe(0);
		// Catalonia's establishments give the pharmacy the register gives no number its phone.
		const [pharmacy] = await sql<{ phone: string | null; geo_source: string | null }[]>`
			SELECT phone, geo_source FROM directory.sites
			WHERE source = 'es-regcess-e' AND source_key = ${ES_ANCHORS.catalanPhone}
		`;
		expect(pharmacy).toEqual({ phone: `+34${ES_CATALAN_PHONE}`, geo_source: "es-cat-farmacies" });
		const [run] = await sql<{ points: Record<string, unknown>; reses: Record<string, unknown> }[]>`
			SELECT stats -> 'points' AS points, stats -> 'sources' -> 'es-cat-reses' AS reses
			FROM directory.etl_runs WHERE source = 'es' AND status = 'succeeded' ORDER BY id LIMIT 1
		`;
		expect(run?.points).toMatchObject({
			lists: {
				"es-cat-equipaments": { points: 1, joined: 1, used: 1, phones: 1 },
				"es-cat-farmacies": { joined: 1, used: 1, phones: 1 },
			},
		});
		expect(run?.reses).toMatchObject({ rows: ES_CARE_HOME_PAGES, quarantined: 1 });
	});

	it("leaves out a register of social services it cannot read, and keeps its care homes", async () => {
		const dir = esDir();
		writeFileSync(join(dir, "cat-reses.csv"), "Nom,Adreça\nA,B\n".repeat(400));
		// The establishments' list missing too: the pharmacy keeps the point and phone it gave.
		writeFileSync(join(dir, "cat-establiments.csv"), "not,the,list\n".repeat(20));
		const outcome = await runSpain(dir, { force: true });
		expect(outcome.status).toBe("succeeded");
		expect(Object.keys(outcome.sourceErrors).sort()).toEqual(["es-cat-farmacies", "es-cat-reses"]);
		expect(await careHome(ES_CARE_HOMES.located)).toMatchObject({
			status: "active",
			missing_runs: 0,
			geo_source: "es-cat-equipaments",
		});
		const [pharmacy] = await sql<{ phone: string | null; geo_source: string | null }[]>`
			SELECT phone, geo_source FROM directory.sites
			WHERE source = 'es-regcess-e' AND source_key = ${ES_ANCHORS.catalanPhone}
		`;
		expect(pharmacy).toEqual({ phone: `+34${ES_CATALAN_PHONE}`, geo_source: "es-cat-farmacies" });
		expect((await runSpain(base)).status).toBe("succeeded");
	});

	it("builds Spain's read models: country, province and municipality listings", async () => {
		expect(await listing("dentistas", "commune", "28079")).toMatchObject({ indexable: true });
		expect((await listing("dentistas", "department", "28"))?.n).toBeGreaterThanOrEqual(14);
		expect((await listing("farmacias", "commune", "35016"))?.indexable).toBe(true);
		expect((await listing("centros-de-salud", "commune", "28079"))?.n).toBe(7);
		expect((await listing("cardiologos", "commune", "28079"))?.indexable).toBe(true);
		expect((await listing("psicologos", "commune", "28079"))?.indexable).toBe(true);
		expect(await count("directory.landing_pages WHERE key = 'dentistas:es'")).toBe(1);
		expect(
			await count(
				"directory.landing_pages lp JOIN directory.places p ON p.id = lp.place_id WHERE p.kind = 'region' AND p.country = 'ES'",
			),
		).toBe(0);
		expect(await count("directory.search_docs WHERE country = 'ES'")).toBe(
			await count("directory.practitioners WHERE country = 'ES' AND status = 'active'"),
		);
		expect(await count("directory.practitioner_pages WHERE country = 'ES'")).toBe(
			ES_CENTRES.cases.length + ES_CARE_HOME_PAGES,
		);
		expect((await listing("residencias", "commune", "08019"))?.indexable).toBe(true);
		expect((await listing("residencias", "department", "08"))?.n).toBe(ES_CARE_HOME_PAGES);
	});

	it("skips unchanged extracts, and a forced rerun changes nothing", async () => {
		expect((await runSpain(base)).status).toBe("skipped");
		const before = await snapshot("ES");
		const forced = await runSpain(base, { force: true });
		expect(forced.status).toBe("succeeded");
		expect(forced.stats.practitioners).toEqual({ inserted: 0, updated: 0 });
		expect(forced.stats.sites).toEqual({ inserted: 0, updated: 0 });
		expect(await snapshot("ES")).toEqual(before);
	});

	it("gives a renamed centre the slug of its new name under the import's role, and keeps any other slug", async () => {
		// As production stands before #291: a Madrid pharmacy named by its regional number.
		await sql`
			UPDATE directory.practitioners
			SET last_name = '1000', last_name_source = '1000',
				slug = ${`1000-${ES_ANCHORS.numberedPharmacy}`}, source_hash = 'before-291'
			WHERE country = 'ES' AND national_id = ${ES_ANCHORS.numberedPharmacy}
		`;
		// A changed centre whose name did not change keeps its slug.
		await sql`
			UPDATE directory.practitioners SET slug = ${`ancien-${ES_ANCHORS.otherProfessional}`},
				source_hash = 'before-291'
			WHERE country = 'ES' AND national_id = ${ES_ANCHORS.otherProfessional}
		`;
		// Production imports as `apercura_etl`, which may not write slugs: the rename goes through
		// `directory.follow_renamed_slugs` (0053). Before it, the run failed with "permission denied
		// for table practitioners" (#343).
		const outcome = await runSpainAsImportRole(base, { force: true });
		expect(outcome.status).toBe("succeeded");
		expect(outcome.stats.practitioners).toEqual({ inserted: 0, updated: 2 });
		const slug = `farmacia-avenida-de-la-prueba-15-madrid-${ES_ANCHORS.numberedPharmacy}`;
		expect(await centre(ES_ANCHORS.numberedPharmacy)).toMatchObject({
			last_name: "Farmacia Avenida de la Prueba 15, Madrid",
			slug,
		});
		expect(await count(`directory.practitioner_pages WHERE slug = '${slug}'`)).toBe(1);
		expect((await centre(ES_ANCHORS.otherProfessional))?.slug).toBe(
			`ancien-${ES_ANCHORS.otherProfessional}`,
		);
		// A renamed care home follows its name too, under its RESES key.
		await sql`
			UPDATE directory.practitioners
			SET last_name = 'Residencia Antiga', last_name_source = 'Residencia Antiga',
				slug = ${`residencia-antiga-${ES_CARE_HOMES.located.toLowerCase()}`}, source_hash = 'old'
			WHERE country = 'ES' AND id_scheme = 'ES-CAT-RESES' AND national_id = ${ES_CARE_HOMES.located}
		`;
		expect((await runSpainAsImportRole(base, { force: true })).status).toBe("succeeded");
		expect((await careHome(ES_CARE_HOMES.located))?.slug).toBe(
			`residencia-exemple-${ES_CARE_HOMES.located.toLowerCase()}`,
		);
	});

	it("lets the import's role move a Spanish or Italian page only, and only to a slug with its key", async () => {
		const pharmacy = await centre(ES_ANCHORS.numberedPharmacy);
		const role = postgres(importRoleEnv().DATABASE_URL_ETL, { max: 1, onnotice: () => {} });
		try {
			await expect(
				role`UPDATE directory.practitioners SET slug = slug WHERE false`,
			).rejects.toThrow(/permission denied/);
			// A slug that would drop the key the URL ends with is left as it is.
			const [moved] = await role<{ n: number }[]>`
				SELECT directory.follow_renamed_slugs('ES', ${[pharmacy?.id ?? 0]}::integer[],
					${["farmacia-sin-clave-1"]}::text[]) AS n
			`;
			expect(moved?.n).toBe(0);
			// Never another market's pages (France's practitioners own theirs).
			await expect(
				role`SELECT directory.follow_renamed_slugs('FR', '{}'::integer[], '{}'::text[])`,
			).rejects.toThrow(/ES and IT only/);
		} finally {
			await role.end();
		}
		expect((await centre(ES_ANCHORS.numberedPharmacy))?.slug).toBe(pharmacy?.slug);
	});

	it("dry-runs without writing", async () => {
		const before = await snapshot("ES");
		expect(
			(await runSpain(esDir(without(ES_ANCHORS.plainPractice)), { "dry-run": true })).status,
		).toBe("dry_run");
		expect(await snapshot("ES")).toEqual(before);
	});

	it("leaves out an extract it cannot read and keeps its centres as they are", async () => {
		const dir = esDir(without(ES_ANCHORS.dental));
		writeFileSync(join(dir, "centros_E.xlsx"), "not a workbook");
		const outcome = await runSpain(dir, { force: true });
		expect(outcome.status).toBe("succeeded");
		expect(Object.keys(outcome.sourceErrors)).toEqual(["regcess-e"]);
		// The pharmacies were not read: none counts as missing.
		expect(
			await count(
				"directory.practitioners WHERE country = 'ES' AND profession_code = 'ES_PHARMACY' AND missing_runs > 0",
			),
		).toBe(0);
		expect((await centre(ES_ANCHORS.pharmacy))?.status).toBe("active");
		// The dental clinic missing from the extract that was read: once.
		expect(await centre(ES_ANCHORS.dental)).toMatchObject({ status: "active", missing_runs: 1 });
		// A run that left an extract out never makes the next one skip it.
		expect((await runSpain(base)).status).toBe("succeeded");
		expect((await centre(ES_ANCHORS.dental))?.missing_runs).toBe(0);
	});

	it("removes a centre after two consecutive runs without it", async () => {
		const dir = esDir(without(ES_ANCHORS.plainPractice));
		expect((await runSpain(dir, { force: true })).status).toBe("succeeded");
		expect(await centre(ES_ANCHORS.plainPractice)).toMatchObject({
			status: "active",
			missing_runs: 1,
		});
		expect((await runSpain(dir, { force: true })).status).toBe("succeeded");
		expect((await centre(ES_ANCHORS.plainPractice))?.status).toBe("removed");
		expect(
			await count(
				`directory.practitioner_pages pg JOIN directory.practitioners p ON p.id = pg.practitioner_id WHERE p.national_id = '${ES_ANCHORS.plainPractice}' AND p.country = 'ES'`,
			),
		).toBe(0);
	});

	it("always honours an objection: the rows are dropped and nothing else is kept", async () => {
		await sql`
			INSERT INTO directory.suppressions (country, id_scheme, national_id, reason)
			VALUES ('ES', 'ES-REGCESS', ${ES_ANCHORS.namedDoctor}, 'objection (test)')
		`;
		const outcome = await runSpain(base, { force: true });
		expect(outcome.status).toBe("succeeded");
		expect(outcome.stats.suppressedLines).toMatchObject({
			"regcess-c2": { idScheme: "ES-REGCESS", ids: 1, lines: 1 },
		});
		expect(outcome.guards.filter((check) => !check.ok)).toEqual([]);
		expect(await centre(ES_ANCHORS.namedDoctor)).toBeUndefined();
		expect(await siteOf(ES_ANCHORS.namedDoctor)).toBeUndefined();
		// A care home's objection, under its own scheme (#374).
		await sql`
			INSERT INTO directory.suppressions (country, id_scheme, national_id, reason)
			VALUES ('ES', 'ES-CAT-RESES', ${ES_CARE_HOMES.ambiguous}, 'objection (test)')
		`;
		const careHomes = await runSpain(base, { force: true });
		expect(careHomes.stats.suppressedLines).toMatchObject({
			"es-cat-reses": { idScheme: "ES-CAT-RESES", ids: 1, lines: 1 },
		});
		expect(await careHome(ES_CARE_HOMES.ambiguous)).toBeUndefined();
		expect((await runSpain(base, { force: true })).status).toBe("succeeded");
		expect(
			await count(
				`directory.practitioners WHERE country = 'ES' AND national_id = '${ES_ANCHORS.namedDoctor}'`,
			),
		).toBe(0);
	});

	it("blocks a run that would modify more than 10% of Spain's pages until approved", async () => {
		const dir = esDir({ ...ES_CENTRES, fillerStreetSuffix: " OESTE" });
		const blocked = await runSpain(dir);
		expect(blocked.status).toBe("blocked");
		expect(blocked.guards.find((check) => check.name === "breaker.modified")?.ok).toBe(false);
		expect(await count("directory.sites WHERE address_line LIKE '% Oeste,%'")).toBe(0);
		const approved = await runSpain(dir, { approve: String(blocked.runId) });
		expect(approved.status).toBe("succeeded");
		expect(
			await count(
				"directory.sites WHERE source LIKE 'es-regcess-%' AND address_line LIKE '% Oeste,%'",
			),
		).toBeGreaterThan(150);
	});
});
