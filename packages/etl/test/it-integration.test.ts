/**
 * End-to-end Italian import over the SYNTHETIC fixtures (`fixtures/generate-it.ts`), next to the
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
	IT_HOSPITALS,
	IT_PLACES,
	type ItFixtureSet,
	itFixtureSet,
	openShops,
	writeItFixtures,
} from "../fixtures/generate-it";
import { toscanaCsv } from "../fixtures/generate-it-regional";
import { buildCzOptions, buildFrOptions, buildItOptions } from "../src/config";
import { runCz } from "../src/run-cz";
import { runFr } from "../src/run-fr";
import { runIt } from "../src/run-it";

const url = process.env.ETL_TEST_DATABASE_URL;
const FR_FIXTURES = join(import.meta.dirname, "..", "fixtures", "fr");
const FR_PLACE_FILES = [
	"regions.json",
	"departements.json",
	"communes.json",
	"arrondissements.json",
];

const tempDir = (name: string) => mkdtempSync(join(tmpdir(), `apercura-etl-${name}-test-`));

function itDir(set: ItFixtureSet = IT_PLACES): string {
	const dir = tempDir("it");
	writeItFixtures(dir, set);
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
const runItaly = (dir: string, flags: Record<string, string | true> = {}) =>
	runIt(buildItOptions(offline(dir, flags), env()), () => {});
const runItalyAsImportRole = (dir: string, flags: Record<string, string | true> = {}) =>
	runIt(buildItOptions(offline(dir, flags), importRoleEnv()), () => {});
const runFrance = (dir: string, flags: Record<string, string | true> = {}) =>
	runFr(buildFrOptions(offline(dir, flags), env()), () => {});
const runCzechia = (dir: string, flags: Record<string, string | true> = {}) =>
	runCz(buildCzOptions(offline(dir, flags), env()), () => {});

const PHARMACIES = openShops(IT_PLACES.pharmacies).length;
const PARAPHARMACIES = openShops(IT_PLACES.parapharmacies).length;
const CLINICS = IT_HOSPITALS.filter((hospital) => hospital.typeCode.startsWith("5")).length;
/**
 * The places of the regional fixtures (`fixtures/generate-it-regional.ts`), by kind: Piemonte's
 * 25 public structures and 12 residences, Bolzano's 8 places, Trento's 7, Calabria's 10.
 */
const REGIONAL = {
	IT_OUTPATIENT: 6 + 2 + 1 + 3,
	IT_LAB: 1 + 1 + 3,
	IT_NURSING_HOME: 1 + 12 + 4 + 3 + 2,
	IT_FAMILY_COUNSELLING: 5 + 2 + 1,
	IT_MENTAL_HEALTH: 5 + 1,
	IT_ADDICTION: 5,
	IT_OUT_OF_HOURS: 1,
	IT_REHABILITATION: 1,
	IT_HOSPICE: 1 + 1,
};
const REGIONAL_PLACES = Object.values(REGIONAL).reduce((sum, n) => sum + n, 0);
const ITALY = PHARMACIES + PARAPHARMACIES + IT_HOSPITALS.length + REGIONAL_PLACES;

