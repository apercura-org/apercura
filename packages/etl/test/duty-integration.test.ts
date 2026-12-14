/**
 * The hourly refresh of the pharmacies on duty (`etl:duty`) over the SYNTHETIC Cypriot rota
 * (`fixtures/generate-cy.ts`), after the Cypriot import, against a real PostgreSQL + PostGIS
 * database with the migrations applied, AS the import role (`apercura_etl`), as production runs it.
 *
 * Opt-in and DESTRUCTIVE for the directory tables: it only runs when ETL_TEST_DATABASE_URL is
 * set (CI sets it to a throwaway service container).
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DUTY_LOCK_KEY, IMPORT_LOCK_KEY } from "@apercura/core";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	CY_PHARMACIST,
	type CyDutyRow,
	cyDutyRows,
	writeCyDutyFixtures,
	writeCyFixtures,
} from "../fixtures/generate-cy";
import { buildCyOptions, buildDutyOptions } from "../src/config";
import { runDuty } from "../src/duty/run-duty";
import { runCy } from "../src/run-cy";

const url = process.env.ETL_TEST_DATABASE_URL;
const SOURCE = "cy-diimereyonta";
const RUN_SOURCE = "duty-cy-diimereyonta";

/** As production connects: the `role` startup parameter, which postgres.js takes from the URL. */
function asImportRole(base: string): string {
	const roleUrl = new URL(base);
	roleUrl.searchParams.set("role", "apercura_etl");
	return roleUrl.toString();
}

const tempDir = (name: string) => mkdtempSync(join(tmpdir(), `apercura-etl-${name}-test-`));

/** A directory holding the five districts' files of the given rota. */
function rotaDir(rows: readonly CyDutyRow[]): string {
	const dir = tempDir("duty");
	writeCyDutyFixtures(dir, rows);
	return dir;
}

const flagsOf = (dir: string, flags: Record<string, string | true>) =>
	new Map<string, string | true>([
		["source-dir", dir],
		["offline", true],
		["as-of", "2026-12-14"],
		["source", SOURCE],
		...Object.entries(flags),
	]);

/** One refresh of the Cypriot rota, as `apercura_etl`. */
async function refresh(dir: string, flags: Record<string, string | true> = {}) {
	const options = buildDutyOptions(flagsOf(dir, flags), {
		DATABASE_URL_ETL: asImportRole(url ?? ""),
	});
	const [outcome] = await runDuty(options, () => {});
	if (!outcome) throw new Error("no outcome");
	return outcome;
}

