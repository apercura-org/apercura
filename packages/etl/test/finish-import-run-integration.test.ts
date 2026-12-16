/** Regression for #392: the next render must see the finished run, even without page changes. */
import { REGISTRY_CACHE_TAG } from "@apercura/core/revalidation";
import postgres from "postgres";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { finishImportRun } from "../src/finish-import-run";
import type { RunStatus } from "../src/run-fr";

const url = process.env.ETL_TEST_DATABASE_URL;
describe.skipIf(!url)("import date invalidation under the import role", () => {
	const sql = postgres(url ?? "", { max: 1, onnotice: () => {} });
	const roleUrl = new URL(url ?? "postgres://localhost/unused");
	roleUrl.searchParams.set("role", "apercura_etl");
	const etl = postgres(roleUrl.toString(), { max: 1, onnotice: () => {} });
	const source = "test-import-date";
	const readDates = async () => {
		const [row] = await sql<{ imported: string | null; checked: string | null }[]>`
			SELECT to_char(max(finished_at) FILTER (WHERE status = 'succeeded') AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS imported,
				to_char(max(finished_at) FILTER (WHERE status IN ('succeeded', 'skipped')) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS checked
			FROM directory.etl_runs WHERE source = ${source}
		`;
		return row;
	};
	const finish = async (status: RunStatus) => {
		const [row] = await etl<{ id: number }[]>`
			INSERT INTO directory.etl_runs (source, status, scope, dry_run)
			VALUES (${source}, 'running', '{}'::jsonb, ${status === "dry_run"}) RETURNING id
		`;
		if (!row) throw new Error("Missing run");
		await finishImportRun(etl, {
			runId: row.id,
			status,
			fileInfo: {},
			stats: {},
			guards: [],
			peakRss: 0,
			appUrl: "http://example.invalid",
			secret: "test-secret",
			log: () => {},
		});
	};

	beforeEach(async () => {
		await sql`DELETE FROM directory.etl_runs WHERE source = ${source}`;
		await sql`TRUNCATE directory.invalidation_outbox`;
		await sql`
			INSERT INTO directory.etl_runs (source, status, scope, finished_at)
			VALUES (${source}, 'succeeded', '{}'::jsonb, now() - interval '2 days')
		`;
	});
	afterEach(async () => {
		vi.unstubAllGlobals();
		await sql`TRUNCATE directory.invalidation_outbox`;
		await sql`DELETE FROM directory.etl_runs WHERE source = ${source}`;
	});
	afterAll(async () => {
		await sql.end();
		await etl.end();
	});

	it("advances the date before sending the registry tag, without any page changes", async () => {
		const previous = await readDates();
		const observed: Awaited<ReturnType<typeof readDates>>[] = [];
		const mock = vi.fn(async (_url: URL, request: RequestInit) => {
			expect(JSON.parse(String(request.body))).toEqual({
				tags: [REGISTRY_CACHE_TAG],
				nonce: expect.any(String),
			});
			observed.push(await readDates());
			return new Response(null, { status: 200 });
		});
		vi.stubGlobal("fetch", mock);
		await finish("succeeded");
		expect(mock).toHaveBeenCalledOnce();
		expect(observed[0]?.imported).not.toBe(previous?.imported);
		expect(observed[0]?.imported).toBe(observed[0]?.checked);
		expect(observed[0]).toEqual(await readDates());
	});

	it("refreshes only the check date on a skipped run, and neither date on rollback", async () => {
		const previous = await readDates();
		const mock = vi.fn(async () => new Response(null, { status: 200 }));
		vi.stubGlobal("fetch", mock);
		for (const status of ["blocked", "failed", "dry_run"] as const) await finish(status);
		expect(mock).not.toHaveBeenCalled();
		expect(await readDates()).toEqual(previous);
		await finish("skipped");
		expect(mock).toHaveBeenCalledOnce();
		expect((await readDates())?.imported).toBe(previous?.imported);
		expect((await readDates())?.checked).not.toBe(previous?.checked);
	});
});
