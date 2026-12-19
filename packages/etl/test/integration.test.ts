/**
 * End-to-end import over the synthetic fixtures, against a real PostgreSQL +
 * PostGIS database with the migrations applied.
 *
 * Opt-in and DESTRUCTIVE for the directory tables: it only runs when
 * ETL_TEST_DATABASE_URL is set (CI sets it to a throwaway service container).
 */
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nameMatchKey } from "@apercura/core";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	CASES,
	fakeRpps,
	fillerPeople,
	PEOPLE,
	type Person,
	writeFixtures,
} from "../fixtures/generate";
import { buildFrOptions } from "../src/config";
import { parseQuotedRecord } from "../src/lib/text";
import { stageSites } from "../src/merge";
import { mergeFinessEstablishments } from "../src/merge-fr-finess";
import { COARSE_TAG_THRESHOLD, drainOutbox, enqueueMarketTags } from "../src/outbox";
import { runFr } from "../src/run-fr";
import type { SuppressedLinesSummary } from "../src/suppressions";

const url = process.env.ETL_TEST_DATABASE_URL;
const FIXTURES = join(import.meta.dirname, "..", "fixtures", "fr");
const PLACE_FILES = [
	"regions.json",
	"departements.json",
	"communes.json",
	"arrondissements.json",
	"communes-deleguees.json",
];

function fixtureDir(people: Person[] = PEOPLE): string {
	const dir = mkdtempSync(join(tmpdir(), "apercura-etl-test-"));
	writeFixtures(dir, people);
	for (const name of PLACE_FILES) copyFileSync(join(FIXTURES, name), join(dir, name));
	return dir;
}

const run = (dir: string, flags: Record<string, string | true> = {}) =>
	runFr(
		buildFrOptions(
			new Map<string, string | true>([
				["source-dir", dir],
				["offline", true],
				...Object.entries(flags),
			]),
			{
				DATABASE_URL_ETL: url,
			},
		),
		() => {},
	);

/** An import that calls the geocoder at `geocoderUrl` (the local mock below). */
const runOnline = (dir: string, geocoderUrl: string, flags: Record<string, string | true> = {}) =>
	runFr(
		buildFrOptions(
			new Map<string, string | true>([["source-dir", dir], ...Object.entries(flags)]),
			{
				DATABASE_URL_ETL: url,
				ETL_GEOCODER_URL: geocoderUrl,
			},
		),
		() => {},
	);

type BanAnswer = { score: number; street: string; citycode?: string };

/**
 * SYNTHETIC answers of the mock geocoder, by the street the import sends: the
 * BAN writes street names with their accents.
 */
const BAN_ANSWERS: Record<string, BanAnswer> = {
	"AVENUE DU SPECIMEN": { score: 0.93, street: "Avenue du Spécimen" },
	"RUE DU GENERAL FICTIF": { score: 0.97, street: "Rue du Général Fictif" },
	"BOULEVARD DE LA MAQUETTE": { score: 0.91, street: "Boulevard de la Maquette" },
	// Another commune code, a low score, another street: the registry text stays.
	"COURS DU TEMOIN": { score: 0.95, street: "Cours du Témoin", citycode: "69381" },
	"QUAI DE L ECHANTILLON": { score: 0.7, street: "Quai de l'Échantillon" },
	"PLACE DE L ESSAI": { score: 0.9, street: "Place de l'Épreuve" },
};

const GEOCODER_COLUMNS = [
	"key",
	"adresse",
	"postcode",
	"citycode",
	"latitude",
	"longitude",
	"result_score",
	"result_type",
	"result_citycode",
	"result_label",
	"result_housenumber",
	"result_name",
	"result_street",
	"result_postcode",
	"result_city",
];

