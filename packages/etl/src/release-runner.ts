/**
 * `etl:release-tasks`: runs the release tasks (`./release-tasks.ts`) still pending, in order, one
 * at a time, each as its own `etl:*` process, and records every attempt in
 * `directory.release_task_runs`.
 *
 * - Nothing pending: one query, no lock, done (the scheduler starts it every 15 minutes).
 * - The batch runs under the imports' advisory lock, taken once: no scheduled import starts in
 *   the middle, and the imports it starts run under it (`ETL_IMPORT_LOCK_HOLDER`, see
 *   `acquireImportLock`). Another import holding it: the run stops at once, changes nothing,
 *   and the next one tries again.
 * - A failed attempt stops the batch (the tasks after it may depend on it) and is retried by the
 *   next run, `MAX_ATTEMPTS` failures in all; then the task is given up and the batch goes on.
 * - An attempt left `running` by a process that is gone (every deploy restarts the scheduler) is
 *   recorded `interrupted` and retried. It is no failure: interruptions have their own, larger cap
 *   (`MAX_INTERRUPTIONS`), only so that a task that kills its process every time (out of memory)
 *   does not run forever.
 * - A blocked import is approved (`--approve=<run_id>`) only within the task's `approve` bound;
 *   beyond it, or without one, the task is recorded `blocked` and left to a person.
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GuardCheck } from "./guards";
import { holdImportLock, LOCK_HOLDER_ENV, type Sql } from "./lib/db";
import type { ApprovalBound, ReleaseTask, ReleaseTaskCommand } from "./release-tasks";

/** Failed attempts of a task before it is given up. */
export const MAX_ATTEMPTS = 3;

/**
 * Interrupted attempts (their process ended, mostly by a redeploy) before a task is given up. Not
 * failures: a long task may be interrupted by several deploys in a row. The cap only stops a task
 * that kills its process every time.
 */
export const MAX_INTERRUPTIONS = 10;

export type AttemptStatus =
	| "running"
	| "succeeded"
	| "failed"
	| "blocked"
	| "skipped"
	| "interrupted";

/**
 * What `release_task_runs` says about a task: `attempts` recorded (the last attempt's number),
 * of which `failures` failed and `interruptions` were interrupted.
 */
export type TaskState = {
	kind: "pending" | "succeeded" | "skipped" | "blocked" | "gave_up";
	attempts: number;
	failures: number;
	interruptions: number;
};

export type AttemptRow = {
	taskId: string;
	status: AttemptStatus;
	/** The attempt's number; the row's rank among the task's rows when left out. */
	attempt?: number;
	detail?: string | null;
};

/** The caps of `taskStates`. */
export type Caps = { maxAttempts?: number; maxInterruptions?: number };

/** The `detail` of a task skipped because a task it runs after was given up. */
const givenUpDetail = (dependency: string) => `${dependency} was given up`;

/** Starts `etl:*` with these arguments and environment; resolves to its exit code. */
export type Spawner = (argv: string[], env: NodeJS.ProcessEnv) => Promise<number>;

export type Logger = (message: string) => void;

export type ReleaseSummary = {
	job: "release-tasks";
	/** off: ETL_RELEASE_TASKS=false; idle: nothing pending; locked: another import runs. */
	status: "off" | "idle" | "locked" | "done" | "failed" | "blocked";
	pending: number;
	ran: { id: string; status: AttemptStatus; exitCode: number | null; seconds: number }[];
	exitCode: number;
};

/**
 * The state of every task from its attempts. Failures (`failed`) and interruptions
 * (`interrupted`) are counted apart, each against its own cap; a `running` row counts as neither
 * (the runner records it `interrupted` once it holds the lock).
 *
 * A skip because a task it runs after "was given up" holds only while that task is still given
 * up: one given up by interruptions before they had their own cap (#297) is pending again, and so
 * is the task skipped after it.
 */
