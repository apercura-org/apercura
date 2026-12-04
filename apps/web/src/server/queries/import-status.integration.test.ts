/**
 * The public import status (#382) against a real, migrated database of its own
 * (DATABASE_URL_TEST), read as the app's role: the functions of migration 0057 answer every
 * attempted release task's state as the runner derives it, and each import source's last run, and
 * no free text of the runner or the imports (a message, a path, a host, SQL, a row of data)
 * reaches the answer. Synthetic rows only; skipped when the variable is unset.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";
import { readImportStatus } from "./import-status";

const url = process.env.DATABASE_URL_TEST;

/** Free text the runner and the imports record, which must never be published. */
const LEAKS = [
	"ECONNREFUSED 10.0.0.12:5432",
	"/srv/apercura/work/es",
	"https://secret.example/regcess.csv",
	"SELECT secret FROM directory.session",
	"Residencia Fictícia Sant Jordi",
	"password=hunter2",
	"fictitious-slug-12345",
	"etl:es --force --work-dir",
] as const;

describe.skipIf(!url)("the import status functions (database)", () => {
	const isolated = isolatedDatabase("import_status");
	let sql: ReturnType<typeof postgres>;
	let app: ReturnType<typeof postgres>;

	const etlRun = async (values: {
		source: string;
		status: string;
		dryRun?: boolean;
		guards?: unknown;
		stats?: unknown;
	}) => {
		const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.etl_runs (source, status, scope, dry_run, guards, stats, error, files,
				started_at, finished_at)
			VALUES (${values.source}, ${values.status}, '{}'::jsonb, ${values.dryRun ?? false},
				${values.guards === undefined ? null : sql.json(values.guards as postgres.JSONValue)},
				${values.stats === undefined ? null : sql.json(values.stats as postgres.JSONValue)},
				${`${LEAKS[0]} at ${LEAKS[1]}`},
				${sql.json({ regcess: { url: LEAKS[2] } })},
				'2026-12-04T02:00:00Z', '2026-12-04T02:30:00Z')
			RETURNING id
		`;
		return row?.id as number;
	};

	const attempt = async (
		taskId: string,
		number: number,
		status: string,
		values: {
			exitCode?: number | null;
			etlRunId?: number;
			approvedRunId?: number;
			detail?: string;
		},
	) => {
		await sql`
			INSERT INTO directory.release_task_runs (task_id, attempt, status, command, exit_code,
				etl_run_id, approved_run_id, detail, started_at, finished_at)
			VALUES (${taskId}, ${number}, ${status}, ${LEAKS[7]}, ${values.exitCode ?? null},
				${values.etlRunId ?? null}, ${values.approvedRunId ?? null}, ${values.detail ?? null},
				'2026-12-04T02:00:00Z', ${status === "running" ? null : "2026-12-04T02:30:00Z"})
		`;
	};

	beforeAll(async () => {
		const database = await isolated.create();
		sql = postgres(database, { max: 1, onnotice: () => {} });
		// The app's role, as in production (`DATABASE_URL` of compose.app.yml).
		app = postgres(database, { max: 1, onnotice: () => {}, connection: { role: "apercura_app" } });

		// Spain blocked by the circuit breaker beyond the task's bound, a list left out.
		const blocked = await etlRun({
			source: "es",
			status: "blocked",
			guards: [
				{
					name: "breaker.modified",
					ok: false,
					approvable: true,
					detail: "25330 of 60273 pages would change (42.03%)",
				},
				{
					name: "integrity.orphans",
					ok: false,
					approvable: true,
					detail: `3 indexable pages are listed on no listing page (${LEAKS[6]})`,
				},
				{ name: LEAKS[3], ok: false, approvable: false, detail: LEAKS[4] },
				{ name: "es-regcess.size", ok: true, approvable: true, detail: "1 bytes (0.10%)" },
			],
			stats: {
				sourceErrors: {
					"es-regcess-08": `fetch: GET ${LEAKS[2]} answered 503`,
					"es-reses": `guards: ${LEAKS[4]}`,
					[LEAKS[1]]: "parse: boom",
				},
			},
		});
		await attempt("374-es-reimport", 1, "blocked", {
			exitCode: 2,
			etlRunId: blocked,
			detail: `run ${blocked} blocked: breaker.modified 42.03% is above the task's bound 18.00%: 25330 of 60273 pages would change (42.03%)`,
		});
		// A dry run after it is no import: the status keeps the blocked run.
		await etlRun({ source: "es", status: "dry_run", dryRun: true });

		// Three failures: given up, and the task after it skipped.
		await attempt("t-broken", 1, "failed", { exitCode: 1, detail: "exit code 1" });
		await attempt("t-broken", 2, "failed", { exitCode: 3, detail: "exit code 3" });
		await attempt("t-broken", 3, "failed", { exitCode: null, detail: LEAKS[0] });
		await attempt("t-after-broken", 1, "skipped", { detail: "t-broken was given up" });
		// Interrupted, then succeeded; a skip after a task that is no longer given up is void.
		await attempt("t-redeployed", 1, "interrupted", { detail: "interrupted (its process ended)" });
		await attempt("t-after-redeployed", 1, "skipped", { detail: "t-redeployed was given up" });
		await attempt("t-redeployed", 2, "succeeded", { exitCode: 0 });
		// Failed once, running again.
		await attempt("t-retried", 1, "failed", { exitCode: 1, detail: "exit code 1" });
		await attempt("t-retried", 2, "running", {});
		// A market whose last import succeeded.
		await etlRun({ source: "gb", status: "succeeded", guards: [], stats: {} });
	});

	afterAll(async () => {
		await app?.end();
		await sql?.end();
		await isolated.drop();
	});

	it("keeps release_task_runs and etl_runs' free text out of the app's reach", async () => {
		await expect(app`SELECT detail FROM directory.release_task_runs`).rejects.toThrow(
			/permission denied/,
		);
		const callers = await sql<{ role: string; status: boolean; runs: boolean }[]>`
			SELECT role,
				has_function_privilege(role, 'directory.release_task_status(integer, integer)', 'EXECUTE')
					AS status,
				has_function_privilege(role, 'directory.import_run_status()', 'EXECUTE') AS runs
			FROM unnest(ARRAY['apercura_app', 'apercura_readonly', 'apercura_etl', 'apercura_jobs', 'public'])
				AS role
		`;
		expect(callers).toEqual([
			{ role: "apercura_app", status: true, runs: true },
			{ role: "apercura_readonly", status: true, runs: true },
			{ role: "apercura_etl", status: false, runs: false },
			{ role: "apercura_jobs", status: false, runs: false },
			{ role: "public", status: false, runs: false },
		]);
		const definers = await sql<{ name: string; definer: boolean; config: string[] | null }[]>`
			SELECT proname AS name, prosecdef AS definer, proconfig AS config FROM pg_proc
			WHERE oid IN ('directory.release_task_status(integer, integer)'::regprocedure,
				'directory.import_run_status()'::regprocedure)
			ORDER BY proname
		`;
		expect(definers).toEqual([
			{ name: "import_run_status", definer: true, config: ["search_path=pg_catalog, pg_temp"] },
			{ name: "release_task_status", definer: true, config: ["search_path=pg_catalog, pg_temp"] },
		]);
	});

	it("answers each attempted task's state as the runner derives it", async () => {
		const status = await readImportStatus(app, new Date("2026-12-04T12:00:00Z"));
		expect(
			status.releaseTasks.map((task) => [
				task.id,
				task.state,
				task.attempts,
				task.failures,
				task.interruptions,
				task.lastAttempt.status,
				task.lastAttempt.failure,
			]),
		).toEqual([
			["374-es-reimport", "blocked", 1, 0, 0, "blocked", null],
			["t-broken", "gave_up", 3, 3, 0, "failed", "runner_error"],
			["t-after-broken", "skipped", 1, 0, 0, "skipped", null],
			["t-redeployed", "succeeded", 2, 0, 1, "succeeded", null],
			["t-after-redeployed", "pending", 1, 0, 0, "skipped", null],
			["t-retried", "pending", 2, 1, 0, "running", null],
		]);
		expect(status.releaseTasks[0]?.lastAttempt).toEqual({
			status: "blocked",
			startedAt: "2026-12-04T02:00:00.000Z",
			finishedAt: "2026-12-04T02:30:00.000Z",
			exitCode: 2,
			failure: null,
			block: {
				class: "above_approval_bound",
				approvalBound: 0.18,
				guards: [
					{
						name: "breaker.modified",
						approvable: true,
						share: 0.4203,
						measure: "breaker.modified 42.03% > bound 18.00%",
					},
					{
						name: "integrity.orphans",
						approvable: true,
						share: null,
						measure: "integrity.orphans",
					},
					{ name: "guard", approvable: false, share: null, measure: "guard" },
				],
			},
		});
		expect(status.releaseTasks[5]?.lastAttempt.finishedAt).toBeNull();
	});

	it("answers each source's last import, its failed guards and the lists it left out", async () => {
		const status = await readImportStatus(app);
		expect(status.imports).toEqual([
			{
				source: "es",
				status: "blocked",
				startedAt: "2026-12-04T02:00:00.000Z",
				finishedAt: "2026-12-04T02:30:00.000Z",
				lastSucceededAt: null,
				failedGuards: ["breaker.modified", "integrity.orphans", "guard"],
				leftOut: [
					{ source: "es-regcess-08", stage: "fetch" },
					{ source: "es-reses", stage: "guards" },
				],
			},
			{
				source: "gb",
				status: "succeeded",
				startedAt: "2026-12-04T02:00:00.000Z",
				finishedAt: "2026-12-04T02:30:00.000Z",
				lastSucceededAt: "2026-12-04T02:30:00.000Z",
				failedGuards: [],
				leftOut: [],
			},
		]);
	});

	it("publishes none of the runner's or the imports' free text", async () => {
		const text = JSON.stringify(await readImportStatus(app));
		for (const leak of LEAKS) expect(text).not.toContain(leak);
		expect(text).not.toMatch(/exit code|answered|pages would change|was given up/);
	});
});