/** A stand-in for the Géoplateforme CSV endpoint, answering from `BAN_ANSWERS`. */
async function startMockGeocoder() {
	const batches: number[] = [];
	const server = createServer(async (request, response) => {
		const chunks: Buffer[] = [];
		for await (const chunk of request) chunks.push(chunk as Buffer);
		const form = await new Response(Buffer.concat(chunks), {
			headers: { "content-type": request.headers["content-type"] ?? "" },
		}).formData();
		const file = form.get("data") as File;
		const lines = (await file.text()).split("\n").filter(Boolean).slice(1);
		batches.push(lines.length);
		const csv = [GEOCODER_COLUMNS.join(",")];
		for (const line of lines) {
			const [key = "", address = "", postcode = "", citycode = ""] =
				parseQuotedRecord(line, ",") ?? [];
			const answer = Object.entries(BAN_ANSWERS).find(([street]) =>
				nameMatchKey(address).includes(street),
			)?.[1];
			const number = /^\d+/.exec(address)?.[0] ?? "";
			const name = answer ? [number, answer.street].filter(Boolean).join(" ") : "";
			const row = answer
				? [
						key,
						address,
						postcode,
						citycode,
						"48.85",
						"2.3",
						String(answer.score),
						number ? "housenumber" : "street",
						answer.citycode ?? citycode,
						`${name} ${postcode} Ville Fictive`,
						number,
						name,
						answer.street,
						postcode,
						"Ville Fictive",
					]
				: [key, address, postcode, citycode, "", "", "0.3", "municipality", citycode];
			csv.push(
				row
					.map((field) => (/[",]/.test(field) ? `"${field.replace(/"/g, '""')}"` : field))
					.join(","),
			);
		}
		response.writeHead(200, { "content-type": "text/csv; charset=utf-8" });
		response.end(`${csv.join("\n")}\n`);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as AddressInfo;
	return {
		url: `http://127.0.0.1:${port}/geocodage/search/csv`,
		batches,
		close: () => new Promise<void>((resolve) => server.close(() => resolve())),
	};
}

/** A fictitious practitioner whose registry structure name lost the accents of her first name. */
const HELENE: Person = {
	n: 98,
	title: "DR",
	civility: "MME",
	last: "FICTIVE",
	first: "HÉLÈNE",
	profession: "10",
	activities: [
		{
			structure: {
				id: "R10999999000098",
				name: "CABINET DU DR HELENE FICTIVE",
				number: "7",
				typeCode: "R",
				typeLabel: "Rue",
				street: "DU GENERAL FICTIF",
				postcode: "75016",
				commune: "75116",
				communeLabel: "Paris 16e  Arrondissement",
				phone: "0199000198",
			},
			mode: "L",
			sector: "SA07",
			role: "FON-01",
			genre: "GENR01",
			specialty: "SM53",
		},
	],
};

const changes = (outcome: Awaited<ReturnType<typeof run>>) =>
	(outcome.stats.changes as { total: number } | undefined)?.total;

describe.skipIf(!url)("etl:fr on synthetic fixtures", () => {
	const sql = postgres(url ?? "", { max: 1, onnotice: () => {} });
	const base = fixtureDir();

	const count = async (query: string) => {
		const [row] = await sql.unsafe<{ n: number }[]>(`SELECT count(*)::integer AS n FROM ${query}`);
		return row?.n ?? 0;
	};

	beforeAll(async () => {
		await sql.unsafe(`
			TRUNCATE directory.etl_runs, directory.invalidation_outbox, directory.geocode_cache,
				directory.suppressions, directory.places RESTART IDENTITY CASCADE
		`);
	});

	afterAll(async () => {
		await sql.end();
	});

	it("imports the fixtures, then adds nurses and physiotherapists to the scope without tripping the guards", async () => {
		// A directory imported before nurses and physiotherapists were in the default scope.
		const before = await run(base, { professions: "10,40,50" });
		expect(before.status).toBe("succeeded");
		expect(
			await count("directory.practitioners WHERE id_scheme = 'RPPS' AND status = 'active'"),
		).toBe(219);
		expect(await count("directory.practitioners WHERE profession_code = '60'")).toBe(0);

		const outcome = await run(base);
		expect(outcome.status).toBe("succeeded");
		// Nothing compared with the narrower scope, and adding pages is no change to review.
		expect(outcome.guards.filter((check) => !check.ok)).toEqual([]);
		expect(outcome.guards.map((check) => check.name)).not.toContain("staging.rows");
		// Two nurses and one physiotherapist (#290).
		expect((outcome.stats.readModels as { pages: { inserted: number } }).pages.inserted).toBe(3);
		expect(outcome.stats.taxonomy).toMatchObject({
			// A pharmacist is mapped but not imported (pharmacies have pages of their own).
			outOfScopeLines: { "21": 1 },
			// A salaried nurse's two lines and a salaried physiotherapist's.
			notLiberalLines: { "60": 2, "70": 1 },
		});
		expect(
			await count("directory.practitioners WHERE id_scheme = 'RPPS' AND status = 'active'"),
		).toBe(222);
		expect(await count("directory.practitioners WHERE id_scheme = 'RPPS' AND indexable")).toBe(216);
		// The 222 practitioners and the ten establishments of FINESS+ (#323).
		expect(await count("directory.practitioner_pages")).toBe(232);
		// The locum, the registration without activity and the occupational doctor.
		expect(
			await count(
				"directory.practitioners WHERE NOT indexable AND national_id IN ('19999990096', '19999990104', '19999990112')",
			),
		).toBe(3);
		expect(await count("directory.landing_pages WHERE indexable")).toBeGreaterThan(0);
		// Six registry practitioners, and the GP placed at Ameli's address (#370).
		expect(await count("directory.practitioners WHERE ameli_matched_at IS NOT NULL")).toBe(7);
		expect(await count("directory.sites WHERE source = 'ans' AND geo_source = 'finess'")).toBe(2);
		expect(await count("directory.sites WHERE source = 'ans' AND slug IS NOT NULL")).toBe(2);
		expect(await count("directory.invalidation_outbox")).toBeGreaterThan(0);
		// Paris (75056 + postcode) and a postcode without commune both land in an arrondissement.
		const places = await sql<{ code: string }[]>`
			SELECT pl.code FROM directory.sites s JOIN directory.places pl ON pl.id = s.place_id
			WHERE s.source_key IN ('R10999999000003', 'R10999999000004') ORDER BY s.source_key
		`;
		expect(places.map((row) => row.code)).toEqual(["75106", "75112"]);
		// A structure filed under a former commune's code, with a postcode no commune has, is
		// placed in the commune that absorbed it (#261).
		const [former] = await sql<{ code: string }[]>`
			SELECT pl.code FROM directory.sites s JOIN directory.places pl ON pl.id = s.place_id
			WHERE s.source_key = 'R10999999000010'
		`;
		expect(former?.code).toBe("69029");
		expect((outcome.stats.structures as { formerCommunes: number }).formerCommunes).toBe(1);
		// The registry's "ChloE" regains the accent of the practitioner's first name.
		const [site] = await sql<{ name: string }[]>`
			SELECT name FROM directory.sites WHERE source_key = 'R10999999000004'
		`;
		expect(site?.name).toBe("Cabinet du Dr Chloé d'Essai");

		// Nurses: self-employed activities only, their own listings, Ameli as "contracted".
		const nurses = await sql<
			{ national_id: string; listing_slug: string; indexable: boolean; kinds: string[] }[]
		>`
			SELECT p.national_id, p.listing_slug, p.indexable,
				array_agg(a.practice_kind ORDER BY a.practice_kind) AS kinds
			FROM directory.practitioners p
			JOIN directory.activities a ON a.practitioner_id = p.id AND a.removed_at IS NULL
			WHERE p.profession_code = '60'
			GROUP BY p.id ORDER BY p.national_id
		`;
		expect(nurses).toEqual([
			{ national_id: fakeRpps(18), listing_slug: "infirmier", indexable: true, kinds: ["office"] },
			{
				national_id: fakeRpps(20),
				listing_slug: "infirmier-puericulteur",
				indexable: true,
				kinds: ["health_center"],
			},
		]);
		const [nurse] = await sql<{ billing_sector: string | null; carte_vitale: boolean | null }[]>`
			SELECT billing_sector, carte_vitale FROM directory.practitioners
			WHERE national_id = ${fakeRpps(18)}
		`;
		expect(nurse).toEqual({ billing_sector: "1", carte_vitale: true });
		expect(await count("directory.landing_pages WHERE listing_slug = 'infirmier'")).toBeGreaterThan(
			0,
		);
		expect(
			await count(
				`directory.search_docs sd JOIN directory.practitioners p ON p.id = sd.practitioner_id WHERE p.national_id = '${fakeRpps(18)}' AND sd.indexable`,
			),
		).toBe(1);

		// Physiotherapists (#290): self-employed activities only, their own listing, Ameli's
		// agreement; the salaried one is not imported.
		const [physio] = await sql<
			{ listing_slug: string; indexable: boolean; billing_sector: string | null }[]
		>`
			SELECT listing_slug, indexable, billing_sector FROM directory.practitioners
			WHERE national_id = ${fakeRpps(16)}
		`;
		expect(physio).toEqual({
			listing_slug: "masseur-kinesitherapeute",
			indexable: true,
			billing_sector: "1",
		});
		expect(await count(`directory.practitioners WHERE national_id = '${fakeRpps(21)}'`)).toBe(0);
		expect(
			await count("directory.landing_pages WHERE listing_slug = 'masseur-kinesitherapeute'"),
		).toBeGreaterThan(0);

		// The registry publishes no phone for his practice: the page shows Ameli's for him at the
		// same street ("7 R DE LA REEDUCATION" for "7 Rue de la Rééducation"), with its source.
		const [page] = await sql<{ site: { phone: string; phoneKind: string; phoneSource: string } }[]>`
			SELECT pg.payload->'activities'->0->'site' AS site
			FROM directory.practitioner_pages pg
			JOIN directory.practitioners p ON p.id = pg.practitioner_id
			WHERE p.national_id = ${fakeRpps(16)}
		`;
		expect(page?.site).toMatchObject({
			phone: "+33199000116",
			phoneKind: "direct",
			phoneSource: "ameli",
		});
		// Camille Exemple's Ameli row gives her practice's street too, but the registry publishes
		// that practice's phone: her page keeps it, without a source of its own.
		const [registry] = await sql<{ site: Record<string, unknown> }[]>`
			SELECT pg.payload->'activities'->0->'site' AS site
			FROM directory.practitioner_pages pg
			JOIN directory.practitioners p ON p.id = pg.practitioner_id
			WHERE p.national_id = ${fakeRpps(1)}
		`;
		expect(registry?.site.phone).toBe("+33199000101");
		expect(registry?.site).not.toHaveProperty("phoneSource");
		expect((outcome.stats.ameli as { phones: { byProfession: unknown } }).phones).toMatchObject({
			byProfession: { "70": { practitioners: 1, registry: 0, ameliOnly: 1 } },
		});
	});

	it("resolves only corroborated historical commune successors after direct and current former codes", async () => {
		const rollback = new Error("rollback historical placement test");
		await expect(
			sql.begin(async (tx) => {
				await tx`
					UPDATE directory.stg_ans_activities SET postcode = '69500'
					WHERE structure_id = 'R10999999000010'
				`;
				await tx`
					UPDATE directory.stg_ans_activities SET commune_code = '69998', postcode = '69990', commune_label = 'Unknown'
					WHERE structure_id = 'R10999999000004'
				`;
				const result = await stageSites(
					tx,
					new Map(),
					new Map([
						["69999", "69029"],
						["69998", "69029"],
						["75056", "69029"],
					]),
				);
				expect(result.historicalCommunes).toBe(1);
				const placed = await tx<{ structure_id: string; code: string | null }[]>`
					SELECT s.structure_id, p.code FROM run_sites s
					LEFT JOIN directory.places p ON p.id = s.place_id
					WHERE s.structure_id IN ('R10999999000003', 'R10999999000004', 'R10999999000010')
					ORDER BY s.structure_id
				`;
				expect(placed).toEqual([
					{ structure_id: "R10999999000003", code: "75106" },
					{ structure_id: "R10999999000004", code: null },
					{ structure_id: "R10999999000010", code: "69029" },
				]);
				throw rollback;
			}),
		).rejects.toBe(rollback);
	});

	it("applies the same corroborated historical placement to FINESS establishments", async () => {
		const rollback = new Error("rollback FINESS historical placement test");
		await expect(
			sql.begin(async (tx) => {
				await tx`
					UPDATE directory.stg_finess SET commune_code = '69997', postcode = '69500'
					WHERE finess_et = '759999101'
				`;
				await tx`
					UPDATE directory.stg_finess SET commune_code = '69996', postcode = '69990'
					WHERE finess_et = '759999102'
				`;
				const result = await mergeFinessEstablishments(
					tx,
					{ runId: 1, country: "FR", professions: ["10"], department: null },
					new Map(),
					new Map([
						["69997", "69029"],
						["69996", "69029"],
					]),
				);
				expect(result.historicalCommunes).toBe(1);
				const placed = await tx<{ finess_et: string; code: string | null }[]>`
					SELECT e.finess_et, p.code FROM run_establishments e
					LEFT JOIN directory.places p ON p.id = e.place_id
					WHERE e.finess_et IN ('759999101', '759999102', '759999103')
					ORDER BY e.finess_et
				`;
				expect(placed).toEqual([
					{ finess_et: "759999101", code: "69029" },
					{ finess_et: "759999102", code: null },
					{ finess_et: "759999103", code: "75113" },
				]);
				throw rollback;
			}),
		).rejects.toBe(rollback);
	});

	it("skips unchanged sources, and a forced rerun changes nothing", async () => {
		expect((await run(base)).status).toBe("skipped");
		const forced = await run(base, { force: true });
		expect(forced.status).toBe("succeeded");
		expect(changes(forced)).toBe(0);
	});

	it("dry-runs without writing", async () => {
		const before = await count("directory.practitioners");
		const dir = fixtureDir([
			...PEOPLE,
			{
				n: 99,
				title: "DR",
				civility: "M",
				last: "NOUVEAU",
				first: "OSCAR",
				profession: "10",
				activities: [{}],
			},
		]);
		const outcome = await run(dir, { "dry-run": true });
		expect(outcome.status).toBe("dry_run");
		expect((outcome.stats.practitioners as { inserted: number }).inserted).toBe(1);
		expect(await count("directory.practitioners")).toBe(before);
	});

	it("aborts on a truncated source file and commits nothing", async () => {
		const dir = fixtureDir();
		const path = join(dir, "personne-activite.txt");
		const content = readFileSync(path, "utf8");
		writeFileSync(path, content.slice(0, Math.floor(content.length * 0.6)));
		const pages = await count("directory.practitioner_pages");
		const outcome = await run(dir);
		expect(outcome.status).toBe("failed");
		expect(
			outcome.guards.find((check) => check.name === "personneActivite.final_newline")?.ok,
		).toBe(false);
		expect(await count("directory.practitioner_pages")).toBe(pages);
		expect(
			await count("directory.practitioners WHERE id_scheme = 'RPPS' AND status = 'active'"),
		).toBe(222);
	});

	it("removes a practitioner after two consecutive runs without them", async () => {
		const gone = fakeRpps(2);
		const dir = fixtureDir(PEOPLE.filter((person) => person.n !== 2));
		const first = await run(dir);
		expect(first.status).toBe("succeeded");
		const [afterFirst] = await sql<{ status: string; missing_runs: number }[]>`
			SELECT status, missing_runs FROM directory.practitioners WHERE national_id = ${gone}
		`;
		expect(afterFirst).toEqual({ status: "active", missing_runs: 1 });

		const second = await run(dir, { force: true });
		expect(second.status).toBe("succeeded");
		const [removed] = await sql<{ status: string }[]>`
			SELECT status FROM directory.practitioners WHERE national_id = ${gone}
		`;
		expect(removed?.status).toBe("removed");
		expect(
			await count(
				`directory.practitioner_pages pg JOIN directory.practitioners p ON p.id = pg.practitioner_id WHERE p.national_id = '${gone}'`,
			),
		).toBe(0);
	});

	it("blocks a run that would modify more than 10% of the pages until approved", async () => {
		const people = [...CASES.filter((person) => person.n !== 2), ...fillerPeople(200, 3)];
		const dir = fixtureDir(people);
		const blocked = await run(dir);
		expect(blocked.status).toBe("blocked");
		expect(blocked.guards.find((check) => check.name === "breaker.modified")?.ok).toBe(false);
		// Rolled back: the old phone numbers are still there.
		expect(await count("directory.sites WHERE phone LIKE '+3319902%'")).toBe(200);

		expect(await run(dir, { approve: "999999" }).catch((error: Error) => error.message)).toMatch(
			/does not exist/,
		);
		const approved = await run(dir, { approve: String(blocked.runId) });
		expect(approved.status).toBe("succeeded");
		expect(await count("directory.sites WHERE phone LIKE '+3319903%'")).toBe(200);
	});

	it("drops a suppressed practitioner's lines before staging and deletes what was stored", async () => {
		const target = fakeRpps(3);
		const [before] = await sql<{ id: number }[]>`
			SELECT id FROM directory.practitioners WHERE national_id = ${target}
		`;
		const id = before?.id ?? 0;
		expect(await count(`directory.activities WHERE practitioner_id = ${id}`)).toBeGreaterThan(0);
		// Added by hand, as an operator may: the next import deletes the rest.
		await sql`
			INSERT INTO directory.suppressions (national_id, reason) VALUES (${target}, 'objection (test)')
		`;
		const people = [...CASES.filter((person) => person.n !== 2), ...fillerPeople(200, 3)];
		for (const round of [1, 2]) {
			const outcome = await run(fixtureDir(people), { force: true });
			expect(outcome.status, `import ${round}`).toBe("succeeded");
			// Every line of the person is dropped while parsing, counted per country.
			const lines = (outcome.stats.suppressedLines as SuppressedLinesSummary).FR;
			expect(lines).toMatchObject({ idScheme: "RPPS", ids: 1 });
			expect(lines?.byFile.personneActivite).toBeGreaterThan(0);
			expect(await count(`directory.stg_ans_activities WHERE rpps = '${target}'`)).toBe(0);
			expect(await count(`directory.stg_ans_qualifications WHERE rpps = '${target}'`)).toBe(0);
			// What the earlier imports stored is deleted by the first one, and never comes back.
			expect(outcome.stats.suppressions).toMatchObject({ deleted: round === 1 ? 1 : 0 });
			expect(await count(`directory.practitioners WHERE national_id = '${target}'`)).toBe(0);
			for (const table of [
				"activities",
				"practitioner_qualifications",
				"practitioner_pages",
				"search_docs",
			]) {
				expect(await count(`directory.${table} WHERE practitioner_id = ${id}`), table).toBe(0);
			}
			expect(await count(`directory.suppressions WHERE national_id = '${target}'`)).toBe(1);
		}
	});

	it("never overwrites practitioner-owned data", async () => {
		const [person] = await sql<{ id: number }[]>`
			SELECT id FROM directory.practitioners WHERE national_id = ${fakeRpps(1)}
		`;
		await sql`
			INSERT INTO directory.practitioner_profiles (practitioner_id, headline, languages, published_at)
			VALUES (${person?.id ?? 0}, 'Owner headline', '{fr,en}', now())
		`;
		await sql`UPDATE directory.practitioners SET claim_status = 'claimed' WHERE id = ${person?.id ?? 0}`;
		const people = [...CASES.filter((p) => p.n !== 2), ...fillerPeople(200, 3)];
		const outcome = await run(fixtureDir(people), { force: true });
		expect(outcome.status).toBe("succeeded");
		const [after] = await sql<
			{ headline: string; claim_status: string; payload_headline: string }[]
		>`
			SELECT pr.headline, p.claim_status, pg.payload -> 'profile' ->> 'headline' AS payload_headline
			FROM directory.practitioners p
			JOIN directory.practitioner_profiles pr ON pr.practitioner_id = p.id
			JOIN directory.practitioner_pages pg ON pg.practitioner_id = p.id
			WHERE p.id = ${person?.id ?? 0}
		`;
		expect(after).toEqual({
			headline: "Owner headline",
			claim_status: "claimed",
			payload_headline: "Owner headline",
		});
	});

	it("keeps a page withheld by a removal request hidden, and never clears the request", async () => {
		const target = fakeRpps(4);
		await sql`
			UPDATE directory.practitioners SET withheld_at = now(), indexable = false
			WHERE national_id = ${target}
		`;
		const people = [...CASES.filter((p) => p.n !== 2), ...fillerPeople(200, 3)];
		const outcome = await run(fixtureDir(people), { force: true });
		expect(outcome.status).toBe("succeeded");
		const [row] = await sql<{ indexable: boolean; withheld: boolean; page_indexable: boolean }[]>`
			SELECT p.indexable, p.withheld_at IS NOT NULL AS withheld, pg.indexable AS page_indexable
			FROM directory.practitioners p
			JOIN directory.practitioner_pages pg ON pg.practitioner_id = p.id
			WHERE p.national_id = ${target}
		`;
		expect(row).toEqual({ indexable: false, withheld: true, page_indexable: false });
		expect(
			await count(
				`directory.search_docs sd JOIN directory.practitioners p ON p.id = sd.practitioner_id WHERE p.national_id = '${target}' AND sd.indexable`,
			),
		).toBe(0);
	});
	it("restores own-name accents and displays the geocoder's street names, idempotently", async () => {
		const geocoder = await startMockGeocoder();
		try {
			const people = [...CASES.filter((p) => p.n !== 2), ...fillerPeople(200, 3), HELENE];
			const dir = fixtureDir(people);
			const first = await runOnline(dir, geocoder.url);
			expect(first.status).toBe("succeeded");
			// Every cached address was geocoded again, once, for its label.
			expect(geocoder.batches.length).toBe(1);
			expect(await count("directory.geocode_cache WHERE NOT with_labels")).toBe(0);
			const labelled = await count("directory.sites WHERE geo_address_line IS NOT NULL");
			expect(labelled).toBeGreaterThanOrEqual(3);

			const sites = await sql<
				{
					source_key: string;
					name: string;
					address_line: string;
					geo_label: string | null;
					geo_address_line: string | null;
				}[]
			>`
				SELECT source_key, name, address_line, geo_label, geo_address_line
				FROM directory.sites
				WHERE source_key IN ('R10999999000002', 'R10999999000098', 'R10999999000005',
					'R10999999000006', 'R10999999000004')
				ORDER BY source_key
			`;
			const bySite = Object.fromEntries(sites.map((site) => [site.source_key, site]));
			// The registry wrote "HELENE"; the practitioner's own name has the accents.
			expect(bySite.R10999999000098?.name).toBe("Cabinet du Dr Hélène Fictive");
			expect(bySite.R10999999000098).toMatchObject({
				address_line: "7 Rue du General Fictif",
				geo_address_line: "7 Rue du Général Fictif",
				geo_label: "7 Rue du Général Fictif 75016 Ville Fictive",
			});
			expect(bySite.R10999999000002).toMatchObject({
				address_line: "3 bis Avenue du Specimen",
				geo_address_line: "3 bis Avenue du Spécimen",
			});
			// Another commune code and a low score: nothing stored, the registry text is shown.
			expect(bySite.R10999999000005).toMatchObject({ geo_label: null, geo_address_line: null });
			expect(bySite.R10999999000006).toMatchObject({ geo_label: null, geo_address_line: null });
			// A sure match on another street: the label is kept, the registry's line is shown.
			expect(bySite.R10999999000004?.geo_label).not.toBeNull();
			expect(bySite.R10999999000004?.geo_address_line).toBeNull();

			// The read models print the BAN's street name.
			const [page] = await sql<{ lines: string[] }[]>`
				SELECT array_agg(a ->> 'addressLine' ORDER BY a ->> 'addressLine') AS lines
				FROM directory.practitioner_pages pg
				JOIN directory.practitioners p ON p.id = pg.practitioner_id,
					jsonb_path_query(pg.payload, '$.activities[*].site') AS a
				WHERE p.national_id = ${fakeRpps(98)}
			`;
			expect(page?.lines).toEqual(["7 Rue du Général Fictif"]);
			const [doc] = await sql<{ line: string }[]>`
				SELECT sd.payload -> 'site' ->> 'addressLine' AS line
				FROM directory.search_docs sd
				JOIN directory.practitioners p ON p.id = sd.practitioner_id
				WHERE p.national_id = ${fakeRpps(98)}
			`;
			expect(doc?.line).toBe("7 Rue du Général Fictif");

			// Rerun online and offline: nothing to geocode, nothing changes.
			const again = await runOnline(dir, geocoder.url, { force: true });
			expect(again.status).toBe("succeeded");
			expect(geocoder.batches.length).toBe(1);
			expect(changes(again)).toBe(0);
			const offline = await run(dir, { force: true });
			expect(offline.status).toBe("succeeded");
			expect(changes(offline)).toBe(0);
			expect(await count("directory.sites WHERE geo_address_line IS NOT NULL")).toBe(labelled);
		} finally {
			await geocoder.close();
		}
	});
	it("keeps only the suppressions of removed pages through later imports, until withdrawn", async () => {
		// The web app's two ways out (apps/web/src/server/gdpr/service.ts), written as it writes
		// them: an objection to an unclaimed page (withheld at once; once an administrator confirms
		// it, a suppression and the purge) and the owner removing their claimed page.
		const objecting = fakeRpps(7);
		const owner = fakeRpps(6);
		const people = [...CASES.filter((p) => p.n !== 2), ...fillerPeople(200, 3), HELENE];
		const state = (rpps: string) => sql<
			{
				id: number;
				status: string;
				indexable: boolean;
				withheld: boolean;
				claim: string;
				refreshed: boolean;
				pages: number;
				docs: number;
				activities: number;
			}[]
		>`
			SELECT p.id, p.status, p.indexable, p.withheld_at IS NOT NULL AS withheld,
				p.claim_status AS claim, p.source_hash IS NOT NULL AS refreshed,
				(SELECT count(*)::integer FROM directory.practitioner_pages pg
					WHERE pg.practitioner_id = p.id AND pg.indexable) AS pages,
				(SELECT count(*)::integer FROM directory.search_docs sd
					WHERE sd.practitioner_id = p.id AND sd.indexable) AS docs,
				(SELECT count(*)::integer FROM directory.activities a
					WHERE a.practitioner_id = p.id) AS activities
			FROM directory.practitioners p WHERE p.national_id = ${rpps}
		`;

		// While the objection is checked: hidden by every import, never cleared by one.
		await sql`
			UPDATE directory.practitioners SET withheld_at = now(), indexable = false
			WHERE national_id = ${objecting}
		`;
		expect((await run(fixtureDir(people), { force: true })).status).toBe("succeeded");
		expect((await state(objecting))[0]).toMatchObject({
			withheld: true,
			indexable: false,
			pages: 0,
			docs: 0,
		});

		// Confirmed, and the owner's own removal: a suppression each, then the purge.
		await sql`
			INSERT INTO directory.organization (id, name, slug)
			VALUES ('org-etl-owner', 'Cabinet Témoin', 'cabinet-etl-owner')
			ON CONFLICT (id) DO NOTHING
		`;
		await sql`
			UPDATE directory.practitioners SET claim_status = 'claimed', owner_org_id = 'org-etl-owner'
			WHERE national_id = ${owner}
		`;
		await sql`
			INSERT INTO directory.suppressions (country, id_scheme, national_id, reason, created_by)
			VALUES ('FR', 'RPPS', ${objecting}, 'objection', 'admin-test'),
				('FR', 'RPPS', ${owner}, 'owner', 'owner-test')
		`;
		const ids = [(await state(objecting))[0]?.id ?? 0, (await state(owner))[0]?.id ?? 0];
		const [purge] = await sql<{ result: { deleted: number; kept: number; tags: string[] } }[]>`
			SELECT directory.purge_suppressed_practitioners(${ids}::integer[]) AS result
		`;
		// The unclaimed page goes; the claimed one stays a bare row its owner can restore.
		expect(purge?.result).toMatchObject({ deleted: 1, kept: 1 });
		expect(purge?.result.tags).toEqual(
			expect.arrayContaining([`practitioner:${ids[0]}`, `practitioner:${ids[1]}`]),
		);
		expect(purge?.result.tags.some((tag) => tag.startsWith("listing:"))).toBe(true);

		for (let round = 1; round <= 2; round++) {
			const outcome = await run(fixtureDir(people), { force: true });
			expect(outcome.status, `import ${round}`).toBe("succeeded");
			// Both (and the suppression of the test above) are dropped before staging.
			expect((outcome.stats.suppressedLines as SuppressedLinesSummary).FR?.ids).toBe(3);
			expect(outcome.stats.suppressions).toMatchObject({ deleted: 0, lifted: 0 });
			expect(await count(`directory.practitioners WHERE national_id = '${objecting}'`)).toBe(0);
			expect((await state(owner))[0], `import ${round}`).toMatchObject({
				status: "suppressed",
				indexable: false,
				claim: "claimed",
				refreshed: false,
				pages: 0,
				docs: 0,
				activities: 0,
			});
		}

		// Withdrawn: the suppressions go, and the next import brings both pages back.
		await sql`DELETE FROM directory.suppressions WHERE national_id IN (${objecting}, ${owner})`;
		const back = await run(fixtureDir(people), { force: true });
		expect(back.status).toBe("succeeded");
		expect(back.stats.suppressions).toMatchObject({ lifted: 1 });
		for (const rpps of [objecting, owner]) {
			expect((await state(rpps))[0], rpps).toMatchObject({
				status: "active",
				indexable: true,
				withheld: false,
				refreshed: true,
				pages: 1,
				docs: 1,
				activities: 1,
			});
		}
		expect((await state(owner))[0]?.claim).toBe("claimed");
		await sql`
			UPDATE directory.practitioners SET claim_status = 'unclaimed', owner_org_id = NULL
			WHERE national_id = ${owner}
		`;
		await sql`DELETE FROM directory.organization WHERE id = 'org-etl-owner'`;
	});
});

/** A stand-in for the app's `/api/revalidate`: records the tags of every request. */
async function startRevalidateMock() {
	const requests: string[][] = [];
	const server = createServer((request, response) => {
		let body = "";
		request.on("data", (chunk) => {
			body += chunk;
		});
		request.on("end", () => {
			requests.push((JSON.parse(body) as { tags: string[] }).tags);
			response.writeHead(200, { "content-type": "application/json" });
			response.end(JSON.stringify({ revalidated: requests.at(-1)?.length ?? 0 }));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as AddressInfo;
	return {
		url: `http://127.0.0.1:${port}`,
		requests,
		close: () => new Promise<void>((resolve) => server.close(() => resolve())),
	};
}

describe.skipIf(!url)("outbox drain against the database", () => {
	const sql = postgres(url ?? "", { max: 1, onnotice: () => {} });
	const secret = "etl-test-only-revalidate-secret-0123456789";

	afterAll(async () => {
		await sql`TRUNCATE directory.invalidation_outbox`;
		await sql.end();
	});

	const enqueue = (tags: string[]) => sql`
		INSERT INTO directory.invalidation_outbox (tag) SELECT unnest(${tags}::text[])
		ON CONFLICT (tag) DO NOTHING
	`;

	it("sends the sitemaps' tag with any change, precise or coarse (#97)", async () => {
		const app = await startRevalidateMock();
		try {
			await sql`TRUNCATE directory.invalidation_outbox`;
			const empty = await drainOutbox(sql, { appUrl: app.url, secret });
			expect(empty).toMatchObject({ pending: 0, status: "done" });
			expect(app.requests).toEqual([]);

			// Precise tags never match the sitemap queries' tags: `sitemap` goes with them, and so
			// does the market's tag (#275).
			await enqueue(["practitioner:12", "listing:medecin-generaliste:fr"]);
			const precise = await drainOutbox(sql, { appUrl: app.url, secret });
			expect(precise).toMatchObject({ coarse: false, status: "done", sent: 4 });
			expect(app.requests.flat().sort()).toEqual([
				"listing:medecin-generaliste:fr",
				"market:fr",
				"practitioner:12",
				"sitemap",
			]);

			// A national import: the coarse tags of every kind, and `sitemap` as it is.
			app.requests.length = 0;
			await enqueue([
				...Array.from({ length: COARSE_TAG_THRESHOLD + 1 }, (_, i) => `practitioner:${i + 1}`),
				"listing:medecin-generaliste:75",
				"place:75",
				"site:3",
			]);
			const coarse = await drainOutbox(sql, { appUrl: app.url, secret });
			expect(coarse).toMatchObject({ coarse: true, status: "done" });
			expect(app.requests).toHaveLength(1);
			// The derived market and hub tags go coarse with the others.
			expect(app.requests[0]?.filter((tag) => !/^(market|hub):/.test(tag)).sort()).toEqual([
				"listing:*",
				"place:*",
				"practitioner:*",
				"site:*",
				"sitemap",
			]);
			expect(app.requests[0]).toContain("hub:*");
			expect(app.requests[0]?.every((tag) => tag === "sitemap" || tag.endsWith(":*"))).toBe(true);
			const [left] = await sql<{ n: number }[]>`
				SELECT count(*)::integer AS n FROM directory.invalidation_outbox
			`;
			expect(left?.n).toBe(0);
		} finally {
			await app.close();
		}
	});

	it("keeps the sitemaps' tag for the next drain when the app is unreachable", async () => {
		await sql`TRUNCATE directory.invalidation_outbox`;
		// No such practitioner: no market tag is derived from it.
		await enqueue(["practitioner:999999999"]);
		const result = await drainOutbox(sql, { appUrl: null, secret: null });
		expect(result).toMatchObject({ status: "skipped", pending: 2 });
		const rows = await sql<{ tag: string }[]>`
			SELECT tag FROM directory.invalidation_outbox ORDER BY tag
		`;
		expect(rows.map((row) => row.tag)).toEqual(["practitioner:999999999", "sitemap"]);
	});

	// #275: the views that sum up a market or a place carry no precise tag; below the coarse
	// threshold only these derived tags reach them.
	it("derives the market and hub tags of what the pending tags changed", async () => {
		const [commune] = await sql<{ id: number; department_id: number }[]>`
			SELECT c.id, d.id AS department_id FROM directory.places c
			JOIN directory.places d ON d.country = c.country AND d.kind = 'department'
				AND d.code = c.department_code
			WHERE c.country = 'FR' AND c.kind = 'commune'
			LIMIT 1
		`;
		// A site's market is its place's, whatever its country_code (French sites may carry 99000
		// there): one such site first, if the fixtures have one.
		const [site] = await sql<{ id: number; country: string }[]>`
			SELECT s.id, lower(pl.country) AS country FROM directory.sites s
			JOIN directory.places pl ON pl.id = s.place_id
			ORDER BY coalesce(s.country_code, '') ~ '^[A-Z]{2}$', s.id
			LIMIT 1
		`;
		expect(commune).toBeDefined();
		expect(site).toBeDefined();
		const app = await startRevalidateMock();
		try {
			await sql`TRUNCATE directory.invalidation_outbox`;
			await enqueue([
				`listing:pharmacie:${commune?.department_id}`,
				"listing:kardiologie:at",
				`place:${commune?.id}`,
				`site:${site?.id}`,
				"practitioner:999999999",
				// Coarse tags name no market or place.
				"listing:*",
			]);
			const result = await drainOutbox(sql, { appUrl: app.url, secret });
			expect(result).toMatchObject({ status: "done", coarse: false });
			const sent = app.requests.flat();
			expect(sent).toEqual(
				expect.arrayContaining([
					"market:fr",
					"market:at",
					`market:${site?.country}`,
					`hub:${commune?.department_id}`,
					`hub:${commune?.id}`,
				]),
			);
			expect(sent.filter((tag) => tag.startsWith("market:")).sort()).toEqual(
				[...new Set(["market:at", "market:fr", `market:${site?.country}`])].sort(),
			);
			expect(sent.filter((tag) => tag.startsWith("hub:")).sort()).toEqual(
				[`hub:${commune?.department_id}`, `hub:${commune?.id}`].sort(),
			);
		} finally {
			await app.close();
		}
	});

	it("enqueues a market's tags on demand (`etl:outbox --markets`)", async () => {
		await sql`TRUNCATE directory.invalidation_outbox`;
		expect(await enqueueMarketTags(sql, ["NL", "be", "nl"])).toBe(2);
		const rows = await sql<{ tag: string }[]>`
			SELECT tag FROM directory.invalidation_outbox ORDER BY tag
		`;
		expect(rows.map((row) => row.tag)).toEqual(["market:be", "market:nl"]);
		await sql`TRUNCATE directory.invalidation_outbox`;
	});
});