export function taskStates(
	tasks: readonly ReleaseTask[],
	rows: readonly AttemptRow[],
	caps: Caps = {},
): Map<string, TaskState> {
	const maxAttempts = caps.maxAttempts ?? MAX_ATTEMPTS;
	const maxInterruptions = caps.maxInterruptions ?? MAX_INTERRUPTIONS;
	const states = new Map<string, TaskState>();
	for (const task of tasks) {
		const own = rows.filter((row) => row.taskId === task.id);
		const attempts = own.reduce(
			(last, row, index) => Math.max(last, row.attempt ?? index + 1),
			own.length,
		);
		const failures = own.filter((row) => row.status === "failed").length;
		const interruptions = own.filter((row) => row.status === "interrupted").length;
		const counts = { attempts, failures, interruptions };
		const final = own.find(
			(row) =>
				row.status === "succeeded" ||
				row.status === "blocked" ||
				(row.status === "skipped" && !voidSkip(task, row, states)),
		);
		if (final) {
			states.set(task.id, { kind: final.status as TaskState["kind"], ...counts });
		} else if (failures >= maxAttempts || interruptions >= maxInterruptions) {
			states.set(task.id, { kind: "gave_up", ...counts });
		} else {
			states.set(task.id, { kind: "pending", ...counts });
		}
	}
	return states;
}

/** A skip for a dependency given up that no longer is (`states` holds the tasks before). */
function voidSkip(task: ReleaseTask, row: AttemptRow, states: Map<string, TaskState>): boolean {
	const dependency = (task.after ?? []).find((id) => row.detail === givenUpDetail(id));
	if (!dependency) return false;
	const state = states.get(dependency)?.kind;
	return state !== "gave_up" && state !== "blocked";
}

/** Checks the list: unique ids, dependencies on earlier tasks only, sane bounds. */
export function validateTasks(tasks: readonly ReleaseTask[]): void {
	const seen = new Set<string>();
	for (const task of tasks) {
		if (!/^[a-z0-9][a-z0-9-]*$/.test(task.id)) throw new Error(`Release task id ${task.id}`);
		if (seen.has(task.id)) throw new Error(`Release task ${task.id} is listed twice`);
		for (const dependency of task.after ?? []) {
			if (!seen.has(dependency)) {
				throw new Error(`Release task ${task.id} runs after ${dependency}, not listed before it`);
			}
		}
		for (const value of [task.approve?.maxUnpublished, task.approve?.maxModified]) {
			if (value !== undefined && !(value > 0 && value < 1)) {
				throw new Error(`Release task ${task.id}: an approval bound is a share between 0 and 1`);
			}
		}
		if (task.args.some((arg) => arg.startsWith("--approve"))) {
			throw new Error(`Release task ${task.id}: approve with a bound, never with --approve`);
		}
		seen.add(task.id);
	}
}

/** The import run of `etl_runs` a blocked task stopped on. */
export type BlockedRun = {
	id: number;
	guards: GuardCheck[] | null;
	stats: {
		readModels?: {
			pages?: {
				previousTotal: number;
				previousIndexable: number;
				updated: number;
				unpublished: number;
			};
		};
	} | null;
};

const percent = (value: number) => `${(value * 100).toFixed(2)}%`;

/**
 * Whether a blocked run is within the task's bound: every failed guard is a breaker the bound
 * names, under its share. Never approves a guard it does not know.
 */