describe.skipIf(!url)("etl:duty on the synthetic Cypriot rota, as the import role", () => {
	const sql = postgres(url ?? "", { max: 1, onnotice: () => {} });
	const full = rotaDir(cyDutyRows());

	type Slot = {
		source_key: string;
		practitioner_id: number | null;
		place: string;
		name: string;
		address: string | null;
		phone_public: string | null;
		starts_at: Date;
		ends_at: Date;
		kind: string;
		run_id: number;
	};
	const slots = () => sql<Slot[]>`
		SELECT d.source_key, d.practitioner_id, p.name AS place, d.name, d.address, d.phone_public,
			d.starts_at, d.ends_at, d.kind, d.run_id
		FROM directory.pharmacy_duty d JOIN directory.places p ON p.id = d.place_id
		WHERE d.source = ${SOURCE}
		ORDER BY d.starts_at, d.source_key
	`;
	const fingerprint = async () => {
		const [row] = await sql<{ n: number; hash: string | null }[]>`
			SELECT count(*)::integer AS n, md5(string_agg(
				concat_ws('|', source_key, practitioner_id, place_id, name, address, phone_public,
					starts_at, ends_at, kind), ',' ORDER BY source_key, starts_at)) AS hash
			FROM directory.pharmacy_duty WHERE source = ${SOURCE}
		`;
		return row;
	};
	const outbox = async () =>
		(await sql<{ tag: string }[]>`SELECT tag FROM directory.invalidation_outbox ORDER BY tag`).map(
			(row) => row.tag,
		);
	const pageOf = async (number: string) => {
		const [row] = await sql<{ id: number }[]>`
			SELECT id FROM directory.practitioners
			WHERE country = 'CY' AND id_scheme = 'CY-FARM' AND national_id = ${number}
		`;
		return row?.id ?? null;
	};

	beforeAll(async () => {
		await sql.unsafe(`
			TRUNCATE directory.etl_runs, directory.invalidation_outbox, directory.geocode_cache,
				directory.suppressions, directory.places RESTART IDENTITY CASCADE
		`);
		const cy = tempDir("cy");
		writeCyFixtures(cy);
		const outcome = await runCy(
			buildCyOptions(
				new Map<string, string | true>([
					["source-dir", cy],
					["offline", true],
				]),
				{ DATABASE_URL_ETL: url },
			),
			() => {},
		);
		expect(outcome.status).toBe("succeeded");
		// The import's tags stay queued without an app to send them to: not the duty's business.
		await sql`DELETE FROM directory.invalidation_outbox`;
	});

	afterAll(async () => {
		await sql.end();
	});

	it("a dry run reads the rota and commits nothing", async () => {
		const outcome = await refresh(full, { "dry-run": true });
		expect(outcome.status).toBe("dry_run");
		expect(outcome.stats.slots).toBe(96);
		expect((await fingerprint())?.n).toBe(0);
		expect(await outbox()).toEqual([]);
	});

	it("stores the window's slots, matched to the pharmacies' pages", async () => {
		const outcome = await refresh(full);
		expect(outcome.status).toBe("succeeded");
		expect(outcome.sourceErrors).toEqual({});
		// 16 days (the day before to two weeks ahead), two pharmacies a day in Nicosia, one elsewhere.
		expect(outcome.stats.slots).toBe(96);
		expect(outcome.stats.skipped).toMatchObject({ duplicate: 1 });
		expect((outcome.stats.quarantine as { count: number }).count).toBe(0);
		const matching = outcome.stats.matching as Record<string, number>;
		expect(matching.ambiguous).toBe(0);
		expect(matching.address).toBeGreaterThan(0);

		const stored = await slots();
		expect(stored).toHaveLength(96);
		expect(new Set(stored.map((slot) => slot.run_id))).toEqual(new Set([outcome.runId]));
		// The window, in Cyprus's time: from the 13th to the 28th of December.
		expect(stored[0]?.starts_at.toISOString()).toBe("2026-12-13T06:00:00.000Z");
		expect(stored.at(-1)?.starts_at.toISOString().slice(0, 10)).toBe("2026-12-28");

		// By its number: 103, its address written on two lines.
		const larnaca = stored.filter((slot) => slot.source_key === "103");
		expect(larnaca.length).toBeGreaterThan(0);
		expect(new Set(larnaca.map((slot) => slot.practitioner_id))).toEqual(
			new Set([await pageOf("103")]),
		);
		// By its address: 106, the second pharmacist of 101's pharmacy, links 101's page.
		const page101 = await pageOf("101");
		expect(page101).not.toBeNull();
		expect(await pageOf("106")).toBeNull();
		const second = stored.filter((slot) => slot.source_key === "106");
		expect(second.length).toBeGreaterThan(0);
		expect(new Set(second.map((slot) => slot.practitioner_id))).toEqual(new Set([page101]));
		// No page: placed by its town, its own name and address kept.
		const unlisted = stored.filter((slot) => slot.source_key === "990");
		expect(unlisted.length).toBeGreaterThan(0);
		for (const slot of unlisted) {
			expect(slot.practitioner_id).toBeNull();
			expect(slot.place).toBe("Αγία Νάπα");
			expect(slot.address).toContain("Οδός Υποδείγματος 990");
			expect(slot.phone_public).toBe("+35723000990");
		}
		// A mobile number is never shown.
		const mobile = stored.filter((slot) => slot.source_key === "107");
		expect(mobile.length).toBeGreaterThan(0);
		for (const slot of mobile) expect(slot.phone_public).toBeNull();
		// A Sunday: 08:00 to 22:00 in winter; a weekday: from 13:30.
		const sunday = stored.find(
			(slot) => slot.starts_at.toISOString() === "2026-12-20T06:00:00.000Z",
		);
		expect(sunday?.ends_at.toISOString()).toBe("2026-12-20T20:00:00.000Z");
		expect(sunday?.kind).toBe("weekend");
		const monday = stored.find((slot) => slot.starts_at.toISOString().startsWith("2026-12-14"));
		expect(monday?.starts_at.toISOString()).toBe("2026-12-14T11:30:00.000Z");
		expect(monday?.kind).toBe("night");

		// The pharmacist's names, the landmark and the house number are never read.
		const text = JSON.stringify(stored);
		for (const value of Object.values(CY_PHARMACIST)) expect(text).not.toContain(value);
		const [run] = await sql<{ stats: unknown; files: unknown }[]>`
			SELECT stats, files FROM directory.etl_runs WHERE id = ${outcome.runId}
		`;
		const logged = JSON.stringify(run);
		for (const value of Object.values(CY_PHARMACIST)) expect(logged).not.toContain(value);

		// The country's tag, its places' and their districts'; never the sitemaps nor the dates.
		const tags = await outbox();
		expect(tags).toContain("duty:cy");
		expect(tags.filter((tag) => /^duty:cy:\d+$/.test(tag)).length).toBeGreaterThan(0);
		expect(tags.every((tag) => tag.startsWith("duty:"))).toBe(true);
		await sql`DELETE FROM directory.invalidation_outbox`;
	});

	it("the same rota again changes nothing and queues nothing", async () => {
		const before = await fingerprint();
		const outcome = await refresh(full);
		expect(outcome.status).toBe("succeeded");
		expect(outcome.stats.replaced).toMatchObject({ stored: 96, inserted: 96, changedPlaces: 0 });
		expect(await fingerprint()).toEqual(before);
		expect(await outbox()).toEqual([]);
	});

	it("replaces the window at once when the rota changes", async () => {
		// The pharmacy of Limassol on duty on the 21st of December, swapped for 990.
		const rows = cyDutyRows();
		const changed = rows.find((row) => row.file === "lemesos" && row.date === "2026-12-21");
		if (!changed) throw new Error("no such row");
		Object.assign(changed, {
			number: "991",
			street: "Οδός Υποδείγματος 991",
			town: "Λεμεσός",
			phone: "25000991",
		});
		const outcome = await refresh(rotaDir(rows));
		expect(outcome.status).toBe("succeeded");
		expect(outcome.stats.replaced).toMatchObject({ stored: 96, deleted: 96, inserted: 96 });
		expect((outcome.stats.replaced as { changedPlaces: number }).changedPlaces).toBe(1);
		const stored = await slots();
		expect(stored).toHaveLength(96);
		const day = stored.filter((slot) => slot.starts_at.toISOString().startsWith("2026-12-21"));
		expect(day.map((slot) => slot.source_key)).toContain("991");
		expect(day.find((slot) => slot.source_key === "991")?.place).toBe("Λεμεσός");
		const tags = await outbox();
		expect(tags).toContain("duty:cy");
		expect(tags.every((tag) => tag.startsWith("duty:"))).toBe(true);
		await sql`DELETE FROM directory.invalidation_outbox`;
	});

	it("a rota with nothing in the window is blocked, the stored slots kept", async () => {
		const before = await fingerprint();
		// Only January: the edition of next season, not this week's.
		const outcome = await refresh(rotaDir(cyDutyRows().filter((row) => row.date >= "2027-01-01")));
		expect(outcome.status).toBe("blocked");
		expect(
			outcome.guards.filter((check) => !check.ok).map((check) => [check.name, check.approvable]),
		).toEqual([
			[`duty.${SOURCE}.slots`, false],
			[`duty.${SOURCE}.volume`, true],
		]);
		// An empty window is never approved: the volume's approval cannot override it.
		await expect(
			refresh(rotaDir(cyDutyRows().filter((row) => row.date >= "2027-01-01")), {
				approve: String(outcome.runId),
			}),
		).resolves.toMatchObject({ status: "blocked" });
		expect(await fingerprint()).toEqual(before);
		expect(await outbox()).toEqual([]);
	});

	it("an empty file fails the run, the stored slots kept", async () => {
		const before = await fingerprint();
		const dir = rotaDir(cyDutyRows());
		writeFileSync(join(dir, "diimereyonta-larnaka.csv"), "");
		const outcome = await refresh(dir);
		expect(outcome.status).toBe("failed");
		expect(Object.keys(outcome.sourceErrors)).toEqual(["larnaka"]);
		expect(outcome.sourceErrors.larnaka).toMatch(/^fetch: /);
		expect(await fingerprint()).toEqual(before);
	});

	it("less than half the stored slots is blocked until approved", async () => {
		// Nicosia alone this fortnight: 32 slots of the 96 stored.
		const dir = rotaDir(
			cyDutyRows().filter((row) => row.file === "lefkosia" || row.date >= "2027-01-01"),
		);
		const before = await fingerprint();
		const blocked = await refresh(dir);
		expect(blocked.status).toBe("blocked");
		const volume = blocked.guards.find((check) => check.name === `duty.${SOURCE}.volume`);
		expect(volume).toMatchObject({ ok: false, approvable: true });
		expect(volume?.detail).toBe("32 slots in the window vs 96 stored (66.67%)");
		expect(await fingerprint()).toEqual(before);

		// The import status lists the duty's last run with its failed guard.
		const [status] = await sql<{ status: string; failed_guards: string[]; left_out: unknown[] }[]>`
			SELECT status, failed_guards, left_out FROM directory.import_run_status()
			WHERE source = ${RUN_SOURCE}
		`;
		expect(status).toEqual({
			status: "blocked",
			failed_guards: [`duty.${SOURCE}.volume`],
			left_out: [],
		});

		const approved = await refresh(dir, { approve: String(blocked.runId) });
		expect(approved.status).toBe("succeeded");
		const stored = await slots();
		expect(stored).toHaveLength(32);
		expect(new Set(stored.map((slot) => slot.place))).toEqual(new Set(["Λευκωσία", "Στρόβολος"]));
	});

	it("deletes the slots ended more than seven days ago", async () => {
		const outcome = await refresh(full, { "as-of": "2027-01-10" });
		expect(outcome.status).toBe("succeeded");
		// 9 to 15 January: the rota ends on the 15th.
		expect(outcome.stats.replaced).toMatchObject({ stored: 0, inserted: 42, purged: 32 });
		const stored = await slots();
		expect(stored).toHaveLength(42);
		expect(stored[0]?.starts_at.toISOString().slice(0, 10)).toBe("2027-01-09");
	});

	it("the import status lists the duty's last run", async () => {
		const rows = await sql<
			{ source: string; status: string; last_succeeded_at: Date | null; failed_guards: unknown[] }[]
		>`SELECT source, status, last_succeeded_at, failed_guards FROM directory.import_run_status()`;
		const duty = rows.find((row) => row.source === RUN_SOURCE);
		expect(duty).toMatchObject({ status: "succeeded", failed_guards: [] });
		expect(duty?.last_succeeded_at).toBeInstanceOf(Date);
		// The dry runs are never listed; the Cypriot import keeps its own row.
		expect(rows.map((row) => row.source)).toContain("cy");
	});

	it("runs beside an import, never beside another refresh", async () => {
		const holder = postgres(url ?? "", { max: 1, onnotice: () => {} });
		try {
			await holder`SELECT pg_advisory_lock(${IMPORT_LOCK_KEY}::bigint)`;
			expect((await refresh(full, { "dry-run": true, "as-of": "2027-01-10" })).status).toBe(
				"dry_run",
			);
			await holder`SELECT pg_advisory_lock(${DUTY_LOCK_KEY}::bigint)`;
			await expect(refresh(full, { "dry-run": true })).rejects.toThrow(
				/Another duty refresh is running/,
			);
		} finally {
			await holder.end();
		}
	});
});
