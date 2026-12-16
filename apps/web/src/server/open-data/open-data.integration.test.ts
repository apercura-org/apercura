/**
 * The monthly edition of the open data files, against a real, migrated database of its own
 * (DATABASE_URL_TEST) and a storage in memory: who is in the files and who is not, a run that
 * stops halfway, what an objection withdraws. Synthetic rows only; skipped when the variable is unset.
 */
import { createHash } from "node:crypto";
import { createDb, type Database } from "@apercura/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getStorage, memoryDriver, type StorageDriver, setStorage } from "~/server/storage";
import { isolatedDatabase } from "~/test/isolated-database";
import { runOpenData } from "./job";
import { publishedEdition, publishedFile } from "./read";

const url = process.env.DATABASE_URL_TEST;

const DECEMBER = Date.parse("2026-12-10T10:00:00Z");
const HOUR = 3_600_000;
/** Smaller than the number of establishments: several batches are read. */
const BATCH = 4;
const PLAIN = 11;

const finessOf = (index: number) => `7599${String(index).padStart(5, "0")}`;

describe.skipIf(!url)("open data files (database)", () => {
	const isolated = isolatedDatabase("open_data");
	let db: Database;
	let placeId = 0;

	/** An establishment as the import writes it, then what `with` changes. */
	async function establishment(
		finess: string,
		name: string,
		options: { status?: string; indexable?: boolean; geoSource?: string; care?: string[] } = {},
	) {
		const sql = db.$client;
		const [site] = await sql<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, finess_et, finess_name,
				finess_category_code, address_line, postcode, commune_label, country_code, place_id,
				location, geo_source, geo_precision, phone, email, ameli_specialties)
			VALUES ('finess', ${finess}, 'health_center', ${name}, ${finess}, ${name}, '620',
				'1 RUE FICTIVE', '75013', 'PARIS', 'FR', ${placeId},
				ST_SetSRID(ST_MakePoint(2.35, 48.83), 4326)::geography,
				${options.geoSource ?? "finess"}, 'address', '+33100000000', 'contact@example.test',
				${options.care ?? null})
			RETURNING id
		`;
		const [page] = await sql<{ id: number }[]>`
			INSERT INTO directory.practitioners (country, id_scheme, national_id, first_name, last_name,
				first_name_source, last_name_source, profession_code, listing_slug, slug, status, indexable)
			VALUES ('FR', 'FR-FINESS', ${finess}, '', ${name}, '', ${name}, 'FR_PHARMACY', 'pharmacie',
				${`etablissement-${finess}`}, ${options.status ?? "active"}, ${options.indexable ?? true})
			RETURNING id
		`;
		await sql`
			INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind,
				is_primary)
			VALUES (${page?.id ?? 0}, ${site?.id ?? 0}, 'finess', ${finess}, 'health_center', true)
		`;
		return page?.id ?? 0;
	}

	const textOf = (storage: ReturnType<typeof memoryDriver>, edition: string, file: string) =>
		new TextDecoder().decode(storage.objects.get(`open-data/fr/${edition}/${file}`));
	const run = (storage: StorageDriver | null, nowMs = DECEMBER) =>
		runOpenData(db, storage, nowMs, BATCH);
	/** Every published edition, offered for download or not. */
	const editions = async () => {
		const rows = await db.$client<{ edition: string }[]>`
			SELECT edition FROM directory.open_data_editions WHERE status = 'published' ORDER BY edition
		`;
		return rows.map((row) => row.edition);
	};

	beforeAll(async () => {
		db = createDb({ url: await isolated.create(), max: 4 });
		const sql = db.$client;
		await sql`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code, region_code)
			VALUES ('FR', 'region', '11', 'Île-de-France', 'ile-de-france', NULL, '11'),
				('FR', 'department', '75', 'Paris', '75-paris', '75', '11')
		`;
		const [place] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code, region_code)
			VALUES ('FR', 'arrondissement', '75113', 'Paris 13e Arrondissement', 'paris-13e', '75', '11')
			RETURNING id
		`;
		placeId = place?.id ?? 0;
		for (let index = 0; index < PLAIN; index += 1) {
			await establishment(finessOf(index), `PHARMACIE FICTIVE ${index}`);
		}
		await establishment("759910001", "=CMD()", { care: ["medecin-generaliste", "sage-femme"] });
		await establishment("759910002", "PHARMACIE AU CENTRE", { geoSource: "centroid" });
		await establishment("759910003", "PHARMACIE GEOCODEE", { geoSource: "geocoder" });

		// Absent: an objection being checked, one confirmed whose row outlived it, a closed
		// establishment, one out of the listings, one whose place its owner hides.
		const withheld = await establishment("759920001", "PHARMACIE OPPOSITION EN COURS");
		await sql`UPDATE directory.practitioners SET withheld_at = now() WHERE id = ${withheld}`;
		await establishment("759920002", "PHARMACIE OPPOSITION CONFIRMEE");
		await sql`
			INSERT INTO directory.suppressions (country, id_scheme, national_id, reason)
			VALUES ('FR', 'FR-FINESS', '759920002', 'objection')
		`;
		await establishment("759920003", "PHARMACIE FERMEE", { status: "removed", indexable: false });
		await establishment("759920004", "PHARMACIE HORS LISTES", { indexable: false });
		const hidden = await establishment("759920005", "PHARMACIE LIEU MASQUE");
		await sql`UPDATE directory.activities SET hidden = true WHERE practitioner_id = ${hidden}`;

		// What an owner states on a page in the files.
		const [claimed] = await sql<{ id: number }[]>`
			SELECT id FROM directory.practitioners WHERE national_id = ${finessOf(0)}
		`;
		await sql`
			INSERT INTO directory.practitioner_profiles (practitioner_id, bio, website, phone, published_at)
			VALUES (${claimed?.id ?? 0}, 'TEXTE DU TITULAIRE', 'https://titulaire.example.test',
				'+33199999999', now())
		`;
		// A practitioner of the register, who is in no file.
		await sql`
			INSERT INTO directory.practitioners (country, id_scheme, national_id, first_name, last_name,
				first_name_source, last_name_source, profession_code, slug, status, indexable)
			VALUES ('FR', 'RPPS', '19999990013', 'Camille', 'Exemple', 'CAMILLE', 'EXEMPLE', '10',
				'camille-exemple-19999990013', 'active', true)
		`;
	});

	beforeEach(async () => {
		vi.stubEnv("FEATURE_OPEN_DATA", "true");
		vi.stubEnv("APP_URL", "https://apercura.example.org");
		await db.$client`DELETE FROM directory.open_data_editions WHERE country = 'FR'`;
		await db.$client`DELETE FROM directory.etl_runs WHERE source = 'fr'`;
		await db.$client`
			INSERT INTO directory.etl_runs (source, status, scope, files, finished_at)
			VALUES ('fr', 'succeeded', '{}'::jsonb,
				'{"finess":{"lastModified":"Wed, 02 Dec 2026 04:00:00 GMT"}}'::jsonb,
				'2026-12-03T02:00:00Z')
		`;
	});

	afterAll(async () => {
		vi.unstubAllEnvs();
		setStorage(undefined);
		await db?.close();
		await isolated.drop();
	});

	it("writes nothing with the feature off, without a storage or before the first import", async () => {
		const storage = memoryDriver();
		vi.stubEnv("FEATURE_OPEN_DATA", "");
		expect(await run(storage)).toBeNull();
		vi.stubEnv("FEATURE_OPEN_DATA", "true");
		expect(await run(null)).toBeNull();
		await db.$client`DELETE FROM directory.etl_runs WHERE source = 'fr'`;
		expect(await run(storage)).toEqual({ published: null, deleted: 0 });
		expect(storage.objects.size).toBe(0);
	});

	it("publishes the establishments, batch after batch, and describes the files", async () => {
		const storage = memoryDriver();
		expect(await run(storage)).toEqual({ published: "2026-12", deleted: 0 });
		const csv = textOf(storage, "2026-12", "establishments.csv");
		const lines = csv.trimEnd().split("\r\n");
		expect(lines).toHaveLength(1 + PLAIN + 3);
		expect(lines[0]).toMatch(/^finess,name,kind,/);
		expect(lines[1]).toBe(
			`${finessOf(0)},PHARMACIE FICTIVE 0,pharmacie,620,1 RUE FICTIVE,75013,PARIS,75113,Paris 13e Arrondissement,75,Paris,11,Île-de-France,48.83,2.35,establishment,,https://apercura.example.org/fr/etablissement/etablissement-${finessOf(0)},2026-12-02`,
		);
		expect(new Set(lines.map((line) => line.slice(0, 9))).size).toBe(lines.length);

		const geojson = JSON.parse(textOf(storage, "2026-12", "establishments.geojson"));
		expect(geojson.features).toHaveLength(PLAIN + 3);

		const edition = await publishedEdition(db);
		expect(edition).toMatchObject({
			edition: "2026-12",
			rowCount: PLAIN + 3,
			sourceDate: "2026-12-02",
			publishedOn: "2026-12-10",
		});
		for (const file of edition?.files ?? []) {
			const bytes = storage.objects.get(`open-data/fr/2026-12/${file.name}`) as Uint8Array;
			expect(file.bytes, file.name).toBe(bytes.byteLength);
			expect(file.sha256, file.name).toBe(createHash("sha256").update(bytes).digest("hex"));
		}
		const description = JSON.parse(textOf(storage, "2026-12", "datapackage.json"));
		expect(description.sources[0]).toMatchObject({ date: "2026-12-02", licence: "etalab-2.0" });
		expect(description.resources[0].hash).toBe(`sha256:${edition?.files[0]?.sha256}`);

		// The month's edition is made once.
		expect(await run(memoryDriver(), DECEMBER + 24 * HOUR)).toEqual({
			published: null,
			deleted: 0,
		});
	});

	it("leaves out who objected, who is hidden, what an owner added, and every person", async () => {
		const storage = memoryDriver();
		await run(storage);
		for (const file of ["establishments.csv", "establishments.geojson"]) {
			const text = textOf(storage, "2026-12", file);
			expect(text, file).not.toMatch(/7599200\d\d/);
			expect(text, file).not.toMatch(/OPPOSITION|FERMEE|HORS LISTES|LIEU MASQUE/);
			expect(text, file).not.toMatch(/TITULAIRE|titulaire|\+33|@/);
			expect(text, file).not.toMatch(/Exemple|EXEMPLE|19999990013/);
		}
	});

	it("neutralises formulas, and gives only the points it may", async () => {
		const storage = memoryDriver();
		await run(storage);
		const line = (finess: string) =>
			textOf(storage, "2026-12", "establishments.csv")
				.split("\r\n")
				.find((row) => row.startsWith(finess));
		expect(line("759910001")).toContain("759910001,'=CMD(),pharmacie");
		expect(line("759910001")).toContain(",medecin-generaliste|sage-femme,");
		expect(line("759910002")).toContain(",48.83,2.35,commune,");
		expect(line("759910003")).toContain(",Île-de-France,,,,,https://");
	});

	it("keeps the previous edition when a run stops halfway, and tries again later", async () => {
		const storage = memoryDriver();
		const november = Date.parse("2026-11-10T10:00:00Z");
		await run(storage, november);
		const kept = textOf(storage, "2026-11", "establishments.csv");

		const broken: StorageDriver = {
			...storage,
			putStream: async (key, chunks, contentType) => {
				if (key.endsWith(".csv")) return storage.putStream(key, chunks, contentType);
				for await (const _chunk of chunks) throw new Error("storage lost");
			},
		};
		await expect(run(broken)).rejects.toThrow("storage lost");
		expect(await editions()).toEqual(["2026-11"]);
		expect(textOf(storage, "2026-11", "establishments.csv")).toBe(kept);
		// Half an edition is never found, and leaves nothing behind.
		expect(
			await publishedFile(db, { country: "fr", edition: "2026-12", file: "establishments.csv" }),
		).toBeNull();
		expect([...storage.objects.keys()].filter((key) => key.includes("2026-12"))).toEqual([]);

		expect(await run(storage, DECEMBER + HOUR)).toEqual({ published: null, deleted: 0 });
		expect(await run(storage, DECEMBER + 7 * HOUR)).toEqual({ published: "2026-12", deleted: 1 });
		expect(await editions()).toEqual(["2026-12"]);
	});

	it("takes over a run that was killed, and publishes once when two start together", async () => {
		const storage = memoryDriver();
		await db.$client`
			INSERT INTO directory.open_data_editions (country, edition, status, started_at)
			VALUES ('FR', '2026-12', 'building', ${new Date(DECEMBER - HOUR).toISOString()})
		`;
		expect(await run(storage)).toEqual({ published: null, deleted: 0 });
		const later = DECEMBER + 6 * HOUR;
		const results = await Promise.all([run(storage, later), run(storage, later)]);
		expect(results.map((result) => result?.published).sort()).toEqual(["2026-12", null]);
		expect(await editions()).toEqual(["2026-12"]);
	});

	it("keeps the latest edition only, files included", async () => {
		const storage = memoryDriver();
		await run(storage, Date.parse("2026-11-10T10:00:00Z"));
		expect(await run(storage)).toEqual({ published: "2026-12", deleted: 1 });
		expect(await editions()).toEqual(["2026-12"]);
		expect([...storage.objects.keys()].sort()).toEqual([
			"open-data/fr/2026-12/datapackage.json",
			"open-data/fr/2026-12/establishments.csv",
			"open-data/fr/2026-12/establishments.geojson",
		]);
	});

	describe("after an objection", () => {
		const FINESS = "759930001";
		const address = { country: "fr", edition: "2026-12", file: "establishments.csv" };
		let pageId = 0;

		beforeEach(async () => {
			pageId = await establishment(FINESS, "PHARMACIE DE LA PERSONNE");
		});
		afterEach(async () => {
			await db.$client`DELETE FROM directory.suppressions WHERE national_id = ${FINESS}`;
			await db.$client`DELETE FROM directory.practitioners WHERE national_id = ${FINESS}`;
			await db.$client`DELETE FROM directory.sites WHERE source_key = ${FINESS}`;
		});
		const withhold = () =>
			db.$client`UPDATE directory.practitioners SET withheld_at = now() WHERE id = ${pageId}`;
		const suppress = () => db.$client`
			INSERT INTO directory.suppressions (country, id_scheme, national_id, reason)
			VALUES ('FR', 'FR-FINESS', ${FINESS}, 'objection')
		`;

		it.each([
			["withheld", withhold],
			["suppressed", suppress],
		])("offers no file once the page is %s, and writes the edition again", async (_, object) => {
			const storage = memoryDriver();
			await run(storage);
			expect(textOf(storage, "2026-12", "establishments.csv")).toContain(FINESS);
			const before = await publishedFile(db, address);
			expect(before).not.toBeNull();

			await object();
			// At once, before any job runs: neither the files nor their description.
			expect(await publishedEdition(db)).toBeNull();
			expect(await publishedFile(db, address)).toBeNull();
			expect(await publishedFile(db, { ...address, file: "datapackage.json" })).toBeNull();

			// The next run, minutes later, not the next month's.
			expect(await run(storage, DECEMBER + HOUR / 12)).toEqual({
				published: "2026-12",
				deleted: 1,
			});
			for (const file of ["establishments.csv", "establishments.geojson"]) {
				expect(textOf(storage, "2026-12", file), file).not.toContain(FINESS);
			}
			const after = await publishedFile(db, address);
			expect(after?.sha256).not.toBe(before?.sha256);
			expect((await publishedEdition(db))?.rowCount).toBe(PLAIN + 3);
		});

		it("withdraws nothing again when the objection is confirmed", async () => {
			const storage = memoryDriver();
			await withhold();
			await run(storage);
			await db.$client.begin(async (tx) => {
				await tx`
					INSERT INTO directory.suppressions (country, id_scheme, national_id, reason)
					VALUES ('FR', 'FR-FINESS', ${FINESS}, 'objection')
				`;
				await tx`DELETE FROM directory.practitioners WHERE id = ${pageId}`;
			});
			expect(await publishedFile(db, address)).not.toBeNull();
			expect(await run(storage, DECEMBER + HOUR)).toEqual({ published: null, deleted: 0 });
		});

		it("sees an objection recorded while the files are written", async () => {
			const storage = memoryDriver();
			const during: StorageDriver = {
				...storage,
				putStream: async (key, chunks, contentType) => {
					await storage.putStream(key, chunks, contentType);
					if (key.endsWith(".csv")) await withhold();
				},
			};
			await run(during);
			expect(await publishedEdition(db)).toBeNull();
			expect(storage.objects.size).toBe(0);
			expect((await run(storage, DECEMBER + HOUR / 12))?.published).toBe("2026-12");
			expect(textOf(storage, "2026-12", "establishments.csv")).not.toContain(FINESS);
		});

		it("deletes the files even when the new ones cannot be written", async () => {
			const storage = memoryDriver();
			await run(storage);
			await withhold();
			const full: StorageDriver = {
				...storage,
				putStream: () => Promise.reject(new Error("storage full")),
			};
			await expect(run(full, DECEMBER + HOUR)).rejects.toThrow("storage full");
			expect(storage.objects.size).toBe(0);
			expect(await publishedEdition(db)).toBeNull();
		});

		it("leaves the files alone for another register's objection", async () => {
			const storage = memoryDriver();
			await run(storage);
			await db.$client`
				UPDATE directory.practitioners SET withheld_at = now() WHERE id_scheme = 'RPPS'
			`;
			expect(await publishedFile(db, address)).not.toBeNull();
			await db.$client`
				UPDATE directory.practitioners SET withheld_at = NULL WHERE id_scheme = 'RPPS'
			`;
		});
	});

	it("finds a file by its own address only", async () => {
		setStorage(memoryDriver());
		await run(getStorage());
		const ask = (country: string, edition: string, file: string) =>
			publishedFile(db, { country, edition, file });
		expect((await ask("fr", "2026-12", "datapackage.json"))?.name).toBe("datapackage.json");
		expect(await ask("de", "2026-12", "datapackage.json")).toBeNull();
		expect(await ask("fr", "2026-11", "datapackage.json")).toBeNull();
		expect(await ask("fr", "2026-12", "toString")).toBeNull();
		expect(await ask("fr", "../2026-12", "datapackage.json")).toBeNull();
	});
});