export function withinBound(
	run: BlockedRun,
	bound: ApprovalBound | undefined,
): { ok: boolean; reason: string } {
	const failed = (run.guards ?? []).filter((check) => !check.ok);
	if (!bound) {
		return { ok: false, reason: `no approval bound: ${failed.map((c) => c.detail).join("; ")}` };
	}
	if (failed.length === 0) return { ok: false, reason: "blocked without a failed guard" };
	const pages = run.stats?.readModels?.pages;
	const reasons: string[] = [];
	for (const check of failed) {
		const limit =
			check.name === "breaker.unpublished"
				? bound.maxUnpublished
				: check.name === "breaker.modified"
					? bound.maxModified
					: undefined;
		if (!check.approvable || limit === undefined) {
			return { ok: false, reason: `${check.name} is outside the task's bound: ${check.detail}` };
		}
		if (!pages) return { ok: false, reason: `${check.name}: the run recorded no page counts` };
		const share =
			check.name === "breaker.unpublished"
				? pages.previousIndexable === 0
					? 1
					: pages.unpublished / pages.previousIndexable
				: pages.previousTotal === 0
					? 1
					: pages.updated / pages.previousTotal;
		if (share > limit) {
			return {
				ok: false,
				reason: `${check.name} ${percent(share)} is above the task's bound ${percent(limit)}: ${check.detail}`,
			};
		}
		reasons.push(`${check.name} ${percent(share)} within ${percent(limit)}`);
	}
	return { ok: true, reason: reasons.join(", ") };
}

/** The `etl_runs.source` of a market import (`etl:no` → `no`), null for the other commands. */
export function etlSource(command: ReleaseTaskCommand): string | null {
	const market = /^etl:([a-z]{2})$/.exec(command)?.[1];
	return market ?? null;
}

/** The market's scheduled flags (`ETL_<CC>_SCHEDULE_ARGS`, `ETL_SCHEDULE_ARGS` for France). */
export function scheduleArgs(command: ReleaseTaskCommand, env: NodeJS.ProcessEnv): string[] {
	const market = etlSource(command);
	if (!market) return [];
	const name = market === "fr" ? "ETL_SCHEDULE_ARGS" : `ETL_${market.toUpperCase()}_SCHEDULE_ARGS`;
	return (env[name] ?? "").split(/\s+/).filter(Boolean);
}

/** The arguments of a task's run: the market's scheduled flags, then the task's own. */
export function taskArgv(task: ReleaseTask, env: NodeJS.ProcessEnv): string[] {
	return [task.command, ...scheduleArgs(task.command, env), ...task.args];
}