describe.skipIf(!url)("etl:it on synthetic fixtures, next to France and Czechia", () => {
	const sql = postgres(url ?? "", { max: 1, onnotice: () => {} });
	const base = itDir();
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
	const place = async (scheme: string, id: string) => {
		const [row] = await sql<
			{
				id: number;
				slug: string;
				last_name: string;
				first_name: string;
				profession_code: string;
				listing_slug: string;
				status: string;
				indexable: boolean;
				missing_runs: number;
			}[]
		>`
			SELECT id, slug, last_name, first_name, profession_code, listing_slug, status, indexable,
				missing_runs
			FROM directory.practitioners
			WHERE country = 'IT' AND id_scheme = ${scheme} AND national_id = ${id}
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
				located: boolean;
				address_line: string | null;
				postcode: string | null;
				commune_label: string | null;
			}[]
		>`
			SELECT p.name AS place, p.kind, p.department_code AS department, s.geo_precision AS precision,
				s.geo_source, s.location IS NOT NULL AS located, s.address_line, s.postcode, s.commune_label
			FROM directory.sites s LEFT JOIN directory.places p ON p.id = s.place_id
			WHERE s.source = ${source} AND s.source_key = ${key}
		`;
		return row;
	};
	const listing = async (slug: string, kind: string, code: string) => {
		const [row] = await sql<{ n: number; indexable: boolean }[]>`
			SELECT lp.practitioner_count AS n, lp.indexable FROM directory.landing_pages lp
			JOIN directory.places p ON p.id = lp.place_id
			WHERE lp.listing_slug = ${slug} AND p.country = 'IT' AND p.kind = ${kind} AND p.code = ${code}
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

	it("imports the ministry's and the regions' lists without touching France or Czechia", async () => {
		const others = { FR: await snapshot("FR"), CZ: await snapshot("CZ") };
		const outcome = await runItaly(base);
		expect(outcome.status).toBe("succeeded");
		expect(outcome.sourceErrors).toEqual({});
		const totals = outcome.stats.totals as Record<string, unknown>;
		expect(totals.places).toBe(ITALY);
		expect(totals.byProfession).toEqual({
			IT_PHARMACY: PHARMACIES,
			IT_PARAPHARMACY: PARAPHARMACIES,
			IT_HOSPITAL: IT_HOSPITALS.length - CLINICS,
			IT_CLINIC: CLINICS,
			...REGIONAL,
		});
		// Bolzano's and Trento's own points (CC0, CC BY 4.0), and Bolzano's for pharmacy 9000012
		// and Trento's for hospital 990021; none of the ministry's (OpenStreetMap) points.
		expect(totals.registerPoint).toBe(8 + 7 + 2);
		expect(await snapshot("FR")).toEqual(others.FR);
		expect(await snapshot("CZ")).toEqual(others.CZ);
		const places = async (kind: string) =>
			count(`directory.places WHERE country = 'IT' AND kind = '${kind}'`);
		expect(await places("region")).toBe(20);
		expect(await places("department")).toBe(9);
		expect(await places("commune")).toBe(14);
		// The other markets' runs keep Italy as it is.
		const italian = await snapshot("IT");
		expect((await runFrance(frDir(), { force: true })).status).toBe("succeeded");
		expect((await runCzechia(czDir(), { force: true })).status).toBe("succeeded");
		expect(await snapshot("IT")).toEqual(italian);
	});

	it("keeps a place's own name and type, and nothing of its owners", async () => {
		expect(await place("IT-FARM", "9000001")).toMatchObject({
			last_name: "Farmacia Esempio",
			first_name: "",
			slug: "farmacia-esempio-f9000001",
			profession_code: "IT_PHARMACY",
			listing_slug: "farmacie",
			indexable: true,
		});
		expect(await place("IT-PFARM", "900001")).toMatchObject({
			last_name: "Parafarmacia Esempio",
			listing_slug: "parafarmacie",
		});
		expect(await place("IT-HSP", "990003")).toMatchObject({
			last_name: "Casa di Cura Villa Campione",
			profession_code: "IT_CLINIC",
			listing_slug: "case-di-cura",
		});
		const qualifications = await sql<{ source: string; code: string; label: string }[]>`
			SELECT q.source, q.code, q.label FROM directory.practitioner_qualifications q
			JOIN directory.practitioners p ON p.id = q.practitioner_id
			WHERE p.country = 'IT' AND p.national_id IN ('9000003', '990001')
			ORDER BY p.national_id DESC, q.source DESC, q.code
		`;
		expect(qualifications).toEqual([
			{ source: "tipo-struttura", code: "1", label: "Ospedale a gestione diretta" },
			{ source: "disciplina", code: "ACUTI", label: "Acuti (250 posti letto)" },
			{ source: "disciplina", code: "RIABILITAZIONE", label: "Riabilitazione (20 posti letto)" },
			{ source: "tipologia", code: "3", label: "Dispensario farmaceutico" },
		]);
		// The VAT numbers, the pharmacists named in company names, the closed lines' owners.
		const leaks = await sql<{ n: number }[]>`
			SELECT count(*)::integer AS n FROM directory.practitioners p
			JOIN directory.activities a ON a.practitioner_id = p.id
			JOIN directory.sites s ON s.id = a.site_id
			WHERE p.country = 'IT' AND (
				concat_ws('|', p.last_name, p.last_name_source, s.address_line, s.name, s.legal_name,
					s.trade_name, s.siret, s.siren) ~* '(999[0-9]{8}|fittizio mario|fittizio piero|prova anna|modello giulia|precedente|dott\\.? fittizio mario|dr\\.)'
				OR s.email IS NOT NULL OR s.siret IS NOT NULL OR s.phone LIKE '+393%'
			)
		`;
		expect(leaks[0]?.n).toBe(0);
		// The regional lists' managers, operators, staff and certified e-mails are never read.
		expect(
			await count(
				"directory.etl_runs WHERE source = 'it' AND stats::text ~* 'fittizio\\.mario|pec\\.example|legale'",
			),
		).toBe(0);
		expect(
			await count(
				"directory.etl_runs WHERE source = 'it' AND stats::text ~* 'fittizio mario|999[0-9]{8}'",
			),
		).toBe(0);
	});

	it("places sites by code, by name, else in their province, at their municipality's centre", async () => {
		expect(await siteOf("it-farmacie", "9000001")).toMatchObject({
			place: "Roma",
			kind: "commune",
			department: "258",
			precision: "city",
			geo_source: "centroid",
			address_line: "Via dell'Esempio, 1",
			postcode: "00184",
			commune_label: "Roma",
		});
		expect(await siteOf("it-farmacie", "9000003")).toMatchObject({
			place: "Fiumicino",
			address_line: "Via del Campione, 3, Fregene",
		});
		// A renumbered municipality: placed by its name in its region.
		expect(await siteOf("it-farmacie", "9000006")).toMatchObject({
			place: "Roma",
			kind: "commune",
		});
		// Neither the code nor the name is ISTAT's: the province only, unlocated.
		expect(await siteOf("it-farmacie", "9000007")).toMatchObject({
			place: "Milano",
			kind: "department",
			precision: null,
			located: false,
			commune_label: "Borgo Immaginario",
		});
		// ISTAT's Italian name of a bilingual municipality.
		expect(await siteOf("it-farmacie", "9000012")).toMatchObject({
			place: "Bolzano",
			commune_label: "Bolzano",
		});
		expect(await siteOf("it-posti-letto", "990001")).toMatchObject({
			place: "Roma",
			precision: "city",
			postcode: null,
		});
		expect(await count("directory.sites WHERE source LIKE 'it-%' AND place_id IS NULL")).toBe(0);
		// Only the open regional lists' points: Bolzano's and Trento's places, and the two places
		// of the ministry they located.
		expect(
			await count("directory.sites WHERE source LIKE 'it-%' AND geo_precision = 'address'"),
		).toBe(8 + 7 + 2);
		expect(
			await count(
				"directory.sites WHERE source IN ('it-farmacie', 'it-parafarmacie') AND geo_precision = 'address'",
			),
		).toBe(1);
	});

	it("gives the regions' places their kinds, types, phones and points (#331)", async () => {
		expect(await place("IT-PIE-STS", "049001")).toMatchObject({
			last_name: "Consultorio Familiare Pediatrico - Esempio",
			slug: "consultorio-familiare-pediatrico-esempio-t049001",
			profession_code: "IT_FAMILY_COUNSELLING",
			listing_slug: "consultori",
			indexable: true,
		});
		expect(await place("IT-PIE-UP", "679001")).toMatchObject({
			last_name: "Residenza Esempio - Torino",
			listing_slug: "rsa",
		});
		// A home named after a benefactor keeps the name; a lab's owner after "Dr." does not.
		expect((await place("IT-PIE-UP", "679003"))?.last_name).toBe("RSA Dott. Fittizio Benefattore");
		const lab = await sql<{ last_name: string; listing_slug: string }[]>`
			SELECT last_name, listing_slug FROM directory.practitioners
			WHERE country = 'IT' AND id_scheme = 'IT-CAL' AND last_name LIKE 'Laboratorio Analisi Cliniche%'
		`;
		expect(lab).toEqual([
			{ last_name: "Laboratorio Analisi Cliniche", listing_slug: "laboratori-analisi" },
		]);
		// Out of scope: veterinary and forensic services, homes of vulnerable people, hospitals.
		for (const id of ["049010", "049011", "079012"]) {
			expect(await place("IT-PIE-STS", id)).toBeUndefined();
		}
		for (const id of ["679030", "679031", "679032"]) {
			expect(await place("IT-PIE-UP", id)).toBeUndefined();
		}
		expect(await place("IT-TN", "980008")).toBeUndefined();
		expect(await place("IT-TN", "980010")).toBeUndefined();
		// Bolzano's and Trento's places at their own point, with their phone.
		const phoneOf = async (source: string, key: string) => {
			const [row] = await sql<{ phone: string | null; precision: string | null }[]>`
				SELECT phone, geo_precision AS precision FROM directory.sites
				WHERE source = ${source} AND source_key = ${key}
			`;
			return row;
		};
		expect(await phoneOf("it-trento", "980004")).toEqual({
			phone: "+390461900004",
			precision: "address",
		});
		expect(await phoneOf("it-bolzano", "c9t9900")).toEqual({
			phone: "+390471900090",
			precision: "address",
		});
		expect(await phoneOf("it-piemonte-strutture", "049001")).toEqual({
			phone: null,
			precision: "city",
		});
		// A mobile number is never kept.
		const calabria = await sql<{ phone: string | null }[]>`
			SELECT s.phone FROM directory.sites s
			JOIN directory.activities a ON a.site_id = s.id
			JOIN directory.practitioners p ON p.id = a.practitioner_id
			WHERE p.country = 'IT' AND p.last_name = 'Studio Medico Modello'
		`;
		expect(calabria).toEqual([{ phone: null }]);
		const type = await sql<{ label: string }[]>`
			SELECT q.label FROM directory.practitioner_qualifications q
			JOIN directory.practitioners p ON p.id = q.practitioner_id
			WHERE p.country = 'IT' AND p.id_scheme = 'IT-PIE-STS' AND p.national_id = '059007'
				AND q.source = 'tipo-struttura'
		`;
		expect(type).toEqual([{ label: "Casa della Comunità" }]);
		expect((await listing("consultori", "commune", "001272"))?.indexable).toBe(true);
		expect((await listing("rsa", "region", "01"))?.n).toBe(1 + 12);
		expect((await listing("laboratori-analisi", "commune", "078045"))?.n).toBe(3);
	});

	it("gives the ministry's places a region's phone or point on a strict match only (#331)", async () => {
		const phoneOf = async (source: string, key: string) => {
			const [row] = await sql<{ phone: string | null }[]>`
				SELECT phone FROM directory.sites WHERE source = ${source} AND source_key = ${key}
			`;
			return row?.phone ?? null;
		};
		const credits = async (key: string) =>
			(
				await sql<{ code: string }[]>`
					SELECT q.code FROM directory.practitioner_qualifications q
					JOIN directory.practitioners p ON p.id = q.practitioner_id
					WHERE p.country = 'IT' AND p.national_id = ${key} AND q.source = 'fonte'
					ORDER BY q.code
				`
			).map((row) => row.code);
		// Tuscany: the same name and address; not another name at the address, not two places at
		// one address, never a mobile number.
		expect(await phoneOf("it-farmacie", "9000016")).toBe("+390551234516");
		expect(await credits("9000016")).toEqual(["it-toscana-farmacie"]);
		for (const key of ["9000017", "9000018", "9000019", "9000020"]) {
			expect(await phoneOf("it-farmacie", key)).toBeNull();
			expect(await credits(key)).toEqual([]);
		}
		// Lombardy: by the HSP.11 code; a hospital of several sites takes the one at its address.
		expect(await phoneOf("it-posti-letto", "990008")).toBe("+39021234008");
		expect(await phoneOf("it-posti-letto", "990009")).toBe("+39021234009");
		expect(await phoneOf("it-posti-letto", "990007")).toBeNull();
		expect(await phoneOf("it-posti-letto", "990012")).toBeNull();
		// Calabria's casa di cura and Trento's hospital, by name and address.
		expect(await phoneOf("it-posti-letto", "990020")).toBe("+390984900020");
		expect(await phoneOf("it-posti-letto", "990021")).toBe("+390461900021");
		expect(await credits("990021")).toEqual(["it-trento"]);
		// Bolzano: a point, no phone.
		expect(await siteOf("it-farmacie", "9000012")).toMatchObject({
			precision: "address",
			geo_source: "source",
		});
		expect(await credits("9000012")).toEqual(["it-bolzano"]);
		expect(await siteOf("it-farmacie", "9000001")).toMatchObject({ precision: "city" });
	});

	it("keeps the phones a regional list gave when that list is left out of a run", async () => {
		const dir = itDir();
		writeFileSync(join(dir, "toscana-farmacie.csv"), `${"not|the|expected|columns\n".repeat(300)}`);
		const outcome = await runItaly(dir, { force: true });
		expect(outcome.status).toBe("succeeded");
		expect(Object.keys(outcome.sourceErrors)).toEqual(["toscana-farmacie"]);
		const [row] = await sql<{ phone: string | null }[]>`
			SELECT phone FROM directory.sites WHERE source = 'it-farmacie' AND source_key = '9000016'
		`;
		expect(row?.phone).toBe("+390551234516");
		writeFileSync(join(dir, "toscana-farmacie.csv"), toscanaCsv());
		expect((await runItaly(dir, { force: true })).status).toBe("succeeded");
	});

	it("builds Italy's read models, regions included", async () => {
		expect((await listing("farmacie", "commune", "058091"))?.indexable).toBe(true);
		expect((await listing("ospedali", "commune", "058091"))?.indexable).toBe(true);
		expect((await listing("case-di-cura", "commune", "058091"))?.indexable).toBe(true);
		expect((await listing("parafarmacie", "commune", "015146"))?.indexable).toBe(true);
		expect((await listing("farmacie", "department", "258"))?.n).toBeGreaterThan(40);
		expect((await listing("farmacie", "department", "007"))?.indexable).toBe(true);
		const lazio = await listing("farmacie", "region", "12");
		expect(lazio?.indexable).toBe(true);
		// Roma is Lazio's only province in the fixtures.
		expect(lazio?.n).toBe((await listing("farmacie", "department", "258"))?.n);
		expect(await count("directory.landing_pages WHERE key = 'farmacie:it'")).toBe(1);
		// France's and Czechia's regions still have no listing page.
		expect(
			await count(
				"directory.landing_pages lp JOIN directory.places p ON p.id = lp.place_id WHERE p.kind = 'region' AND p.country IN ('FR', 'CZ')",
			),
		).toBe(0);
		expect(await count("directory.search_docs WHERE country = 'IT'")).toBe(
			await count("directory.practitioners WHERE country = 'IT' AND status = 'active'"),
		);
		expect(await count("directory.practitioner_pages WHERE country = 'IT'")).toBe(ITALY);
	});

	it("skips unchanged lists, and a forced rerun changes nothing", async () => {
		expect((await runItaly(base)).status).toBe("skipped");
		const before = await snapshot("IT");
		const forced = await runItaly(base, { force: true });
		expect(forced.status).toBe("succeeded");
		expect(forced.stats.practitioners).toEqual({ inserted: 0, updated: 0 });
		expect(forced.stats.sites).toEqual({ inserted: 0, updated: 0 });
		expect(await snapshot("IT")).toEqual(before);
	});

	it("completes a cut hospital name, and the page takes the slug of its new name under the import's role", async () => {
		// As production stands before #291: the name cut at 40 characters, and its slug.
		await sql`
			UPDATE directory.practitioners
			SET last_name = 'Fondaz.Irccs Ist.Fittizio - Ospedale Mag',
				last_name_source = 'Fondaz.Irccs Ist.Fittizio - Ospedale Mag',
				slug = 'fondaz-irccs-ist-fittizio-ospedale-mag-s990012', source_hash = 'before-291'
			WHERE country = 'IT' AND id_scheme = 'IT-HSP' AND national_id = '990012'
		`;
		// Production imports as `apercura_etl`, which may not write slugs: the rename goes through
		// `directory.follow_renamed_slugs` (0053). Before it, the run failed with "permission denied
		// for table practitioners" (#343).
		const outcome = await runItalyAsImportRole(base, { force: true });
		expect(outcome.status).toBe("succeeded");
		expect(outcome.stats.practitioners).toEqual({ inserted: 0, updated: 1 });
		expect(await place("IT-HSP", "990012")).toMatchObject({
			last_name: "Fondazione IRCCS Istituto Fittizio - Ospedale Maggiore",
			slug: "fondazione-irccs-istituto-fittizio-ospedale-maggiore-s990012",
		});
		expect(await place("IT-HSP", "990013")).toMatchObject({
			last_name: "Fondazione IRCCS Istituto Nazionale Fittizio Prova - Milano",
		});
	});

	it("keeps the register's coordinates only when asked", async () => {
		// Moving every pin is a change to review: the run is blocked, and writes nothing.
		const outcome = await runItaly(base, { "dry-run": true, "register-coordinates": true });
		expect(outcome.status).toBe("blocked");
		expect((outcome.stats.totals as Record<string, number>).registerPoint).toBeGreaterThan(100);
		expect(
			await count("directory.sites WHERE source LIKE 'it-%' AND geo_precision = 'address'"),
		).toBe(8 + 7 + 2);
	});

	it("dry-runs without writing", async () => {
		const before = await snapshot("IT");
		const set = {
			...IT_PLACES,
			pharmacies: IT_PLACES.pharmacies.filter((shop) => shop.id !== "9000014"),
		};
		expect((await runItaly(itDir(set), { "dry-run": true })).status).toBe("dry_run");
		expect(await snapshot("IT")).toEqual(before);
	});

	it("leaves out a list it cannot read, keeps its places and imports the others", async () => {
		const dir = itDir();
		writeFileSync(join(dir, "parafarmacie.csv"), `${"not;the;expected;columns\n".repeat(3000)}`);
		const outcome = await runItaly(dir, { force: true });
		expect(outcome.status).toBe("succeeded");
		expect(Object.keys(outcome.sourceErrors)).toEqual(["parafarmacie"]);
		expect(
			await count(
				"directory.practitioners WHERE country = 'IT' AND id_scheme = 'IT-PFARM' AND missing_runs > 0",
			),
		).toBe(0);
		expect(
			await count(
				"directory.practitioners WHERE country = 'IT' AND id_scheme = 'IT-PFARM' AND status = 'active'",
			),
		).toBe(PARAPHARMACIES);
		// A partial run never makes the next one skip.
		expect((await runItaly(base)).status).toBe("succeeded");
	});

	it("removes a place after two consecutive runs without it", async () => {
		const set = {
			...IT_PLACES,
			pharmacies: IT_PLACES.pharmacies.filter((shop) => shop.id !== "9000014"),
		};
		const dir = itDir(set);
		expect((await runItaly(dir, { force: true })).status).toBe("succeeded");
		expect(await place("IT-FARM", "9000014")).toMatchObject({ status: "active", missing_runs: 1 });
		expect((await runItaly(dir, { force: true })).status).toBe("succeeded");
		expect((await place("IT-FARM", "9000014"))?.status).toBe("removed");
		expect(
			await count(
				"directory.practitioner_pages pg JOIN directory.practitioners p ON p.id = pg.practitioner_id WHERE p.national_id = '9000014' AND p.country = 'IT'",
			),
		).toBe(0);
	});

	it("always honours an objection: the lines are dropped and nothing else is kept", async () => {
		await sql`
			INSERT INTO directory.suppressions (country, id_scheme, national_id, reason)
			VALUES ('IT', 'IT-FARM', '9000013', 'objection (test)')
		`;
		const outcome = await runItaly(base, { force: true });
		expect(outcome.status).toBe("succeeded");
		expect(outcome.stats.suppressedLines).toMatchObject({
			farmacie: { idScheme: "IT-FARM", ids: 1, lines: 1 },
		});
		expect(outcome.guards.filter((check) => !check.ok)).toEqual([]);
		expect(await place("IT-FARM", "9000013")).toBeUndefined();
		expect(
			await count("directory.sites WHERE source = 'it-farmacie' AND source_key = '9000013'"),
		).toBe(0);
		expect((await runItaly(base, { force: true })).status).toBe("succeeded");
		expect(
			await count("directory.practitioners WHERE country = 'IT' AND national_id = '9000013'"),
		).toBe(0);
	});

	it("blocks a run that would modify more than 10% of Italy's pages until approved", async () => {
		const dir = itDir(itFixtureSet(" Nuova"));
		const blocked = await runItaly(dir);
		expect(blocked.status).toBe("blocked");
		expect(blocked.guards.find((check) => check.name === "breaker.modified")?.ok).toBe(false);
		expect(
			await count("directory.sites WHERE address_line LIKE 'Via del Riempimento Nuova%'"),
		).toBe(0);
		const approved = await runItaly(dir, { approve: String(blocked.runId) });
		expect(approved.status).toBe("succeeded");
		expect(
			await count(
				"directory.sites WHERE source = 'it-farmacie' AND address_line LIKE 'Via del Riempimento Nuova%'",
			),
		).toBeGreaterThan(100);
	});
});
