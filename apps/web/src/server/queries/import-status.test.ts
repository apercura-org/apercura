/**
 * The public import status keeps to its vocabularies: whatever the functions of migration 0057
 * return, a value out of them (free text, a path, a host, a row of data) never reaches the answer.
 */
import { describe, expect, it } from "vitest";
import { type RunRow, type TaskRow, toImportStatus } from "./import-status";

const NOW = new Date("2026-12-04T12:00:00Z");
const AT = new Date("2026-12-04T02:15:00Z");

const taskRow = (overrides: Partial<TaskRow> = {}): TaskRow => ({
	task_id: "374-es-reimport",
	state: "blocked",
	attempts: 1,
	failures: 0,
	interruptions: 0,
	last_status: "blocked",
	last_started_at: AT,
	last_finished_at: AT,
	last_exit_code: 2,
	failure_class: null,
	block_class: "above_approval_bound",
	approval_bound: "0.18000000000000000000",
	blocked_guards: [
		{ name: "breaker.modified", approvable: true, share: "0.4203" },
		{ name: "integrity.orphans", approvable: true, share: null },
	],
	...overrides,
});

const runRow = (overrides: Partial<RunRow> = {}): RunRow => ({
	source: "es",
	status: "blocked",
	started_at: AT,
	finished_at: AT,
	last_succeeded_at: new Date("2026-12-03T02:40:00Z"),
	failed_guards: ["breaker.modified"],
	left_out: [{ source: "es-regcess-08", stage: "fetch" }],
	...overrides,
});

describe("toImportStatus", () => {
	it("answers a blocked task with its breaker's measure against the task's bound", () => {
		const status = toImportStatus([taskRow()], [runRow()], NOW);
		expect(status).toEqual({
			generatedAt: "2026-12-04T12:00:00.000Z",
			releaseTasks: [
				{
					id: "374-es-reimport",
					state: "blocked",
					attempts: 1,
					failures: 0,
					interruptions: 0,
					lastAttempt: {
						status: "blocked",
						startedAt: "2026-12-04T02:15:00.000Z",
						finishedAt: "2026-12-04T02:15:00.000Z",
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
							],
						},
					},
				},
			],
			imports: [
				{
					source: "es",
					status: "blocked",
					startedAt: "2026-12-04T02:15:00.000Z",
					finishedAt: "2026-12-04T02:15:00.000Z",
					lastSucceededAt: "2026-12-03T02:40:00.000Z",
					failedGuards: ["breaker.modified"],
					leftOut: [{ source: "es-regcess-08", stage: "fetch" }],
				},
			],
		});
	});

	it("answers a task given up with its failure's class only", () => {
		const [task] = toImportStatus(
			[
				taskRow({
					task_id: "382-es-reimport",
					state: "gave_up",
					attempts: 3,
					failures: 3,
					last_status: "failed",
					last_exit_code: 1,
					failure_class: "import_failed",
					block_class: null,
					approval_bound: null,
					blocked_guards: null,
				}),
			],
			[],
			NOW,
		).releaseTasks;
		expect(task).toMatchObject({
			state: "gave_up",
			failures: 3,
			lastAttempt: { status: "failed", exitCode: 1, failure: "import_failed", block: null },
		});
	});

	it("lets no value out of its vocabulary through", () => {
		const leaks = [
			"ECONNREFUSED 10.0.0.12:5432",
			"/srv/apercura/work/es/regcess.csv",
			"https://secret.example/files",
			"SELECT * FROM directory.practitioners",
			"Dr Jane Doe, 12 Calle Mayor",
			"password=hunter2",
		];
		const status = toImportStatus(
			[
				taskRow({
					block_class: leaks[1],
					approval_bound: leaks[2],
					blocked_guards: [
						{ name: leaks[3], approvable: "yes", share: leaks[4] },
						{ name: "breaker.modified", detail: leaks[5], share: "0.5" },
						leaks[0],
					],
				}),
				taskRow({ task_id: "t-2", state: leaks[0] }),
				taskRow({ task_id: leaks[1] }),
				taskRow({
					task_id: "t-failed",
					state: "pending",
					last_status: "failed",
					failure_class: leaks[0],
					last_exit_code: leaks[5],
				}),
				taskRow({ task_id: "t-3", last_status: leaks[3] }),
			],
			[
				runRow({
					status: leaks[0],
					failed_guards: [leaks[3], "breaker.unpublished"],
					left_out: [
						{ source: leaks[2], stage: "fetch" },
						{ source: "es-reses", stage: leaks[4] },
						leaks[5],
					],
				}),
				runRow({ source: leaks[1] }),
			],
			NOW,
		);
		const text = JSON.stringify(status);
		for (const leak of leaks) expect(text).not.toContain(leak);
		// An unknown state drops the task; an unknown class reads `blocked` or `import_failed`.
		expect(status.releaseTasks.map((task) => task.id)).toEqual(["374-es-reimport", "t-failed"]);
		expect(status.releaseTasks[0]?.lastAttempt.block).toEqual({
			class: "blocked",
			approvalBound: null,
			guards: [
				{ name: "guard", approvable: false, share: null, measure: "guard" },
				{
					name: "breaker.modified",
					approvable: false,
					share: 0.5,
					measure: "breaker.modified 50.00%",
				},
			],
		});
		expect(status.releaseTasks[1]?.lastAttempt).toMatchObject({
			failure: "import_failed",
			exitCode: null,
		});
		expect(status.imports).toEqual([
			expect.objectContaining({
				source: "es",
				status: "unknown",
				failedGuards: ["guard", "breaker.unpublished"],
				leftOut: [{ source: "es-reses", stage: "other" }],
			}),
		]);
	});
});
