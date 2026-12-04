/**
 * France's practitioners the registry places nowhere (#370): published at the practice address
 * the Assurance Maladie's directory gives, when the match leaves no doubt, and only then. Over the
 * synthetic fixtures, against a real PostgreSQL + PostGIS database, as production runs the import:
 * under its restricted role (`apercura_etl`, migration 0004), which may not write every column.
 *
 * Opt-in and DESTRUCTIVE for the directory tables: it only runs when ETL_TEST_DATABASE_URL is
 * set (CI sets it to a throwaway service container).
 */
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PEOPLE, type Person, writeFixtures } from "../fixtures/generate";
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
/** Fixture 23: the GP the registry places nowhere, whom Ameli lists in Lyon 3e. */
const CARTOGRAPHE = "19999990237";

/** The fixtures, with `people` as the registry's practitioners. */
function fixtureDir(people: Person[] = PEOPLE): string {
	const dir = mkdtempSync(join(tmpdir(), "apercura-etl-ameli-addresses-"));
	writeFixtures(dir, people);
	for (const name of PLACE_FILES) copyFileSync(join(FIXTURES, name), join(dir, name));
	return dir;
}

/** As production runs it: under the import's role, set for the session by the URL (#343). */
const importRoleUrl = () => {
	const roleUrl = new URL(url ?? "");
	roleUrl.searchParams.set("role", "apercura_etl");
	return roleUrl.toString();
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
			{ DATABASE_URL_ETL: importRoleUrl() },
		),
		() => {},
	);

type Place = {
	slug: string;
	indexable: boolean;
	source: string;
	removed: boolean;
	ameli_phone: string | null;
	site_source: string;
	site_removed: boolean;
	address_line: string | null;
	postcode: string | null;
	place: string | null;
	billing_sector: string | null;
};

