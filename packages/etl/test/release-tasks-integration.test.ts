/**
 * Release tasks end to end, on a FRESH database created and migrated for this file next to
 * ETL_TEST_DATABASE_URL's: a small task list over the SYNTHETIC Maltese fixtures, each task run
 * as its own `etl:*` process (`bun src/cli.ts`) under the lock the runner holds, then the retry
 * cap, the idle run and lock contention.
 *
 * Opt-in: runs when ETL_TEST_DATABASE_URL is set; needs the right to create a database (CI's
 * `postgres` user). The database is dropped at the end.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LV_PLACES_OF_CARE, withFillerPhones, writeLvFixtures } from "../fixtures/generate-lv";
import { acquireImportLock, connect, ETL_LOCK_KEY, holdImportLock, type Sql } from "../src/lib/db";
import { cliSpawner, listReleaseTasks, runReleaseTasks } from "../src/release-runner";
import type { ReleaseTask } from "../src/release-tasks";

const url = process.env.ETL_TEST_DATABASE_URL;
const root = join(import.meta.dirname, "..");
const MT = join(root, "fixtures", "mt");
const LV = join(root, "fixtures", "lv");
const CLI = join(root, "src", "cli.ts");
const MIGRATE = join(root, "..", "db", "src", "migrate.ts");

const TASKS: ReleaseTask[] = [
	{
		id: "t-mt-places",
		command: "etl:places",
		args: ["--country", "mt", "--source-dir", MT],
		reason: "test: a market's places",
	},
	{
		id: "t-mt-import",
		command: "etl:mt",
		args: ["--source-dir", MT, "--offline"],
		reason: "test: the market's import, under the runner's lock",
		markets: ["MT"],
		after: ["t-mt-places"],
	},
	{
		id: "t-elsewhere",
		command: "etl:places",
		args: ["--country", "nl", "--source-dir", MT],
		reason: "test: a market this database has no places of",
		markets: ["ZZ"],
	},
	{
		id: "t-broken",
		command: "etl:places",
		args: ["--country", "zz"],
		reason: "test: a command that fails",
	},
];

describe.skipIf(!url)("etl:release-tasks on a fresh database", () => {
	const name = `apercura_release_tasks_${process.pid}`;
	const admin = postgres(url ?? "", { max: 1, onnotice: () => {} });
	let fresh = "";
	let sql: Sql;
	// The children get this environment only: the fresh database, never the test's own.
	const env = () => ({ PATH: process.env.PATH, HOME: process.env.HOME, DATABASE_URL_ETL: fresh });
	const run = (tasks: ReleaseTask[] = TASKS) =>
		runReleaseTasks({ sql, tasks, spawn: cliSpawner(CLI, "bun"), env: env(), log: () => {} });
	const rows = () =>
		sql<
			{
				taskId: string;
				attempt: number;
				status: string;
				exitCode: number | null;
				etlRunId: number | null;
			}[]
		>`
			SELECT task_id AS "taskId", attempt, status, exit_code AS "exitCode", etl_run_id AS "etlRunId"
			FROM directory.release_task_runs ORDER BY id
		`;

	beforeAll(async () => {
		await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
		await admin.unsafe(`CREATE DATABASE ${name}`);
		const target = new URL(url ?? "");
		target.pathname = `/${name}`;
		fresh = target.toString();
		// No role password in the environment: the migration leaves the cluster's roles as they are.
		const migrated = spawnSync("bun", [MIGRATE], {
			env: { PATH: process.env.PATH, HOME: process.env.HOME, DATABASE_URL_MIGRATE: fresh },
			encoding: "utf8",
		});
		if (migrated.status !== 0) throw new Error(`migrate: ${migrated.stderr}`);
		sql = connect(fresh);
	}, 300_000);

	afterAll(async () => {
		await sql?.end();
		await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
		await admin.end();
	});

	it("runs the tasks in order, the import under the runner's lock, and records each attempt", async () => {
		const summary = await run();
		expect(summary).toMatchObject({ status: "failed", exitCode: 1, pending: 1 });
		expect(summary.ran.map((entry) => [entry.id, entry.status])).toEqual([
			["t-mt-places", "succeeded"],
			["t-mt-import", "succeeded"],
			["t-elsewhere", "skipped"],
			["t-broken", "failed"],
		]);

		const [mt] = await sql<{ id: number; status: string }[]>`
			SELECT id, status FROM directory.etl_runs WHERE source = 'mt' ORDER BY id DESC LIMIT 1
		`;
		expect(mt?.status).toBe("succeeded");
		const [{ pages } = { pages: 0 }] = await sql<{ pages: number }[]>`
			SELECT count(*)::integer AS pages FROM directory.practitioners WHERE country = 'MT'
		`;
		expect(pages).toBeGreaterThan(0);
		expect(await rows()).toEqual([
			{ taskId: "t-mt-places", attempt: 1, status: "succeeded", exitCode: 0, etlRunId: null },
			{ taskId: "t-mt-import", attempt: 1, status: "succeeded", exitCode: 0, etlRunId: mt?.id },
			{ taskId: "t-elsewhere", attempt: 1, status: "skipped", exitCode: null, etlRunId: null },
			{ taskId: "t-broken", attempt: 1, status: "failed", exitCode: 1, etlRunId: null },
		]);
		// Released at the end: an import can start.
		const release = await acquireImportLock(sql, {});
		expect(release).not.toBeNull();
		await release?.();
	});

	it("retries only the failed task, three attempts at most, then is idle", async () => {
		expect((await run()).ran.map((entry) => entry.id)).toEqual(["t-broken"]);
		const last = await run();
		expect(last.ran.map((entry) => entry.id)).toEqual(["t-broken"]);
		expect(last).toMatchObject({ status: "failed", pending: 0 });
		expect(await run()).toMatchObject({ status: "idle", pending: 0, ran: [] });

		const broken = (await rows()).filter((row) => row.taskId === "t-broken");
		expect(broken.map((row) => [row.attempt, row.status])).toEqual([
			[1, "failed"],
			[2, "failed"],
			[3, "failed"],
		]);
		const listed = await listReleaseTasks(sql, TASKS);
		expect(listed.map((entry) => [entry.id, entry.state])).toEqual([
			["t-mt-places", "succeeded"],
			["t-mt-import", "succeeded"],
			["t-elsewhere", "skipped"],
			["t-broken", "gave_up"],
		]);
	});

	it("leaves a new task for the next run while another import holds the lock", async () => {
		const tasks: ReleaseTask[] = [
			...TASKS,
			{ id: "t-outbox", command: "etl:outbox", args: [], reason: "test: added by a later deploy" },
		];
		const other = await holdImportLock(sql);
		expect(other).not.toBeNull();
		try {
			expect(await run(tasks)).toMatchObject({ status: "locked", pending: 1, ran: [] });
			expect((await rows()).some((row) => row.taskId === "t-outbox")).toBe(false);
		} finally {
			await other?.release();
		}
		expect(await run(tasks)).toMatchObject({
			status: "done",
			ran: [{ id: "t-outbox", status: "succeeded", exitCode: 0 }],
		});
	});

	it("hands the lock only to an import whose holder really holds it", async () => {
		expect(await acquireImportLock(sql, { ETL_IMPORT_LOCK_HOLDER: "999999" })).toBeNull();
		const holder = await holdImportLock(sql);
		try {
			const inherited = await acquireImportLock(sql, {
				ETL_IMPORT_LOCK_HOLDER: String(holder?.pid),
			});
			expect(inherited).not.toBeNull();
			// Releasing the inherited lock leaves the holder's in place.
			await inherited?.();
			const [row] = await sql<{ locked: boolean }[]>`
				SELECT pg_try_advisory_lock(${ETL_LOCK_KEY}) AS locked
			`;
			expect(row?.locked).toBe(false);
		} finally {
			await holder?.release();
		}
	});
	it("approves a block within the task's bound, and records one beyond it as blocked", async () => {
		// Every pharmacy gets a phone: more than 10% of Latvia's pages change (`breaker.modified`).
		const phones = mkdtempSync(join(tmpdir(), "apercura-release-lv-"));
		writeLvFixtures(phones, withFillerPhones(LV_PLACES_OF_CARE, "6007"));
		const lv = (id: string, dir: string, extra: Partial<ReleaseTask> = {}): ReleaseTask => ({
			id,
			command: "etl:lv",
			args: ["--source-dir", dir, "--offline"],
			reason: "test: Latvia",
			...extra,
		});
		const tasks = [
			...TASKS,
			{ id: "t-outbox", command: "etl:outbox", args: [], reason: "test" } as ReleaseTask,
			lv("t-lv", LV),
			lv("t-lv-narrow", phones, { markets: ["LV"], approve: { maxModified: 0.01 } }),
			lv("t-lv-phones", phones, { markets: ["LV"], approve: { maxModified: 0.99 } }),
		];
		try {
			const summary = await run(tasks);
			expect(summary.ran.map((entry) => [entry.id, entry.status])).toEqual([
				["t-lv", "succeeded"],
				["t-lv-narrow", "blocked"],
				["t-lv-phones", "succeeded"],
			]);
			expect(summary).toMatchObject({ status: "blocked", exitCode: 2, pending: 0 });
		} finally {
			rmSync(phones, { recursive: true, force: true });
		}

		const lvRuns = await sql<{ id: number; status: string; approvedRunId: number | null }[]>`
			SELECT id, status, approved_run_id AS "approvedRunId" FROM directory.etl_runs
			WHERE source = 'lv' ORDER BY id
		`;
		expect(lvRuns.map((row) => row.status)).toEqual([
			"succeeded",
			"blocked",
			"blocked",
			"succeeded",
		]);
		const [narrow, phonesRow] = (await rows()).filter((row) => row.taskId !== "t-lv").slice(-2);
		expect(narrow).toMatchObject({
			taskId: "t-lv-narrow",
			status: "blocked",
			exitCode: 2,
			etlRunId: lvRuns[1]?.id,
		});
		// Approved on the run it blocked, with that run's files.
		expect(phonesRow).toMatchObject({
			taskId: "t-lv-phones",
			status: "succeeded",
			exitCode: 0,
			etlRunId: lvRuns[3]?.id,
		});
		expect(lvRuns[3]?.approvedRunId).toBe(lvRuns[2]?.id);
		const [detail] = await sql<{ detail: string }[]>`
			SELECT detail FROM directory.release_task_runs WHERE task_id = 't-lv-narrow'
		`;
		expect(detail?.detail).toMatch(/breaker\.modified .* is above the task's bound 1\.00%/);
	});

	it("retries a task cut short by redeploys, interruptions being no failures (#297)", async () => {
		const tasks: ReleaseTask[] = [
			...TASKS,
			{ id: "t-redeployed", command: "etl:outbox", args: [], reason: "test: cut short" },
			{
				id: "t-after-redeployed",
				command: "etl:outbox",
				args: [],
				reason: "test: skipped after it",
				after: ["t-redeployed"],
			},
		];
		// Before #297: three interruptions gave the task up and skipped the one after it. Then a
		// fourth attempt was left running by the last redeploy.
		await sql`
			INSERT INTO directory.release_task_runs (task_id, attempt, status, command, detail, finished_at)
			VALUES
				('t-redeployed', 1, 'interrupted', 'etl:outbox', 'interrupted (its process ended)', now()),
				('t-redeployed', 2, 'interrupted', 'etl:outbox', 'interrupted (its process ended)', now()),
				('t-redeployed', 3, 'interrupted', 'etl:outbox', 'interrupted (its process ended)', now()),
				('t-after-redeployed', 1, 'skipped', 'etl:outbox', 't-redeployed was given up', now())
		`;
		await sql`
			INSERT INTO directory.release_task_runs (task_id, attempt, status, command)
			VALUES ('t-redeployed', 4, 'running', 'etl:outbox')
		`;

		const summary = await run(tasks);
		expect(summary).toMatchObject({ status: "done", exitCode: 0, pending: 0 });
		expect(summary.ran.map((entry) => [entry.id, entry.status])).toEqual([
			["t-redeployed", "succeeded"],
			["t-after-redeployed", "succeeded"],
		]);
		expect(
			(await rows())
				.filter((row) => row.taskId.includes("redeployed"))
				.map((row) => [row.taskId, row.attempt, row.status]),
		).toEqual([
			["t-redeployed", 1, "interrupted"],
			["t-redeployed", 2, "interrupted"],
			["t-redeployed", 3, "interrupted"],
			["t-after-redeployed", 1, "skipped"],
			["t-redeployed", 4, "interrupted"],
			["t-redeployed", 5, "succeeded"],
			["t-after-redeployed", 2, "succeeded"],
		]);
		const listed = await listReleaseTasks(sql, tasks);
		expect(listed.find((entry) => entry.id === "t-redeployed")).toMatchObject({
			state: "succeeded",
			attempts: 5,
			failures: 0,
			interruptions: 4,
		});
		expect(listed.find((entry) => entry.id === "t-broken")).toMatchObject({
			state: "gave_up",
			failures: 3,
			interruptions: 0,
		});
	});

	it("publishes the states the runner derives, without its details (#382)", async () => {
		// Every task the tests above ran, in the runner's order.
		const tasks: ReleaseTask[] = [
			...TASKS,
			...["t-outbox", "t-lv", "t-lv-narrow", "t-lv-phones", "t-redeployed"].map(
				(id): ReleaseTask => ({ id, command: "etl:outbox", args: [], reason: "test" }),
			),
			{
				id: "t-after-redeployed",
				command: "etl:outbox",
				args: [],
				reason: "test",
				after: ["t-redeployed"],
			},
		];
		const listed = await listReleaseTasks(sql, tasks);
		// As the web app reads it: its own role, through the function only.
		const published = await sql.begin(async (tx) => {
			await tx`SET LOCAL ROLE apercura_app`;
			return tx<
				{
					taskId: string;
					state: string;
					attempts: number;
					failures: number;
					interruptions: number;
					failureClass: string | null;
					blockClass: string | null;
					approvalBound: string | null;
					blockedGuards: { name: string; approvable: boolean; share: number | null }[] | null;
				}[]
			>`
				SELECT task_id AS "taskId", state, attempts, failures, interruptions,
					failure_class AS "failureClass", block_class AS "blockClass",
					approval_bound AS "approvalBound", blocked_guards AS "blockedGuards"
				FROM directory.release_task_status()
			`;
		});
		const byId = new Map(published.map((row) => [row.taskId, row]));
		for (const task of listed) {
			expect(byId.get(task.id), task.id).toMatchObject({
				state: task.state,
				attempts: task.attempts,
				failures: task.failures,
				interruptions: task.interruptions,
			});
		}
		expect(byId.get("t-broken")).toMatchObject({ failureClass: "import_failed", blockClass: null });
		const narrow = byId.get("t-lv-narrow");
		expect(narrow).toMatchObject({ blockClass: "above_approval_bound", failureClass: null });
		expect(Number(narrow?.approvalBound)).toBe(0.01);
		expect(narrow?.blockedGuards?.map((guard) => [guard.name, guard.approvable])).toEqual([
			["breaker.modified", true],
		]);
		expect(Number(narrow?.blockedGuards?.[0]?.share)).toBeGreaterThan(0.1);
	});
});
