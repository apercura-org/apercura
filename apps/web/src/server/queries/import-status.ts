import "server-only";

import type { Sql } from "@apercura/db";

/**
 * The public status of the imports (`GET /api/status/imports`, #382): what the release tasks'
 * runner and the imports recorded, reduced to what is safe to publish. Production's database and
 * logs are out of everyone's reach, so this is how a task that did not take effect is explained
 * without reproducing the import.
 *
 * Read through two SECURITY DEFINER functions (migration 0057), the app's role holding no
 * privilege on `release_task_runs`. They return states, counts, times, exit codes, guard names
 * and shares, and fixed words for a failure's or a block's class; never a message, a command, a
 * file, a URL or a row of data. `toImportStatus` checks every value again against the same
 * vocabularies, so a value out of them never leaves this module either.
 */

export const TASK_STATES = ["pending", "succeeded", "blocked", "skipped", "gave_up"] as const;
export const ATTEMPT_STATUSES = [
	"running",
	"succeeded",
	"failed",
	"blocked",
	"skipped",
	"interrupted",
] as const;
/**
 * Why an attempt failed, from the runner's own columns:
 * - `import_failed`: the import exited with an error;
 * - `source_left_out`: the import ran, but left at least one list out (exit code 3);
 * - `approval_failed`: approving a blocked run within the task's bound failed;
 * - `runner_error`: the runner could not run or record the import (no exit code);
 * - `interrupted`: the process ended mid-run (mostly a redeploy), retried.
 */
export const FAILURE_CLASSES = [
	"import_failed",
	"source_left_out",
	"approval_failed",
	"runner_error",
	"interrupted",
] as const;
/**
 * Why an attempt was left blocked:
 * - `no_approval_bound`: guards failed and the task has no `approve` bound;
 * - `above_approval_bound`: a breaker's share is above the task's bound;
 * - `not_approvable`: a guard no approval overrides failed (a source guard, a breaker without a
 *   bound);
 * - `blocked_after_approval`: approving the blocked run was blocked again;
 * - `no_blocked_run`: the import exited with code 2 without recording a blocked run;
 * - `blocked`: any other block.
 */
export const BLOCK_CLASSES = [
	"no_approval_bound",
	"above_approval_bound",
	"not_approvable",
	"blocked_after_approval",
	"no_blocked_run",
	"blocked",
] as const;
export const RUN_STATUSES = [
	"running",
	"succeeded",
	"failed",
	"blocked",
	"skipped",
	"dry_run",
] as const;
export const LEFT_OUT_STAGES = ["fetch", "parse", "guards", "other"] as const;

export type GuardMeasure = {
	name: string;
	approvable: boolean;
	/** The share the guard measured (0.4203 for 42.03%), when it measures one. */
	share: number | null;
	/** `breaker.modified 42.03% > bound 18.00%`, or the name alone without a share. */
	measure: string;
};

export type ReleaseTaskStatus = {
	id: string;
	state: (typeof TASK_STATES)[number];
	/** Attempts recorded, of which `failures` failed and `interruptions` were interrupted. */
	attempts: number;
	failures: number;
	interruptions: number;
	lastAttempt: {
		status: (typeof ATTEMPT_STATUSES)[number];
		startedAt: string | null;
		finishedAt: string | null;
		exitCode: number | null;
		failure: (typeof FAILURE_CLASSES)[number] | null;
		block: {
			class: (typeof BLOCK_CLASSES)[number];
			/** The task's approval bound the breaker went above, as a share. */
			approvalBound: number | null;
			guards: GuardMeasure[];
		} | null;
	};
};

export type ImportRunStatus = {
	/** `etl_runs.source`: the market (`es`) or the job (`places`). */
	source: string;
	/** The last run that was not a dry run. */
	status: (typeof RUN_STATUSES)[number] | "unknown";
	startedAt: string | null;
	finishedAt: string | null;
	lastSucceededAt: string | null;
	failedGuards: string[];
	/** The lists the run left out, and the stage each failed at. */
	leftOut: { source: string; stage: (typeof LEFT_OUT_STAGES)[number] }[];
};

export type ImportStatus = {
	generatedAt: string;
	/** Every release task the runner attempted, in the order of their first attempt. */
	releaseTasks: ReleaseTaskStatus[];
	imports: ImportRunStatus[];
};

export type TaskRow = {
	task_id: unknown;
	state: unknown;
	attempts: unknown;
	failures: unknown;
	interruptions: unknown;
	last_status: unknown;
	last_started_at: unknown;
	last_finished_at: unknown;
	last_exit_code: unknown;
	failure_class: unknown;
	block_class: unknown;
	approval_bound: unknown;
	blocked_guards: unknown;
};

export type RunRow = {
	source: unknown;
	status: unknown;
	started_at: unknown;
	finished_at: unknown;
	last_succeeded_at: unknown;
	failed_guards: unknown;
	left_out: unknown;
};