describe.skipIf(!url)("etl:fr: practice addresses from Ameli (#370)", () => {
	const sql = postgres(url ?? "", { max: 1, onnotice: () => {} });
	const dirs: string[] = [];
	const dir = (people?: Person[]) => {
		const made = fixtureDir(people);
		dirs.push(made);
		return made;
	};

	const placesOf = (rpps: string) => sql<Place[]>`
		SELECT p.slug, p.indexable, a.source, a.removed_at IS NOT NULL AS removed, a.ameli_phone,
			s.source AS site_source, s.removed_at IS NOT NULL AS site_removed, s.address_line,
			s.postcode, pl.code AS place, p.billing_sector
		FROM directory.practitioners p
		JOIN directory.activities a ON a.practitioner_id = p.id
		JOIN directory.sites s ON s.id = a.site_id
		LEFT JOIN directory.places pl ON pl.id = s.place_id
		WHERE p.country = 'FR' AND p.national_id = ${rpps}
		ORDER BY a.id
	`;
	const indexable = async (rpps: string) => {
		const [row] = await sql<{ indexable: boolean }[]>`
			SELECT indexable FROM directory.practitioners
			WHERE country = 'FR' AND id_scheme = 'RPPS' AND national_id = ${rpps}
		`;
		return row?.indexable;
	};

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

	it("publishes the one practitioner Ameli lists without doubt, at Ameli's address", async () => {
		const outcome = await run(dir());
		expect(outcome.status).toBe("succeeded");
		expect(outcome.stats.ameliPractices).toEqual({
			skipped: false,
			// Yves Cartographe, the two Zoé Homonyme and Léon Nomade.
			candidates: 4,
			published: 1,
			byProfession: { "10": 1 },
			leftOut: { namesakes: 2, unplaced: 0, several_communes: 1, specialty: 0, no_address: 0 },
			sites: { inserted: 1, updated: 0 },
			activities: { inserted: 1, updated: 0 },
			removed: 0,
		});
		expect(await placesOf(CARTOGRAPHE)).toEqual([
			{
				slug: "yves-cartographe-19999990237",
				indexable: true,
				source: "ameli",
				removed: false,
				ameli_phone: "+33199000120",
				site_source: "ameli",
				site_removed: false,
				address_line: "104 Rue de Saint Fiacre",
				postcode: "69003",
				place: "69383",
				// Matched for his fees too, now that a place puts him in Ameli's commune.
				billing_sector: "1",
			},
		]);
		// The namesakes and the practitioner of two communes have no address, so no page.
		expect(await indexable("19999990245")).toBe(false);
		expect(await indexable("19999990252")).toBe(false);
		expect(await indexable("19999990260")).toBe(false);

		// The page says where its address and phone come from, and he is listed in his commune.
		const [page] = await sql<{ indexable: boolean; activities: unknown }[]>`
			SELECT pg.indexable, pg.payload->'activities' AS activities
			FROM directory.practitioner_pages pg
			JOIN directory.practitioners p ON p.id = pg.practitioner_id
			WHERE p.national_id = ${CARTOGRAPHE}
		`;
		expect(page?.indexable).toBe(true);
		expect(page?.activities).toEqual([
			expect.objectContaining({
				source: "ameli",
				practiceKind: "office",
				isPrimary: true,
				site: expect.objectContaining({
					addressLine: "104 Rue de Saint Fiacre",
					postcode: "69003",
					placeSlug: "lyon-3e-arrondissement",
					phone: "+33199000120",
					phoneSource: "ameli",
				}),
			}),
		]);
		const [listing] = await sql<{ count: number }[]>`
			SELECT lp.practitioner_count AS count
			FROM directory.landing_pages lp
			JOIN directory.places pl ON pl.id = lp.place_id
			WHERE lp.listing_slug = 'medecin-generaliste' AND pl.code = '69383'
		`;
		expect(listing?.count).toBe(1);
		const [search] = await sql<{ count: number }[]>`
			SELECT count(*)::integer AS count FROM directory.search_docs sd
			JOIN directory.practitioners p ON p.id = sd.practitioner_id
			WHERE p.national_id = ${CARTOGRAPHE}
		`;
		expect(search?.count).toBe(1);
	});

	it("writes nothing on a second run over the same files", async () => {
		const outcome = await run(dir());
		expect(outcome.status).toBe("succeeded");
		expect(outcome.stats.ameliPractices).toMatchObject({
			published: 1,
			sites: { inserted: 0, updated: 0 },
			activities: { inserted: 0, updated: 0 },
			removed: 0,
		});
		expect(outcome.stats.changes).toMatchObject({ ameliPractices: 0, pages: 0 });
	});

	it("leaves the addresses alone in a run of one department", async () => {
		const outcome = await run(dir(), { department: "75" });
		expect(outcome.status).toBe("succeeded");
		expect(outcome.stats.ameliPractices).toMatchObject({ skipped: true });
		expect((await placesOf(CARTOGRAPHE)).map((place) => place.removed)).toEqual([false]);
	});

	it("drops Ameli's address once a namesake registers, and the page with it", async () => {
		const namesake: Person = {
			n: 27,
			title: "DR",
			civility: "M",
			last: "CARTOGRAPHE",
			first: "YVES",
			profession: "10",
			activities: [{ mode: "L", specialty: "SM53" }],
		};
		const outcome = await run(dir([...PEOPLE, namesake]));
		expect(outcome.status).toBe("succeeded");
		expect(outcome.stats.ameliPractices).toMatchObject({
			published: 0,
			leftOut: { namesakes: 4, several_communes: 1 },
			removed: 1,
		});
		expect(await placesOf(CARTOGRAPHE)).toEqual([
			expect.objectContaining({ source: "ameli", removed: true, site_removed: true }),
		]);
		expect(await indexable(CARTOGRAPHE)).toBe(false);
	});

	it("gives way to the registry's address once the registry has one", async () => {
		// The namesake leaves the file: still a namesake while the registry may only have skipped
		// him once, gone the second time (two runs missing), and Yves Cartographe is published at
		// Ameli's address again.
		expect((await run(dir())).stats.ameliPractices).toMatchObject({ published: 0 });
		expect((await run(dir())).stats.ameliPractices).toMatchObject({ published: 1, removed: 0 });
		expect(await indexable(CARTOGRAPHE)).toBe(true);
		// Then the registry places him in a practice of Paris 15e.
		const placed = PEOPLE.map((person) =>
			person.n === 23
				? {
						...person,
						activities: [
							{
								structure: {
									id: "R10999999000023",
									name: "CABINET DU DR CARTOGRAPHE",
									number: "3",
									typeCode: "R",
									typeLabel: "Rue",
									street: "DES CARTES",
									postcode: "75015",
									commune: "75115",
									communeLabel: "Paris 15e  Arrondissement",
								},
								mode: "L" as const,
								sector: "SA07",
								role: "FON-01",
								genre: "GENR01",
								specialty: "SM53",
							},
						],
					}
				: person,
		);
		const outcome = await run(dir(placed));
		expect(outcome.status).toBe("succeeded");
		expect(outcome.stats.ameliPractices).toMatchObject({ candidates: 3, published: 0, removed: 1 });
		const places = await placesOf(CARTOGRAPHE);
		expect(
			places.map(({ source, removed, site_removed }) => ({ source, removed, site_removed })),
		).toEqual([
			{ source: "ameli", removed: true, site_removed: true },
			{ source: "ans", removed: false, site_removed: false },
		]);
		expect(await indexable(CARTOGRAPHE)).toBe(true);
	});
});
