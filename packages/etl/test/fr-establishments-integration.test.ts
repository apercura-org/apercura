/**
 * France's establishments (#323): the FINESS+ establishments of the kinds kept get pages of their
 * own, listed by kind, whether or not a practitioner of the registry works there; Ameli's list of
 * health centres adds a phone and the specialties offered. Over the synthetic fixtures, against a
 * real PostgreSQL + PostGIS database.
 *
 * Opt-in and DESTRUCTIVE for the directory tables: it only runs when ETL_TEST_DATABASE_URL is
 * set (CI sets it to a throwaway service container).
 */
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { writeFixtures } from "../fixtures/generate";
import { buildFrOptions } from "../src/config";
import { runFr } from "../src/run-fr";

const url = process.env.ETL_TEST_DATABASE_URL;
const FIXTURES = join(import.meta.dirname, "..", "fixtures", "fr");
const PLACE_FILES = [
	"regions.json",
	"departements.json",
	"communes.json",
	"arrondissements.json",
	"communes-deleguees.json",
];

type FinessDocument = {
	pmej: {
		ege: {
			informationsGeneralesEGE: { numFinessEge: string };
			contact: { telecom: { telephone: string | null } }[];
		}[];
	}[];
};

/** The fixtures, with the FINESS+ document changed by `edit` (none: as generated). */
function fixtureDir(edit?: (document: FinessDocument) => void): string {
	const dir = mkdtempSync(join(tmpdir(), "apercura-etl-finess-"));
	writeFixtures(dir);
	for (const name of PLACE_FILES) copyFileSync(join(FIXTURES, name), join(dir, name));
	if (edit) {
		const path = join(dir, "finess.json");
		const document = JSON.parse(readFileSync(path, "utf8")) as FinessDocument;
		edit(document);
		writeFileSync(path, JSON.stringify(document));
	}
	return dir;
}

/** Drops an establishment from the FINESS+ document. */
const without = (finess: string) => (document: FinessDocument) => {
	for (const entity of document.pmej) {
		entity.ege = entity.ege.filter((ege) => ege.informationsGeneralesEGE.numFinessEge !== finess);
	}
};

const run = (dir: string, flags: Record<string, string | true> = {}) =>
	runFr(
		buildFrOptions(
			new Map<string, string | true>([
				["source-dir", dir],
				["offline", true],
				["force", true],
				...Object.entries(flags),
			]),
			{ DATABASE_URL_ETL: url },
		),
		() => {},
	);

type Establishment = {
	national_id: string;
	slug: string;
	listing_slug: string;
	indexable: boolean;
	status: string;
	site_slug: string | null;
	place: string;
	geo_source: string | null;
	address_line: string | null;
	address_complement: string | null;
	commune_label: string | null;
	phone: string | null;
	ameli_phone: string | null;
	ameli_specialties: string[] | null;
};

