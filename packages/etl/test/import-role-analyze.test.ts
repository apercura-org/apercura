/**
 * The import's in-transaction ANALYZE (#90) under the role production imports as (#345).
 *
 * Production runs every import as `apercura_etl` (migration 0004), which may not ANALYZE the
 * directory tables it writes: a plain ANALYZE skips them with a mere WARNING, which the import's
 * pool used to discard, so the planner statistics of #90 were never refreshed in production. CI and
 * the other integration tests import as the superuser, which hid it. Every analyze step of the
 * runs (`MERGED_TABLES`, `DERIVED_TABLES`, `READ_MODEL_TABLES`, `REMOVAL_TABLES`) now goes through
 * `directory.analyze_import_tables` (migration 0054): these tests run them as `apercura_etl` and
 * fail on any warning.
 *
 * SYNTHETIC rows only, inside transactions that are always rolled back.
 * Opt-in: runs when ETL_TEST_DATABASE_URL is set.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, type Sql, type TransactionSql } from "../src/lib/db";
import {
	analyzeTables,
	DERIVED_TABLES,
	MERGED_TABLES,
	READ_MODEL_TABLES,
	REMOVAL_TABLES,
} from "../src/merge";

const url = process.env.ETL_TEST_DATABASE_URL;

/** Every table an import analyzes through `analyzeTables`. */
const ANALYZED = [
	...new Set([...MERGED_TABLES, ...DERIVED_TABLES, ...READ_MODEL_TABLES, ...REMOVAL_TABLES]),
];

/** As production connects: the `role` startup parameter, which postgres.js takes from the URL. */
const asImportRole = (base: string) => {
	const roleUrl = new URL(base);
	roleUrl.searchParams.set("role", "apercura_etl");
	return roleUrl.toString();
};

/** Rolls back whatever the body did. */
const rollback = Symbol("rollback");

describe.skipIf(!url)("the import's ANALYZE under its own role (#345)", () => {
	let sql: postgres.Sql;
	const notices: postgres.Notice[] = [];

	beforeAll(() => {
		sql = postgres(asImportRole(url as string), {
			max: 1,
			onnotice: (notice) => notices.push(notice),
		});
	});

	afterAll(async () => {
		await sql?.end();
	});

	/** Runs `body` as `apercura_etl` in a transaction that is rolled back; returns its warnings. */
	const warningsOf = async (body: (tx: TransactionSql) => Promise<unknown>) => {
		notices.length = 0;
		await sql
			.begin(async (tx) => {
				const [who] = await tx<{ role: string }[]>`SELECT current_user AS role`;
				expect(who?.role).toBe("apercura_etl");
				await body(tx);
				throw rollback;
			})
			.catch((error) => {
				if (error !== rollback) throw error;
			});
		return notices.filter((notice) => notice.severity === "WARNING").map((n) => n.message);
	};

	it("is what a plain ANALYZE silently skipped", async () => {
		// The statement the runs issued before #345: PostgreSQL skips the tables with a warning and
		// the statement succeeds. Also proves this test sees warnings at all.
		const warnings = await warningsOf((tx) => tx.unsafe(`ANALYZE ${ANALYZED.join(", ")}`));
		expect(warnings).toEqual(
			expect.arrayContaining([
				'permission denied to analyze "practitioners", skipping it',
				'permission denied to analyze "activities", skipping it',
			]),
		);
	});

	it("analyzes every table the runs analyze, without a warning", async () => {
		for (const tables of [MERGED_TABLES, DERIVED_TABLES, READ_MODEL_TABLES, REMOVAL_TABLES]) {
			expect(await warningsOf((tx) => analyzeTables(tx, tables)), tables.join(", ")).toEqual([]);
		}
	});

	it("samples the rows the transaction has just written, as the merge needs (#90)", async () => {
		const reltuples: Record<string, number> = {};
		const warnings = await warningsOf(async (tx) => {
			await tx`
				INSERT INTO directory.practitioners (
					country, national_id, first_name, last_name, first_name_source, last_name_source,
					profession_code, slug
				)
				SELECT 'FR', 'TEST-345-' || g, 'Test', 'Analyze', 'Test', 'Analyze', '10', 'test-345-' || g
				FROM generate_series(1, 1234) AS g
			`;
			await tx`
				INSERT INTO directory.places (country, kind, code, name, slug)
				SELECT 'FR', 'commune', 'TEST-345-' || g, 'Test ' || g, 'test-345-' || g
				FROM generate_series(1, 567) AS g
			`;
			await analyzeTables(tx, [...REMOVAL_TABLES, "directory.places"]);
			const rows = await tx<{ table: string; estimated: number; counted: number }[]>`
				SELECT 'practitioners' AS table, reltuples::integer AS estimated,
					(SELECT count(*)::integer FROM directory.practitioners) AS counted
				FROM pg_class WHERE oid = 'directory.practitioners'::regclass
				UNION ALL
				SELECT 'places', reltuples::integer, (SELECT count(*)::integer FROM directory.places)
				FROM pg_class WHERE oid = 'directory.places'::regclass
			`;
			for (const row of rows) {
				expect(row.counted).toBeGreaterThan(row.table === "places" ? 566 : 1233);
				reltuples[row.table] = row.estimated - row.counted;
			}
		});
		expect(warnings).toEqual([]);
		// ANALYZE samples up to 30,000 rows per table: the estimate is the exact count here.
		expect(reltuples).toEqual({ practitioners: 0, places: 0 });
	});

	it("refuses any table the import does not analyze", async () => {
		for (const table of [
			"directory.suppressions",
			"directory.practitioner_profiles",
			'directory."user"',
			"care.appointments",
			"practitioners",
			"directory.practitioners; VACUUM FULL directory.practitioners",
		]) {
			await expect(
				warningsOf((tx) => analyzeTables(tx, [table])),
				table,
			).rejects.toThrow(/is not a table the import analyzes/);
		}
	});

	it("reports PostgreSQL's warnings through the import's own pool", async () => {
		// `connect`, the pool every run uses, printed nothing before #345 (`onnotice: () => {}`).
		const printed = vi.spyOn(console, "error").mockImplementation(() => {});
		const pool: Sql = connect(asImportRole(url as string));
		try {
			await pool
				.begin(async (tx) => {
					await analyzeTables(tx, MERGED_TABLES);
					expect(printed).not.toHaveBeenCalled();
					await tx`ANALYZE directory.practitioners`;
					throw rollback;
				})
				.catch((error) => {
					if (error !== rollback) throw error;
				});
			expect(printed).toHaveBeenCalledWith(
				'PostgreSQL warning: permission denied to analyze "practitioners", skipping it (01000)',
			);
		} finally {
			printed.mockRestore();
			await pool.end();
		}
	});
});
