/**
 * The pharmacies on duty as the pages and the sitemaps read them, against a real, migrated
 * database of its own (DATABASE_URL_TEST): a slot carries its place, department and pharmacy's
 * page while that page is published, the rota's address and number over the page's (a pharmacy
 * that moved keeps its old address on a page built from an older register), the page's only for
 * what the rota does not give, the window is read whole, and the sitemap lists the pages
 * of on-duty pharmacies with a duty ahead only, `lastmod` the rota's latest reading. Synthetic
 * rows only; skipped when the variable is unset.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";
import { readDutyEntries } from "./duty";
import { selectSitemapChunks, selectSitemapEntries } from "./sitemap-sql";

const url = process.env.DATABASE_URL_TEST;

/** 18:00 in Nicosia on Monday 14 December 2026: inside the day's duty (13:30–22:00). */
const NOW = Date.parse("2026-12-14T16:00:00Z");

describe.skipIf(!url)("pharmacies on duty (database)", () => {
	const isolated = isolatedDatabase("pharmacy_duty_pages");
	let sql: ReturnType<typeof postgres>;
	let district: number;
	let strovolos: number;
	let lefkosia: number;
	let larnaka: number;
	let runId: number;

	const place = async (kind: string, code: string, name: string, slug: string, dept: string) => {
		const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code)
			VALUES ('CY', ${kind}, ${code}, ${name}, ${slug}, ${dept})
			RETURNING id
		`;
		return row?.id as number;
	};

	/** A published pharmacy page (practitioners, practitioner_pages) with its site's address and phone. */
	const pharmacy = async (key: string, slug: string, withheld = false) => {
		const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.practitioners (
				country, id_scheme, national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, listing_slug, slug, status, indexable, withheld_at
			) VALUES (
				'CY', 'CY-PHARMACY', ${key}, '', ${`Φαρμακείο ${key}`}, '', ${key}, 'CY_PHARMACY',
				'farmakeia', ${slug}, 'active', true, ${withheld ? new Date() : null}
			)
			RETURNING id
		`;
		const id = row?.id as number;
		const payload = {
			activities: [
				{ isPrimary: true, site: { addressLine: "Οδός Σελίδας 1", phone: "+35722000901" } },
			],
		};
		await sql`
			INSERT INTO directory.practitioner_pages (practitioner_id, country, slug, listing_slug, payload, indexable, content_hash)
			VALUES (${id}, 'CY', ${slug}, 'farmakeia', ${sql.json(payload)}, true, ${slug})
		`;
		return id;
	};

	const duty = async (
		key: string,
		placeId: number,
		starts: string,
		ends: string,
		practitionerId: number | null = null,
		fetchedAt = "2026-12-14T15:00:00Z",
		rota: { address: string | null; phone: string | null } = {
			address: `Οδός Παραδείγματος ${key}, Λευκωσία`,
			phone: "+35722000101",
		},
	) => {
		await sql`
			INSERT INTO directory.pharmacy_duty (country, source, source_key, practitioner_id, place_id,
				name, address, phone_public, starts_at, ends_at, kind, fetched_at, run_id)
			VALUES ('CY', 'cy-diimereyonta', ${key}, ${practitionerId}, ${placeId},
				${`Φαρμακείο, Οδός Παραδείγματος ${key}`}, ${rota.address}, ${rota.phone},
				${starts}, ${ends}, 'night', ${fetchedAt}, ${runId})
		`;
	};

	beforeAll(async () => {
		const database = await isolated.create();
		sql = postgres(database, { max: 1, onnotice: () => {} });
		const [run] = await sql<{ id: number }[]>`
			INSERT INTO directory.etl_runs (source, status, scope) VALUES ('cy-diimereyonta', 'success', '{}'::jsonb)
			RETURNING id
		`;
		runId = run?.id as number;
		district = await place("department", "1", "Επαρχία Λευκωσίας", "eparchia-lefkosias", "1");
		await place("department", "4", "Επαρχία Λάρνακας", "eparchia-larnakas", "4");
		strovolos = await place("commune", "1012", "Στρόβολος", "strovolos", "1");
		lefkosia = await place("commune", "1000", "Λευκωσία", "lefkosia", "1");
		larnaka = await place("commune", "4000", "Λάρνακα", "larnaka", "4");
		const published = await pharmacy("101", "farmakeio-101");
		const withheld = await pharmacy("102", "farmakeio-102", true);
		const silent = await pharmacy("103", "farmakeio-103");
		// Today in Strovolos, linked to its page; tomorrow in Lefkosia, its page withheld.
		await duty("101", strovolos, "2026-12-14T11:30:00Z", "2026-12-14T20:00:00Z", published);
		await duty(
			"102",
			lefkosia,
			"2026-12-15T11:30:00Z",
			"2026-12-15T20:00:00Z",
			withheld,
			"2026-12-14T15:30:00Z",
		);
		// Wednesday in Strovolos, the rota giving neither address nor number: its page's.
		await duty(
			"103",
			strovolos,
			"2026-12-16T11:30:00Z",
			"2026-12-16T20:00:00Z",
			silent,
			"2026-12-14T15:00:00Z",
			{ address: null, phone: null },
		);
		// Larnaca's only duty is over, and a later one is past the days a page shows.
		await duty("401", larnaka, "2026-12-10T11:30:00Z", "2026-12-10T20:00:00Z");
		await duty("401", larnaka, "2026-12-28T11:30:00Z", "2026-12-28T20:00:00Z");
	});

	afterAll(async () => {
		await sql?.end();
		await isolated.drop();
	});

	it("reads a department's slots with their place and published page", async () => {
		const { entries, fetchedAt } = await readDutyEntries(
			sql,
			"CY",
			{ kind: "department", place: { id: district, code: "1" } },
			{ from: Date.parse("2026-12-13T00:00:00Z"), to: Date.parse("2026-12-21T00:00:00Z") },
		);
		expect(entries.map((entry) => [entry.sourceKey, entry.place.slug])).toEqual([
			["101", "strovolos"],
			["102", "lefkosia"],
			["103", "strovolos"],
		]);
		const [linked, unlinked, silent] = entries;
		// The page and the rota disagree (the pharmacy moved): the rota's address and number, the
		// page's slug for the link.
		expect(linked).toMatchObject({
			page: { slug: "farmakeio-101" },
			address: "Οδός Παραδείγματος 101, Λευκωσία",
			addressFromRota: true,
			phone: "+35722000101",
			department: { slug: "eparchia-lefkosias" },
		});
		// A withheld page is never linked: the rota's own address and number.
		expect(unlinked).toMatchObject({
			page: null,
			address: "Οδός Παραδείγματος 102, Λευκωσία",
			addressFromRota: true,
			phone: "+35722000101",
		});
		// The rota gives neither: the page's address and number.
		expect(silent).toMatchObject({
			page: { slug: "farmakeio-103" },
			address: "Οδός Σελίδας 1",
			addressFromRota: false,
			phone: "+35722000901",
		});
		expect(fetchedAt).toBe("2026-12-14T15:30:00.000Z");
	});

	it("reads a commune's slots only, and a pharmacy's own", async () => {
		const commune = await readDutyEntries(
			sql,
			"CY",
			{ kind: "commune", place: { id: larnaka } },
			{ from: Date.parse("2026-12-01T00:00:00Z"), to: Date.parse("2026-12-31T00:00:00Z") },
		);
		expect(commune.entries.map((entry) => entry.startsAt)).toEqual([
			Date.parse("2026-12-10T11:30:00Z"),
			Date.parse("2026-12-28T11:30:00Z"),
		]);
		const [published] = await sql<{ id: number }[]>`
			SELECT id FROM directory.practitioners WHERE national_id = '101'
		`;
		const own = await readDutyEntries(
			sql,
			"CY",
			{ kind: "market" },
			{ from: NOW, to: Date.parse("2026-12-21T00:00:00Z") },
			published?.id ?? null,
		);
		expect(own.entries.map((entry) => entry.sourceKey)).toEqual(["101"]);
	});

	it("lists the pages with a duty ahead in the sitemap, never the others", async () => {
		const entries = await selectSitemapEntries(sql, "cy", "gardes", 0, NOW);
		expect(entries).toEqual([
			{ path: "/pharmacie-de-garde", lastmod: "2026-12-14" },
			{ path: "/pharmacie-de-garde/eparchia-lefkosias", lastmod: "2026-12-14" },
			{ path: "/pharmacie-de-garde/eparchia-lefkosias/lefkosia", lastmod: "2026-12-14" },
			{ path: "/pharmacie-de-garde/eparchia-lefkosias/strovolos", lastmod: "2026-12-14" },
		]);
		expect(await selectSitemapEntries(sql, "cy", "gardes", 1, NOW)).toEqual([]);
		// A market without a rota lists its hub, at the registry's check at least.
		const french = await selectSitemapEntries(sql, "fr", "gardes", 0, NOW);
		expect(french[0]?.path).toBe("/pharmacie-de-garde");
		expect((french[0]?.lastmod ?? "") >= "2026-12-13").toBe(true);
		const chunks = await selectSitemapChunks(sql, NOW);
		expect(chunks.find((chunk) => chunk.kind === "gardes" && chunk.market === "cy")).toEqual({
			market: "cy",
			kind: "gardes",
			chunk: 0,
			lastmod: "2026-12-14",
			urls: 4,
		});
		// Every market has its hub, in each of its languages.
		expect(chunks.filter((chunk) => chunk.kind === "gardes").length).toBeGreaterThanOrEqual(25);
	});

	it("lists only the hub once every duty is over", async () => {
		const later = Date.parse("2027-01-15T12:00:00Z");
		expect(await selectSitemapEntries(sql, "cy", "gardes", 0, later)).toEqual([
			{ path: "/pharmacie-de-garde", lastmod: "2026-12-13" },
		]);
	});
});
