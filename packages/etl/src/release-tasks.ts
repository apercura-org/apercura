/**
 * Release tasks: the one-off data operations a deploy needs, run once, in order, by
 * `etl:release-tasks` (`./release-runner.ts`), which the scheduler starts every 15 minutes. They
 * replace the "operator steps" a PR used to leave for someone with a shell on the server.
 *
 * One file per task in `./release-tasks/`, named `<order>-<id>.ts`: the rules (append only,
 * `markets` for re-imports only, approval bounds) and how to name a new task's file are in
 * `./release-tasks/README.md` and docs/data-import.md, "Release tasks". This module holds the
 * types and gathers the files (`./release-task-files.ts`); no task is listed here.
 */
import type { Command } from "./index";
import { releaseTaskFiles } from "./release-task-files" with { type: "macro" };

/** The commands a release task may run: any import command but this one. */
export type ReleaseTaskCommand = Exclude<Command, "etl:release-tasks" | "etl:source-preflight">;

/**
 * How far a task may approve its own import's block (`--approve=<run_id>`), because the PR that
 * queued it measured the change and expected the circuit breaker to stop it. The runner approves
 * only when every failed guard of the blocked run is a breaker below its bound here; anything
 * else (a source guard, a breaker without a bound, a share above it) is recorded as `blocked`
 * and left to a person.
 */
export type ApprovalBound = {
	/** Highest share of the market's indexable pages the run may unpublish (`breaker.unpublished`). */
	maxUnpublished?: number;
	/** Highest share of the market's pages the run may change (`breaker.modified`). */
	maxModified?: number;
	/**
	 * Keep the downloaded files (`--work-dir`) and approve on them (`--source-dir`), for a source
	 * whose every download differs (Finland's live catalogue): an approval needs the same files.
	 */
	sameFiles?: boolean;
};

export type ReleaseTask = {
	/** Stable and unique: `<issue or PR>-<what>`. */
	id: string;
	command: ReleaseTaskCommand;
	/** Added after the market's `ETL_<CC>_SCHEDULE_ARGS`, so they win over them. */
	args: readonly string[];
	/** Why, with the PR or issue number. */
	reason: string;
	/**
	 * Markets (ISO codes) the task concerns: it runs only when at least one of them has places in
	 * the database, and is skipped otherwise, for good. For re-imports only: leave out for a task
	 * every database needs, and for a market's first import.
	 */
	markets?: readonly string[];
	/** Tasks that must have succeeded first; when one of them cannot, this one is skipped. */
	after?: readonly string[];
	approve?: ApprovalBound;
};

/**
 * Every release task, in order. Gathered from `./release-tasks/` by a Bun macro, which writes
 * them into the code when Bun transpiles this module (and into the image's bundled CLI); Vitest
 * reads the same files at run time.
 */
export const RELEASE_TASKS: readonly ReleaseTask[] = await releaseTaskFiles();