const TASK_ID = /^[a-z0-9][a-z0-9-]{0,99}$/;
const SOURCE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const NAME = /^[A-Za-z0-9_.:-]{1,80}$/;

const oneOf = <T extends string>(values: readonly T[], value: unknown): T | null =>
	typeof value === "string" && (values as readonly string[]).includes(value) ? (value as T) : null;

const count = (value: unknown): number => {
	const number = Number(value);
	return Number.isSafeInteger(number) && number >= 0 ? number : 0;
};

const integer = (value: unknown): number | null => {
	if (value === null || value === undefined) return null;
	const number = Number(value);
	return Number.isSafeInteger(number) ? number : null;
};

/** A share between 0 and 1000% (numeric arrives as a string from postgres.js). */
const share = (value: unknown): number | null => {
	if (value === null || value === undefined || value === "") return null;
	const number = Number(value);
	return Number.isFinite(number) && number >= 0 && number <= 10 ? number : null;
};

const isoTime = (value: unknown): string | null => {
	if (value === null || value === undefined) return null;
	const date = value instanceof Date ? value : new Date(String(value));
	return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const percent = (value: number) => `${(value * 100).toFixed(2)}%`;

const named = (value: unknown): string =>
	typeof value === "string" && NAME.test(value) ? value : "guard";

function guards(value: unknown, approvalBound: number | null): GuardMeasure[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((item) => {
		if (typeof item !== "object" || item === null) return [];
		const guard = item as Record<string, unknown>;
		const name = named(guard.name);
		const measured = share(guard.share);
		const bound = approvalBound !== null && name.startsWith("breaker.") ? approvalBound : null;
		const measure =
			measured === null
				? name
				: `${name} ${percent(measured)}${bound !== null ? ` > bound ${percent(bound)}` : ""}`;
		return [{ name, approvable: guard.approvable === true, share: measured, measure }];
	});
}

function task(row: TaskRow): ReleaseTaskStatus | null {
	if (typeof row.task_id !== "string" || !TASK_ID.test(row.task_id)) return null;
	const state = oneOf(TASK_STATES, row.state);
	const status = oneOf(ATTEMPT_STATUSES, row.last_status);
	if (!state || !status) return null;
	const blockClass =
		status === "blocked" ? (oneOf(BLOCK_CLASSES, row.block_class) ?? "blocked") : null;
	const approvalBound = blockClass ? share(row.approval_bound) : null;
	return {
		id: row.task_id,
		state,
		attempts: count(row.attempts),
		failures: count(row.failures),
		interruptions: count(row.interruptions),
		lastAttempt: {
			status,
			startedAt: isoTime(row.last_started_at),
			finishedAt: isoTime(row.last_finished_at),
			exitCode: integer(row.last_exit_code),
			failure:
				status === "failed" || status === "interrupted"
					? (oneOf(FAILURE_CLASSES, row.failure_class) ?? "import_failed")
					: null,
			block: blockClass
				? { class: blockClass, approvalBound, guards: guards(row.blocked_guards, approvalBound) }
				: null,
		},
	};
}

function run(row: RunRow): ImportRunStatus | null {
	if (typeof row.source !== "string" || !SOURCE.test(row.source)) return null;
	const leftOut = Array.isArray(row.left_out) ? row.left_out : [];
	return {
		source: row.source,
		status: oneOf(RUN_STATUSES, row.status) ?? "unknown",
		startedAt: isoTime(row.started_at),
		finishedAt: isoTime(row.finished_at),
		lastSucceededAt: isoTime(row.last_succeeded_at),
		failedGuards: Array.isArray(row.failed_guards) ? row.failed_guards.map(named) : [],
		leftOut: leftOut.flatMap((item) => {
			if (typeof item !== "object" || item === null) return [];
			const { source, stage } = item as Record<string, unknown>;
			if (typeof source !== "string" || !NAME.test(source)) return [];
			return [{ source, stage: oneOf(LEFT_OUT_STAGES, stage) ?? "other" }];
		}),
	};
}

/** The status from the functions' rows, every value checked against its vocabulary. */
export function toImportStatus(
	taskRows: readonly TaskRow[],
	runRows: readonly RunRow[],
	now: Date = new Date(),
): ImportStatus {
	return {
		generatedAt: now.toISOString(),
		releaseTasks: taskRows.flatMap((row) => task(row) ?? []),
		imports: runRows.flatMap((row) => run(row) ?? []),
	};
}

/** Reads the status from the database (the app's pool, or a test's connection). */
export async function readImportStatus(sql: Sql, now: Date = new Date()): Promise<ImportStatus> {
	const taskRows = await sql<TaskRow[]>`SELECT * FROM directory.release_task_status()`;
	const runRows = await sql<RunRow[]>`SELECT * FROM directory.import_run_status()`;
	return toImportStatus(taskRows, runRows, now);
}