describe.skipIf(!url)("etl:fr: FINESS+ establishments (#323)", () => {
	const sql = postgres(url ?? "", { max: 1, onnotice: () => {} });
	const dirs: string[] = [];
	const dir = (edit?: (document: FinessDocument) => void) => {
		const made = fixtureDir(edit);
		dirs.push(made);
		return made;
	};

	const establishments = () => sql<Establishment[]>`
		SELECT p.national_id, p.slug, p.listing_slug, p.indexable, p.status, s.slug AS site_slug,
			pl.code AS place, s.geo_source, s.address_line, s.address_complement, s.commune_label,
			s.phone, a.ameli_phone, s.ameli_specialties
		FROM directory.practitioners p
		JOIN directory.activities a ON a.practitioner_id = p.id
		JOIN directory.sites s ON s.id = a.site_id
		JOIN directory.places pl ON pl.id = s.place_id
		WHERE p.id_scheme = 'FR-FINESS'
		ORDER BY p.national_id
	`;
	const byNumber = async (finess: string) =>
		(await establishments()).find((row) => row.national_id === finess);

	beforeAll(async () => {
		await sql.unsafe(`
			TRUNCATE directory.etl_runs, directory.invalidation_outbox, directory.geocode_cache,
				directory.suppressions, directory.places RESTART IDENTITY CASCADE
		`);
	});

	afterAll(async () => {
		await sql.end();
		for (const made of dirs) rmSync(made, { recursive: true, force: true });
	});

	it("gives each establishment of the kinds kept a page of its own, listed by kind", async () => {
		const outcome = await run(dir());
		expect(outcome.status).toBe("succeeded");
		expect(outcome.stats.establishments).toMatchObject({
			kept: 10,
			byKind: {
				FR_PHARMACY: 5,
				FR_HOSPITAL: 2,
				FR_NURSING_HOME: 1,
				FR_LABORATORY: 1,
				FR_HEALTH_CENTRE: 1,
			},
			unplaced: 0,
			pages: { inserted: 10, updated: 0 },
			// The two hospitals' registry sites hold their slugs, which their FINESS names give too.
			slugsFromSites: 0,
		});
		const rows = await establishments();
		// Home help without public reception and the closed pharmacy have no page.
		expect(rows.map((row) => row.national_id)).toEqual([
			"2A9999001",
			"2A9999101",
			"699999101",
			"759999001",
			"759999101",
			"759999102",
			"759999103",
			"759999104",
			"759999105",
			"759999106",
		]);
		expect(rows.every((row) => row.indexable && row.status === "active")).toBe(true);

		// An existing establishment page keeps its URL: the registry site holds the slug, the
		// establishment's own place none.
		const hospital = rows.find((row) => row.national_id === "759999001");
		const [registry] = await sql<{ slug: string }[]>`
			SELECT slug FROM directory.sites WHERE source = 'ans' AND finess_et = '759999001'
				AND slug IS NOT NULL
		`;
		expect(hospital).toMatchObject({
			slug: registry?.slug,
			site_slug: null,
			listing_slug: "hopital",
		});

		// A pharmacy: its own place holds its slug, its street as people read it, no postal box,
		// the town without CEDEX, at FINESS+'s point.
		expect(rows.find((row) => row.national_id === "759999101")).toMatchObject({
			slug: "pharmacie-chrysalide-des-gobelins-759999101",
			site_slug: "pharmacie-chrysalide-des-gobelins-759999101",
			listing_slug: "pharmacie",
			place: "75113",
			geo_source: "finess",
			address_line: "12 Avenue des Gobelins",
			address_complement: null,
			commune_label: "Paris",
			phone: "+33199000101",
		});
		// No point: its commune's centroid; no phone.
		expect(await byNumber("759999102")).toMatchObject({ geo_source: "centroid", phone: null });
		// Filed under Lyon as a whole: its arrondissement, by postcode.
		expect((await byNumber("699999101"))?.place).toBe("69383");

		// Three pharmacies in the 13th arrondissement: an indexable listing.
		const [listing] = await sql<{ practitioner_count: number; indexable: boolean }[]>`
			SELECT lp.practitioner_count, lp.indexable FROM directory.landing_pages lp
			JOIN directory.places pl ON pl.id = lp.place_id
			WHERE lp.listing_slug = 'pharmacie' AND pl.code = '75113'
		`;
		expect(listing).toEqual({ practitioner_count: 3, indexable: true });
		const [hub] = await sql<{ practitioner_count: number }[]>`
			SELECT practitioner_count FROM directory.landing_pages WHERE key = 'pharmacie:fr'
		`;
		expect(hub?.practitioner_count).toBe(5);
		// Found by name.
		expect(
			await sql`
				SELECT 1 FROM directory.search_docs sd
				JOIN directory.practitioners p ON p.id = sd.practitioner_id
				WHERE p.national_id = '759999104' AND sd.indexable AND sd.listing_slug = 'ehpad'
			`,
		).toHaveLength(1);
		// Every indexable page is listed: no orphan.
		expect(outcome.stats.orphans).toBe(0);
	});

	it("adds Ameli's phone and specialties to the health centre with the same number and postcode", async () => {
		const centre = await byNumber("759999106");
		// FINESS+ gives it no phone: Ameli's, on its activity; the laboratory row is no specialty.
		expect(centre).toMatchObject({
			phone: null,
			ameli_phone: "+33199000109",
			ameli_specialties: ["chirurgien-dentiste", "medecin-generaliste"],
		});
		// The laboratory's number is in the list, but it is no health centre: nothing added.
		expect(await byNumber("759999105")).toMatchObject({
			ameli_phone: null,
			ameli_specialties: null,
		});
		const [last] = await sql<{ match: Record<string, unknown> }[]>`
			SELECT stats->'ameliCds' AS match FROM directory.etl_runs ORDER BY id DESC LIMIT 1
		`;
		expect(last?.match).toMatchObject({
			centres: 3,
			matched: 1,
			noEstablishment: 2,
			phones: 1,
			withSpecialties: 1,
		});
	});

	it("changes nothing on a rerun, and nothing without the FINESS+ file", async () => {
		const again = await run(dir());
		expect(again.status).toBe("succeeded");
		expect((again.stats.changes as { total: number }).total).toBe(0);

		const noFiness = dir();
		rmSync(join(noFiness, "finess.json"));
		const outcome = await run(noFiness);
		expect(outcome.status).toBe("succeeded");
		expect(outcome.stats.establishments).toMatchObject({ skipped: true });
		expect((await establishments()).filter((row) => row.status === "active")).toHaveLength(10);
	});

	it("removes an establishment missing from two files, with its place", async () => {
		const closed = dir(without("759999103"));
		const first = await run(closed);
		expect(first.status).toBe("succeeded");
		expect(first.stats.establishments).toMatchObject({ missing: 1, removed: 0 });
		expect((await byNumber("759999103"))?.status).toBe("active");

		const second = await run(closed);
		expect(second.status).toBe("succeeded");
		expect(second.stats.establishments).toMatchObject({ removed: 1 });
		expect(await byNumber("759999103")).toMatchObject({ status: "removed", indexable: false });
		expect(
			await sql`
				SELECT 1 FROM directory.sites
				WHERE source = 'finess' AND source_key = '759999103' AND removed_at IS NULL
			`,
		).toHaveLength(0);
		const [listing] = await sql<{ practitioner_count: number; indexable: boolean }[]>`
			SELECT lp.practitioner_count, lp.indexable FROM directory.landing_pages lp
			JOIN directory.places pl ON pl.id = lp.place_id
			WHERE lp.listing_slug = 'pharmacie' AND pl.code = '75113'
		`;
		// Two pharmacies left: a listing indexable once stays so down to two.
		expect(listing).toEqual({ practitioner_count: 2, indexable: true });

		// Back in the file: the same page, under the same slug.
		const back = await run(dir());
		expect(back.status).toBe("succeeded");
		expect(await byNumber("759999103")).toMatchObject({
			status: "active",
			indexable: true,
			slug: "pharmacie-chrysalide-de-la-gare-759999103",
			site_slug: "pharmacie-chrysalide-de-la-gare-759999103",
		});
	});

	it("leaves out an establishment objected to", async () => {
		await sql`
			INSERT INTO directory.suppressions (country, id_scheme, national_id, reason)
			VALUES ('FR', 'FR-FINESS', '759999102', 'objection')
		`;
		const outcome = await run(dir());
		expect(outcome.status).toBe("succeeded");
		expect(outcome.stats.establishments).toMatchObject({ suppressed: 1 });
		expect(await byNumber("759999102")).toBeUndefined();
		expect(
			await sql`
				SELECT 1 FROM directory.practitioners
				WHERE id_scheme = 'FR-FINESS' AND national_id = '759999102'
			`,
		).toHaveLength(0);
	});
});