/** Starts the CLI `entry` (this file's bundle in the image) with Bun, its output passed through. */
export function cliSpawner(entry: string, runtime = process.execPath): Spawner {
	return (argv, env) =>
		new Promise((resolve) => {
			const child = spawn(runtime, [entry, ...argv], { env, stdio: "inherit" });
			child.on("error", () => resolve(1));
			child.on("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
		});
}

export type RunOptions = {
	sql: Sql;
	tasks: readonly ReleaseTask[];
	spawn: Spawner;
	env?: NodeJS.ProcessEnv;
	log?: Logger;
	maxAttempts?: number;
	maxInterruptions?: number;
};

type Outcome = {
	status: AttemptStatus;
	exitCode: number | null;
	etlRunId: number | null;
	approvedRunId: number | null;
	detail: string | null;
};

/** Runs the pending release tasks; see the module's comment. */
export async function runReleaseTasks(options: RunOptions): Promise<ReleaseSummary> {
	const { sql, tasks, spawn: run } = options;
	const env = options.env ?? process.env;
	const log = options.log ?? console.log;
	const maxAttempts = options.maxAttempts ?? MAX_ATTEMPTS;
	const maxInterruptions = options.maxInterruptions ?? MAX_INTERRUPTIONS;
	const caps = { maxAttempts, maxInterruptions };
	validateTasks(tasks);
	const summary = (
		status: ReleaseSummary["status"],
		pending: number,
		ran: ReleaseSummary["ran"] = [],
	): ReleaseSummary => ({
		job: "release-tasks",
		status,
		pending,
		ran,
		exitCode: status === "failed" ? 1 : status === "blocked" ? 2 : 0,
	});

	if (env.ETL_RELEASE_TASKS === "false") {
		log("Release tasks: turned off (ETL_RELEASE_TASKS=false)");
		return summary("off", 0);
	}

	const readRows = () => sql<AttemptRow[]>`
		SELECT task_id AS "taskId", status, attempt, detail FROM directory.release_task_runs ORDER BY id
	`;
	const pendingOf = (states: Map<string, TaskState>) =>
		tasks.filter((task) => states.get(task.id)?.kind === "pending");
	// A row left `running` by a run that died (a redeploy) counts as pending here: the lock below
	// tells it apart from a live run, which holds it until it ends (a session lock: Postgres
	// releases it with the connection of the process that took it).
	const initial = pendingOf(taskStates(tasks, await readRows(), caps));
	if (initial.length === 0) {
		log("Release tasks: nothing pending");
		return summary("idle", 0);
	}

	const lock = await holdImportLock(sql);
	if (!lock) {
		log(
			`Release tasks: another import holds the lock; ${initial.length} pending, left for the next run`,
		);
		return summary("locked", initial.length);
	}

	const ran: ReleaseSummary["ran"] = [];
	let status: ReleaseSummary["status"] = "done";
	try {
		// The lock is ours, so no attempt is live: a `running` row is one that died with its process.
		const stale = await sql<{ taskId: string }[]>`
			UPDATE directory.release_task_runs
			SET status = 'interrupted', finished_at = now(), detail = 'interrupted (its process ended)'
			WHERE status = 'running'
			RETURNING task_id AS "taskId"
		`;

		let states = taskStates(tasks, await readRows(), caps);
		for (const row of stale) {
			const state = states.get(row.taskId);
			const count = `${state?.interruptions ?? 1} of ${maxInterruptions} interruptions`;
			if (state?.kind === "gave_up") {
				// A task that ends its process every time (out of memory): alerted as a failure.
				log(`Release task ${row.taskId}: the last attempt was interrupted (${count}); given up`);
				status = "failed";
			} else {
				log(`Release task ${row.taskId}: the last attempt was interrupted (${count}); retried`);
			}
		}
		const pending = pendingOf(states);
		log(`Release tasks: ${pending.length} pending (${pending.map((task) => task.id).join(", ")})`);

		for (const task of tasks) {
			const state = states.get(task.id);
			if (state?.kind !== "pending") continue;
			const attempt = state.attempts + 1;

			const skip = await skipReason(sql, task, states);
			if (skip) {
				await record(sql, task, attempt, taskArgv(task, env), {
					status: "skipped",
					exitCode: null,
					etlRunId: null,
					approvedRunId: null,
					detail: skip,
				});
				log(`Release task ${task.id}: skipped (${skip})`);
				ran.push({ id: task.id, status: "skipped", exitCode: null, seconds: 0 });
				states = taskStates(tasks, await readRows(), caps);
				continue;
			}

			log(
				`Release task ${task.id} (attempt ${attempt}; so far ${state.failures} of ${maxAttempts} failures, ${state.interruptions} of ${maxInterruptions} interruptions): ${taskArgv(task, env).join(" ")} — ${task.reason}`,
			);
			const started = performance.now();
			const outcome = await runTask(sql, task, attempt, env, run, lock.pid, log);
			const seconds = Math.round((performance.now() - started) / 100) / 10;
			ran.push({ id: task.id, status: outcome.status, exitCode: outcome.exitCode, seconds });
			states = taskStates(tasks, await readRows(), caps);

			if (outcome.status === "succeeded") {
				log(`Release task ${task.id}: succeeded in ${seconds} s`);
				continue;
			}
			if (outcome.status === "blocked") {
				log(`Release task ${task.id}: blocked, left to a person (${outcome.detail})`);
				status = "blocked";
				continue;
			}
			// Failed: retried by the next run, unless that was its last attempt.
			if (status !== "blocked") status = "failed";
			if (states.get(task.id)?.kind === "gave_up") {
				log(
					`Release task ${task.id}: failed (${outcome.detail}); given up after ${maxAttempts} failures`,
				);
				continue;
			}
			log(
				`Release task ${task.id}: failed (${outcome.detail}); retried by the next run, the tasks after it wait`,
			);
			break;
		}
	} finally {
		await lock.release();
	}
	const left = pendingOf(taskStates(tasks, await readRows(), caps)).length;
	return summary(status, left, ran);
}

/** Why a task is skipped: its markets have no data, or a task it runs after cannot succeed. */
async function skipReason(
	sql: Sql,
	task: ReleaseTask,
	states: Map<string, TaskState>,
): Promise<string | null> {
	for (const dependency of task.after ?? []) {
		const state = states.get(dependency);
		if (state?.kind === "blocked" || state?.kind === "gave_up") {
			return state.kind === "blocked" ? `${dependency} was blocked` : givenUpDetail(dependency);
		}
	}
	if (task.markets && task.markets.length > 0) {
		const markets = task.markets.map((market) => market.toUpperCase());
		const [row] = await sql<{ present: boolean }[]>`
			SELECT EXISTS (SELECT 1 FROM directory.places WHERE country = ANY(${markets})) AS present
		`;
		if (!row?.present) return `no places of ${markets.join(", ")} in this database`;
	}
	return null;
}

async function latestRunId(sql: Sql): Promise<number> {
	const [row] = await sql<{ id: number | null }[]>`SELECT max(id) AS id FROM directory.etl_runs`;
	return row?.id ?? 0;
}

/** The import run a command started after `after`, if it is a market import. */
async function startedRun(
	sql: Sql,
	command: ReleaseTaskCommand,
	after: number,
): Promise<(BlockedRun & { status: string }) | null> {
	const source = etlSource(command);
	if (!source) return null;
	const [row] = await sql<(BlockedRun & { status: string })[]>`
		SELECT id, status, guards, stats FROM directory.etl_runs
		WHERE source = ${source} AND id > ${after}
		ORDER BY id DESC
		LIMIT 1
	`;
	return row ?? null;
}

async function runTask(
	sql: Sql,
	task: ReleaseTask,
	attempt: number,
	env: NodeJS.ProcessEnv,
	run: Spawner,
	holderPid: number,
	log: Logger,
): Promise<Outcome> {
	const childEnv = { ...env, [LOCK_HOLDER_ENV]: String(holderPid) };
	const argv = taskArgv(task, env);
	const [row] = await sql<{ id: number }[]>`
		INSERT INTO directory.release_task_runs (task_id, attempt, status, command)
		VALUES (${task.id}, ${attempt}, 'running', ${argv.join(" ")})
		RETURNING id
	`;
	const rowId = row?.id ?? 0;
	let outcome: Outcome;
	let workDir: string | null = null;
	try {
		// The download kept for an approval on the same files (`sameFiles`), removed afterwards.
		if (task.approve?.sameFiles) {
			workDir = await mkdtemp(join(env.ETL_WORK_DIR || tmpdir(), `apercura-release-${task.id}-`));
		}
		outcome = await attemptTask(sql, task, argv, childEnv, run, workDir, log);
	} catch (error) {
		outcome = {
			status: "failed",
			exitCode: null,
			etlRunId: null,
			approvedRunId: null,
			detail: error instanceof Error ? error.message : String(error),
		};
	} finally {
		if (workDir) await rm(workDir, { recursive: true, force: true });
	}
	await sql`
		UPDATE directory.release_task_runs SET
			status = ${outcome.status},
			exit_code = ${outcome.exitCode},
			etl_run_id = ${outcome.etlRunId},
			approved_run_id = ${outcome.approvedRunId},
			detail = ${outcome.detail},
			finished_at = now()
		WHERE id = ${rowId}
	`;
	return outcome;
}

async function attemptTask(
	sql: Sql,
	task: ReleaseTask,
	argv: string[],
	env: NodeJS.ProcessEnv,
	run: Spawner,
	workDir: string | null,
	log: Logger,
): Promise<Outcome> {
	const before = await latestRunId(sql);
	const exitCode = await run([...argv, ...(workDir ? ["--work-dir", workDir] : [])], env);
	const etlRun = await startedRun(sql, task.command, before);
	const base = { exitCode, etlRunId: etlRun?.id ?? null, approvedRunId: null };
	if (exitCode === 0) return { ...base, status: "succeeded", detail: null };
	if (exitCode !== 2) {
		return {
			...base,
			status: "failed",
			detail: `exit code ${exitCode}${exitCode === 3 ? " (a list was left out)" : ""}`,
		};
	}
	if (etlRun?.status !== "blocked") {
		return { ...base, status: "blocked", detail: "exit code 2 without a blocked import run" };
	}
	const verdict = withinBound(etlRun, task.approve);
	if (!verdict.ok) {
		return { ...base, status: "blocked", detail: `run ${etlRun.id} blocked: ${verdict.reason}` };
	}

	// Approved on the same files: a fresh download (the same night's files) or the kept ones.
	const approveArgv = [
		...argv,
		`--approve=${etlRun.id}`,
		...(workDir ? ["--source-dir", workDir] : []),
	];
	log(
		`Release task ${task.id}: run ${etlRun.id} blocked within the task's bound (${verdict.reason}); approving it: ${approveArgv.join(" ")}`,
	);
	const approvedBefore = await latestRunId(sql);
	const approveCode = await run(approveArgv, env);
	const approvedRun = await startedRun(sql, task.command, approvedBefore);
	const approved = {
		exitCode: approveCode,
		etlRunId: approvedRun?.id ?? null,
		approvedRunId: etlRun.id,
	};
	if (approveCode === 0) {
		return {
			...approved,
			status: "succeeded",
			detail: `approved run ${etlRun.id}: ${verdict.reason}`,
		};
	}
	if (approveCode === 2) {
		return {
			...approved,
			status: "blocked",
			detail: `approving run ${etlRun.id} was blocked again (a guard no approval overrides)`,
		};
	}
	return {
		...approved,
		status: "failed",
		detail: `approving run ${etlRun.id} failed with exit code ${approveCode} (the files may have changed since)`,
	};
}

async function record(
	sql: Sql,
	task: ReleaseTask,
	attempt: number,
	argv: string[],
	outcome: Outcome,
): Promise<void> {
	await sql`
		INSERT INTO directory.release_task_runs
			(task_id, attempt, status, command, exit_code, etl_run_id, approved_run_id, detail, finished_at)
		VALUES (${task.id}, ${attempt}, ${outcome.status}, ${argv.join(" ")}, ${outcome.exitCode},
			${outcome.etlRunId}, ${outcome.approvedRunId}, ${outcome.detail}, now())
	`;
}

/** Every task and its state, for `etl:release-tasks --list`. */
export async function listReleaseTasks(sql: Sql, tasks: readonly ReleaseTask[], caps: Caps = {}) {
	const rows = await sql<
		(AttemptRow & {
			attempt: number;
			startedAt: Date;
			finishedAt: Date | null;
			exitCode: number | null;
			detail: string | null;
		})[]
	>`
		SELECT task_id AS "taskId", attempt, status, started_at AS "startedAt",
			finished_at AS "finishedAt", exit_code AS "exitCode", detail
		FROM directory.release_task_runs ORDER BY id
	`;
	const states = taskStates(tasks, rows, caps);
	return tasks.map((task) => {
		const last = rows.filter((row) => row.taskId === task.id).at(-1);
		const state = states.get(task.id);
		return {
			id: task.id,
			command: [task.command, ...task.args].join(" "),
			state: state?.kind ?? "pending",
			attempts: state?.attempts ?? 0,
			failures: state?.failures ?? 0,
			interruptions: state?.interruptions ?? 0,
			last: last
				? {
						status: last.status,
						startedAt: last.startedAt,
						finishedAt: last.finishedAt,
						exitCode: last.exitCode,
						detail: last.detail,
					}
				: null,
		};
	});
}
