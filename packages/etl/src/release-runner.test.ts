/**
 * The release tasks' runner without a database: a fake `sql` tag keeps `release_task_runs`,
 * `etl_runs`, the places' markets and the imports' lock in memory, and a fake spawner stands for
 * the `etl:*` processes.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { GuardCheck } from "./guards";
import type { Sql } from "./lib/db";
import {
	type AttemptRow,
	type BlockedRun,
	MAX_ATTEMPTS,
	MAX_INTERRUPTIONS,
	runReleaseTasks,
	type Spawner,
	taskStates,
	validateTasks,
	withinBound,
} from "./release-runner";
import { RELEASE_TASKS, type ReleaseTask } from "./release-tasks";

type Row = {
	id: number;
	taskId: string;
	attempt: number;
	status: string;
	command: string;
	exitCode: number | null;
	etlRunId: number | null;
	approvedRunId: number | null;
	detail: string | null;
};
type EtlRun = BlockedRun & { source: string; status: string };

/** An in-memory database answering the runner's queries, matched on their first words. */
function fakeDb(options: { markets?: string[]; lockHeld?: boolean } = {}) {
	const state = {
		rows: [] as Row[],
		etlRuns: [] as EtlRun[],
		markets: new Set(options.markets ?? []),
		lockHeld: options.lockHeld ?? false,
		lockTaken: 0,
	};
	const text = (strings: TemplateStringsArray) => strings.join("?").replace(/\s+/g, " ").trim();
	const tag = (strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]> => {
		const query = text(strings);
		if (query.startsWith('SELECT task_id AS "taskId", status, attempt, detail FROM')) {
			return Promise.resolve(
				state.rows.map(({ taskId, status, attempt, detail }) => ({
					taskId,
					status,
					attempt,
					detail,
				})),
			);
		}
		if (query.startsWith("UPDATE directory.release_task_runs SET status = 'interrupted'")) {
			const stale = state.rows.filter((row) => row.status === "running");
			for (const row of stale) row.status = "interrupted";
			return Promise.resolve(stale.map(({ taskId }) => ({ taskId })));
		}
		if (query.startsWith("SELECT EXISTS (SELECT 1 FROM directory.places")) {
			const markets = values[0] as string[];
			return Promise.resolve([{ present: markets.some((market) => state.markets.has(market)) }]);
		}
		if (query.startsWith("SELECT max(id) AS id FROM directory.etl_runs")) {
			return Promise.resolve([{ id: state.etlRuns.at(-1)?.id ?? null }]);
		}
		if (query.startsWith("SELECT id, status, guards, stats FROM directory.etl_runs")) {
			const [source, after] = values as [string, number];
			const run = state.etlRuns.filter((r) => r.source === source && r.id > after).at(-1);
			return Promise.resolve(run ? [run] : []);
		}
		if (
			query.startsWith(
				"INSERT INTO directory.release_task_runs (task_id, attempt, status, command) VALUES",
			)
		) {
			const [taskId, attempt, command] = values as [string, number, string];
			const id = state.rows.length + 1;
			state.rows.push({
				id,
				taskId,
				attempt,
				status: "running",
				command,
				exitCode: null,
				etlRunId: null,
				approvedRunId: null,
				detail: null,
			});
			return Promise.resolve([{ id }]);
		}
		if (
			query.startsWith(
				"INSERT INTO directory.release_task_runs (task_id, attempt, status, command, exit_code",
			)
		) {
			const [taskId, attempt, status, command, exitCode, etlRunId, approvedRunId, detail] =
				values as [
					string,
					number,
					string,
					string,
					number | null,
					number | null,
					number | null,
					string | null,
				];
			state.rows.push({
				id: state.rows.length + 1,
				taskId,
				attempt,
				status,
				command,
				exitCode,
				etlRunId,
				approvedRunId,
				detail,
			});
			return Promise.resolve([]);
		}
		if (query.startsWith("UPDATE directory.release_task_runs SET status = ?")) {
			const [status, exitCode, etlRunId, approvedRunId, detail, id] = values as [
				string,
				number | null,
				number | null,
				number | null,
				string | null,
				number,
			];
			const row = state.rows.find((r) => r.id === id);
			if (row) Object.assign(row, { status, exitCode, etlRunId, approvedRunId, detail });
			return Promise.resolve([]);
		}
		return Promise.reject(new Error(`Unexpected query: ${query}`));
	};
	const reserve = async () => {
		const reserved = (strings: TemplateStringsArray) => {
			const query = text(strings);
			if (query.startsWith("SELECT pg_try_advisory_lock")) {
				const locked = !state.lockHeld;
				if (locked) {
					state.lockHeld = true;
					state.lockTaken++;
				}
				return Promise.resolve([{ locked, pid: 4242 }]);
			}
			if (query.startsWith("SELECT pg_advisory_unlock")) {
				state.lockHeld = false;
				return Promise.resolve([]);
			}
			return Promise.reject(new Error(`Unexpected query on the reserved connection: ${query}`));
		};
		return Object.assign(reserved, { release: () => {} });
	};
	const sql = Object.assign(tag, { reserve }) as unknown as Sql;
	/** Records an import run, as an `etl:*` process would. */
	const addRun = (run: Omit<EtlRun, "id">) => {
		const id = (state.etlRuns.at(-1)?.id ?? 100) + 1;
		state.etlRuns.push({ id, ...run });
		return id;
	};
	return { sql, state, addRun };
}

type Call = { argv: string[]; env: NodeJS.ProcessEnv };

/** A spawner answering each command with the next code of its script (default 0). */
function fakeSpawner(script: (argv: string[], call: number) => number | Promise<number> = () => 0) {
	const calls: Call[] = [];
	const spawn: Spawner = async (argv, env) => {
		calls.push({ argv, env });
		return script(argv, calls.length);
	};
	return { spawn, calls };
}

const task = (id: string, extra: Partial<ReleaseTask> = {}): ReleaseTask => ({
	id,
	command: "etl:outbox",
	args: [],
	reason: `test ${id}`,
	...extra,
});

const breaker = (name: string, ok: boolean): GuardCheck => ({
	name,
	ok,
	approvable: true,
	detail: `${name} detail`,
});

const blockedStats = (unpublished: number, previousIndexable = 1000, updated = 0) => ({
	readModels: { pages: { previousTotal: 1200, previousIndexable, updated, unpublished } },
});

const quiet = () => {};

describe("the checked-in release tasks", () => {
	it("are a valid list: unique ids, dependencies listed before, bounds as shares", () => {
		expect(() => validateTasks(RELEASE_TASKS)).not.toThrow();
	});

	it("never pass --approve themselves, and re-import a market only where it has data", () => {
		for (const entry of RELEASE_TASKS) {
			expect(entry.args.join(" ")).not.toContain("--approve");
			if (entry.approve) expect(entry.markets?.length).toBeGreaterThan(0);
		}
	});

	it("import a market's places before its other names", () => {
		const index = (id: string) => RELEASE_TASKS.findIndex((entry) => entry.id === id);
		expect(index("239-fi-places")).toBeLessThan(index("239-place-names"));
		expect(index("246-nl-places")).toBeLessThan(index("246-nl-place-names"));
		expect(index("247-be-places")).toBeLessThan(index("247-be-place-names"));
		expect(index("251-hr-places")).toBeLessThan(index("251-hr-import"));
		expect(index("273-hr-places")).toBeLessThan(index("273-hr-import"));
		expect(index("295-dk-open-1")).toBeLessThan(index("295-dk-open-2"));
		expect(index("296-sk-open-1")).toBeLessThan(index("296-sk-open-2"));
		expect(index("296-sk-open-2")).toBeLessThan(index("296-sk-open-3"));
		expect(index("294-is-open-1")).toBeLessThan(index("294-is-open-2"));
	});

	// A skip is final: a market's first import with `markets` would never run where the market
	// has no places yet (#273). Production as #264 found it: no Croatian, Dutch or Belgian places.
	it("open a new market on a database with no places for it", async () => {
		const opening = [
			["etl:places", "--country", "hr"],
			["etl:hr"],
			["etl:places", "--country", "nl"],
			["etl:nl"],
			["etl:place-names", "--country", "nl"],
			["etl:places", "--country", "be"],
			["etl:be"],
			["etl:place-names", "--country", "be"],
			["etl:places", "--country", "dk"],
			["etl:dk"],
			["etl:places", "--country", "sk"],
			["etl:sk"],
			["etl:place-names", "--country", "sk"],
			["etl:places", "--country", "is"],
			["etl:is"],
		];
		const older = ["FR", "AT", "PL", "NO", "FI", "LT", "EE", "IE", "SE", "LV", "CY"];
		for (const markets of [older, []]) {
			const db = fakeDb({ markets });
			const { spawn, calls } = fakeSpawner();
			const summary = await runReleaseTasks({
				sql: db.sql,
				tasks: RELEASE_TASKS,
				spawn,
				env: {},
				log: quiet,
			});
			expect(summary).toMatchObject({ status: "done", pending: 0 });
			const ran = calls.map((call) => call.argv);
			for (const argv of opening) expect(ran).toContainEqual(argv);
			const states = new Map(db.state.rows.map((row) => [row.taskId, row.status]));
			for (const id of [
				"273-hr-places",
				"273-hr-import",
				"246-nl-import",
				"247-be-import",
				"295-dk-open-1",
				"295-dk-open-2",
				"296-sk-open-1",
				"296-sk-open-2",
				"296-sk-open-3",
				"294-is-open-1",
				"294-is-open-2",
			]) {
				expect(states.get(id)).toBe("succeeded");
			}
			// The mistake kept for the record: skipped for good, and never run again.
			expect(states.get("251-hr-places")).toBe("skipped");
			expect(states.get("251-hr-import")).toBe("skipped");
		}
	});

	it("record a skip as final: a market that gains places later does not run it again", async () => {
		const db = fakeDb();
		const tasks = [task("hr", { command: "etl:hr", markets: ["HR"] })];
		await runReleaseTasks({ sql: db.sql, tasks, spawn: fakeSpawner().spawn, env: {}, log: quiet });
		db.state.markets.add("HR");
		const { spawn, calls } = fakeSpawner();
		const summary = await runReleaseTasks({ sql: db.sql, tasks, spawn, env: {}, log: quiet });
		expect(calls).toEqual([]);
		expect(summary).toMatchObject({ status: "idle", pending: 0 });
	});

	it("rejects a duplicate id, a dependency listed after, a bound that is not a share", () => {
		expect(() => validateTasks([task("a"), task("a")])).toThrow(/twice/);
		expect(() => validateTasks([task("a", { after: ["b"] }), task("b")])).toThrow(/not listed/);
		expect(() => validateTasks([task("a", { approve: { maxUnpublished: 5 } })])).toThrow(/share/);
		expect(() => validateTasks([task("a", { args: ["--approve=12"] })])).toThrow(/bound/);
	});
});

describe("task states", () => {
	const tasks = [task("a"), task("b"), task("c")];

	it("are pending until an attempt succeeded, was skipped or was blocked", () => {
		const states = taskStates(tasks, [
			{ taskId: "a", status: "failed" },
			{ taskId: "a", status: "succeeded" },
			{ taskId: "b", status: "interrupted" },
		]);
		expect(states.get("a")).toEqual({
			kind: "succeeded",
			attempts: 2,
			failures: 1,
			interruptions: 0,
		});
		expect(states.get("b")).toEqual({
			kind: "pending",
			attempts: 1,
			failures: 0,
			interruptions: 1,
		});
		expect(states.get("c")).toEqual({
			kind: "pending",
			attempts: 0,
			failures: 0,
			interruptions: 0,
		});
	});

	it("give a task up after its third failure; interruptions are no failures", () => {
		const rows: AttemptRow[] = [
			{ taskId: "a", status: "failed" },
			{ taskId: "a", status: "interrupted" },
			{ taskId: "a", status: "failed" },
			{ taskId: "a", status: "interrupted" },
		];
		expect(taskStates(tasks, rows).get("a")).toEqual({
			kind: "pending",
			attempts: 4,
			failures: 2,
			interruptions: 2,
		});
		expect(taskStates(tasks, [...rows, { taskId: "a", status: "failed" }]).get("a")).toEqual({
			kind: "gave_up",
			attempts: 5,
			failures: MAX_ATTEMPTS,
			interruptions: 2,
		});
	});

	it("give a task up after its tenth interruption, a process that ends every time", () => {
		const interrupted = (count: number): AttemptRow[] =>
			Array.from({ length: count }, () => ({ taskId: "a", status: "interrupted" }));
		expect(taskStates(tasks, interrupted(MAX_INTERRUPTIONS - 1)).get("a")?.kind).toBe("pending");
		expect(taskStates(tasks, interrupted(MAX_INTERRUPTIONS)).get("a")).toEqual({
			kind: "gave_up",
			attempts: MAX_INTERRUPTIONS,
			failures: 0,
			interruptions: MAX_INTERRUPTIONS,
		});
		expect(MAX_INTERRUPTIONS).toBeGreaterThan(MAX_ATTEMPTS);
	});

	it("count neither a running attempt nor a blocked one as a failure", () => {
		const states = taskStates(tasks, [
			{ taskId: "a", status: "running" },
			{ taskId: "b", status: "failed" },
			{ taskId: "b", status: "blocked" },
		]);
		expect(states.get("a")).toEqual({
			kind: "pending",
			attempts: 1,
			failures: 0,
			interruptions: 0,
		});
		expect(states.get("b")).toEqual({
			kind: "blocked",
			attempts: 2,
			failures: 1,
			interruptions: 0,
		});
	});

	it("number the next attempt after the last recorded one", () => {
		const states = taskStates(tasks, [
			{ taskId: "a", status: "interrupted", attempt: 2 },
			{ taskId: "a", status: "interrupted", attempt: 5 },
		]);
		expect(states.get("a")).toEqual({
			kind: "pending",
			attempts: 5,
			failures: 0,
			interruptions: 2,
		});
	});

	it("retry a task given up by interruptions alone, and the task skipped after it", () => {
		// Recorded before #297: three interruptions gave `a` up, and `b` was skipped after it.
		const chain = [task("a"), task("b", { after: ["a"] }), task("c", { after: ["b"] })];
		const rows: AttemptRow[] = [
			{ taskId: "a", status: "interrupted", attempt: 1 },
			{ taskId: "a", status: "interrupted", attempt: 2 },
			{ taskId: "a", status: "interrupted", attempt: 3 },
			{ taskId: "b", status: "skipped", attempt: 1, detail: "a was given up" },
			{ taskId: "c", status: "skipped", attempt: 1, detail: "no places of FI in this database" },
		];
		const states = taskStates(chain, rows);
		expect(states.get("a")?.kind).toBe("pending");
		expect(states.get("b")).toEqual({
			kind: "pending",
			attempts: 1,
			failures: 0,
			interruptions: 0,
		});
		// Any other skip stays final.
		expect(states.get("c")?.kind).toBe("skipped");

		// Given up by real failures: the skip after it holds.
		const failed = rows.map(
			(row): AttemptRow => (row.taskId === "a" ? { ...row, status: "failed" } : row),
		);
		expect(taskStates(chain, failed).get("a")?.kind).toBe("gave_up");
		expect(taskStates(chain, failed).get("b")?.kind).toBe("skipped");
	});
});

describe("runReleaseTasks", () => {
	it("runs the pending tasks in their order, one at a time, under the lock it hands down", async () => {
		const db = fakeDb({ markets: ["AT"] });
		const order: string[] = [];
		let running = 0;
		const { spawn, calls } = fakeSpawner(async (argv) => {
			running++;
			expect(running).toBe(1);
			expect(db.state.lockHeld).toBe(true);
			order.push(argv.join(" "));
			await new Promise((resolve) => setTimeout(resolve, 1));
			running--;
			return 0;
		});
		const summary = await runReleaseTasks({
			sql: db.sql,
			tasks: [
				task("one"),
				task("two", { command: "etl:at", args: ["--force"], markets: ["AT"] }),
				task("three", { command: "etl:places", args: ["--country", "at"], after: ["two"] }),
			],
			spawn,
			env: { ETL_AT_SCHEDULE_ARGS: "--sources wien" },
			log: quiet,
		});
		expect(order).toEqual([
			"etl:outbox",
			// The market's scheduled flags first, the task's own after them.
			"etl:at --sources wien --force",
			"etl:places --country at",
		]);
		expect(calls.every((call) => call.env.ETL_IMPORT_LOCK_HOLDER === "4242")).toBe(true);
		expect(summary).toMatchObject({ status: "done", pending: 0, exitCode: 0 });
		expect(db.state.rows.map((row) => [row.taskId, row.attempt, row.status, row.exitCode])).toEqual(
			[
				["one", 1, "succeeded", 0],
				["two", 1, "succeeded", 0],
				["three", 1, "succeeded", 0],
			],
		);
		expect(db.state.lockHeld).toBe(false);
	});

	it("is idempotent: a second run finds nothing pending and takes no lock", async () => {
		const db = fakeDb();
		const tasks = [task("one"), task("two")];
		const first = fakeSpawner();
		await runReleaseTasks({ sql: db.sql, tasks, spawn: first.spawn, env: {}, log: quiet });
		expect(first.calls).toHaveLength(2);

		const second = fakeSpawner();
		const summary = await runReleaseTasks({
			sql: db.sql,
			tasks,
			spawn: second.spawn,
			env: {},
			log: quiet,
		});
		expect(summary).toMatchObject({ status: "idle", pending: 0, exitCode: 0 });
		expect(second.calls).toHaveLength(0);
		expect(db.state.lockTaken).toBe(1);
		expect(db.state.rows).toHaveLength(2);
	});

	it("runs only the tasks added since: a new task after done ones", async () => {
		const db = fakeDb();
		await runReleaseTasks({
			sql: db.sql,
			tasks: [task("one")],
			spawn: fakeSpawner().spawn,
			env: {},
			log: quiet,
		});
		const later = fakeSpawner();
		await runReleaseTasks({
			sql: db.sql,
			tasks: [task("one"), task("two", { command: "etl:places", args: ["--country", "fr"] })],
			spawn: later.spawn,
			env: {},
			log: quiet,
		});
		expect(later.calls.map((call) => call.argv.join(" "))).toEqual(["etl:places --country fr"]);
	});

	it("retries a failed task at the next run, at most three attempts, the tasks after it waiting", async () => {
		const db = fakeDb();
		const tasks = [
			task("flaky", { command: "etl:places", args: ["--country", "zz"] }),
			task("next"),
		];
		const script = (argv: string[]) => (argv[0] === "etl:places" ? 1 : 0);

		for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt++) {
			const { spawn, calls } = fakeSpawner(script);
			const summary = await runReleaseTasks({ sql: db.sql, tasks, spawn, env: {}, log: quiet });
			expect(summary).toMatchObject({ status: "failed", exitCode: 1, pending: 2 });
			// The batch stops at the failure: `next` waits.
			expect(calls.map((call) => call.argv[0])).toEqual(["etl:places"]);
		}

		const last = fakeSpawner(script);
		const summary = await runReleaseTasks({
			sql: db.sql,
			tasks,
			spawn: last.spawn,
			env: {},
			log: quiet,
		});
		// Third failure: given up, and the batch goes on.
		expect(last.calls.map((call) => call.argv[0])).toEqual(["etl:places", "etl:outbox"]);
		expect(summary).toMatchObject({ status: "failed", exitCode: 1, pending: 0 });
		expect(db.state.rows.filter((row) => row.taskId === "flaky").map((row) => row.attempt)).toEqual(
			[1, 2, 3],
		);

		const after = fakeSpawner(script);
		expect(
			await runReleaseTasks({ sql: db.sql, tasks, spawn: after.spawn, env: {}, log: quiet }),
		).toMatchObject({ status: "idle" });
		expect(after.calls).toHaveLength(0);
	});

	it("stops at once, records nothing, when another import holds the lock", async () => {
		const db = fakeDb({ lockHeld: true });
		const { spawn, calls } = fakeSpawner();
		const messages: string[] = [];
		const summary = await runReleaseTasks({
			sql: db.sql,
			tasks: [task("one"), task("two")],
			spawn,
			env: {},
			log: (message) => messages.push(message),
		});
		expect(summary).toMatchObject({ status: "locked", pending: 2, exitCode: 0 });
		expect(calls).toHaveLength(0);
		expect(db.state.rows).toHaveLength(0);
		expect(messages.join("\n")).toMatch(/another import holds the lock/);
		// Still held by the other import: the runner never released what it did not take.
		expect(db.state.lockHeld).toBe(true);
	});

	it("counts an attempt its process left running as interrupted, and retries it", async () => {
		const db = fakeDb();
		db.state.rows.push({
			id: 1,
			taskId: "one",
			attempt: 1,
			status: "running",
			command: "etl:outbox",
			exitCode: null,
			etlRunId: null,
			approvedRunId: null,
			detail: null,
		});
		const { spawn, calls } = fakeSpawner();
		await runReleaseTasks({ sql: db.sql, tasks: [task("one")], spawn, env: {}, log: quiet });
		expect(calls).toHaveLength(1);
		expect(db.state.rows.map((row) => [row.attempt, row.status])).toEqual([
			[1, "interrupted"],
			[2, "succeeded"],
		]);
	});

	it("does not count interruptions as failures: a task interrupted by many deploys still runs", async () => {
		const db = fakeDb();
		// Five deploys in a row ended the attempt: four already recorded interrupted, the last one
		// left running.
		for (let attempt = 1; attempt <= 5; attempt++) {
			db.state.rows.push({
				id: attempt,
				taskId: "long",
				attempt,
				status: attempt < 5 ? "interrupted" : "running",
				command: "etl:fi --force",
				exitCode: null,
				etlRunId: null,
				approvedRunId: null,
				detail: null,
			});
		}
		const messages: string[] = [];
		const { spawn, calls } = fakeSpawner();
		const summary = await runReleaseTasks({
			sql: db.sql,
			tasks: [task("long", { command: "etl:fi", args: ["--force"] }), task("next")],
			spawn,
			env: {},
			log: (message) => messages.push(message),
		});
		expect(calls.map((call) => call.argv[0])).toEqual(["etl:fi", "etl:outbox"]);
		expect(summary).toMatchObject({ status: "done", exitCode: 0, pending: 0 });
		expect(
			db.state.rows.filter((row) => row.taskId === "long").map((row) => [row.attempt, row.status]),
		).toEqual([
			[1, "interrupted"],
			[2, "interrupted"],
			[3, "interrupted"],
			[4, "interrupted"],
			[5, "interrupted"],
			[6, "succeeded"],
		]);
		const log = messages.join("\n");
		expect(log).toMatch(
			/long: the last attempt was interrupted \(5 of 10 interruptions\); retried/,
		);
		expect(log).toMatch(/attempt 6; so far 0 of 3 failures, 5 of 10 interruptions/);
	});

	it("gives a task up at its tenth interruption, alerts, and goes on with the batch", async () => {
		const db = fakeDb();
		for (let attempt = 1; attempt <= MAX_INTERRUPTIONS; attempt++) {
			db.state.rows.push({
				id: attempt,
				taskId: "oom",
				attempt,
				status: attempt < MAX_INTERRUPTIONS ? "interrupted" : "running",
				command: "etl:fi",
				exitCode: null,
				etlRunId: null,
				approvedRunId: null,
				detail: null,
			});
		}
		const messages: string[] = [];
		const { spawn, calls } = fakeSpawner();
		const summary = await runReleaseTasks({
			sql: db.sql,
			tasks: [
				task("oom", { command: "etl:fi" }),
				task("after-oom", { after: ["oom"] }),
				task("next"),
			],
			spawn,
			env: {},
			log: (message) => messages.push(message),
		});
		expect(calls.map((call) => call.argv[0])).toEqual(["etl:outbox"]);
		expect(summary).toMatchObject({ status: "failed", exitCode: 1, pending: 0 });
		expect(summary.ran.map((entry) => [entry.id, entry.status])).toEqual([
			["after-oom", "skipped"],
			["next", "succeeded"],
		]);
		expect(messages.join("\n")).toMatch(
			/oom: the last attempt was interrupted \(10 of 10 interruptions\); given up/,
		);
	});

	it("never marks an attempt interrupted while another process holds the lock", async () => {
		const db = fakeDb({ lockHeld: true });
		db.state.rows.push({
			id: 1,
			taskId: "long",
			attempt: 1,
			status: "running",
			command: "etl:fi",
			exitCode: null,
			etlRunId: null,
			approvedRunId: null,
			detail: null,
		});
		const { spawn, calls } = fakeSpawner();
		const summary = await runReleaseTasks({
			sql: db.sql,
			tasks: [task("long", { command: "etl:fi" })],
			spawn,
			env: {},
			log: quiet,
		});
		// The live attempt keeps its row and runs alone.
		expect(summary).toMatchObject({ status: "locked", pending: 1 });
		expect(calls).toHaveLength(0);
		expect(db.state.rows.map((row) => row.status)).toEqual(["running"]);
	});

	it("runs again a task given up by interruptions before #297, and the task skipped after it", async () => {
		const db = fakeDb();
		for (let attempt = 1; attempt <= 3; attempt++) {
			db.state.rows.push({
				id: attempt,
				taskId: "fi",
				attempt,
				status: "interrupted",
				command: "etl:fi",
				exitCode: null,
				etlRunId: null,
				approvedRunId: null,
				detail: "interrupted (its process ended)",
			});
		}
		db.state.rows.push({
			id: 4,
			taskId: "fi-names",
			attempt: 1,
			status: "skipped",
			command: "etl:place-names",
			exitCode: null,
			etlRunId: null,
			approvedRunId: null,
			detail: "fi was given up",
		});
		const { spawn, calls } = fakeSpawner();
		const summary = await runReleaseTasks({
			sql: db.sql,
			tasks: [
				task("fi", { command: "etl:fi" }),
				task("fi-names", { command: "etl:place-names", after: ["fi"] }),
			],
			spawn,
			env: {},
			log: quiet,
		});
		expect(calls.map((call) => call.argv[0])).toEqual(["etl:fi", "etl:place-names"]);
		expect(summary).toMatchObject({ status: "done", pending: 0 });
		expect(db.state.rows.slice(4).map((row) => [row.taskId, row.attempt, row.status])).toEqual([
			["fi", 4, "succeeded"],
			["fi-names", 2, "succeeded"],
		]);
	});

	it("skips a task whose markets have no places, and one after a task that was blocked", async () => {
		const db = fakeDb({ markets: ["FR"] });
		const { spawn, calls } = fakeSpawner((argv) => {
			if (argv[0] === "etl:no") {
				db.addRun({
					source: "no",
					status: "blocked",
					guards: [breaker("no.rows", false)],
					stats: null,
				});
				return 2;
			}
			return 0;
		});
		const summary = await runReleaseTasks({
			sql: db.sql,
			tasks: [
				task("at", { command: "etl:at", args: ["--force"], markets: ["AT"] }),
				task("no", { command: "etl:no", args: ["--force"], markets: ["FR"] }),
				task("no-2", { command: "etl:no", args: ["--force"], markets: ["FR"], after: ["no"] }),
				task("outbox"),
			],
			spawn,
			env: {},
			log: quiet,
		});
		expect(calls.map((call) => call.argv[0])).toEqual(["etl:no", "etl:outbox"]);
		expect(db.state.rows.map((row) => [row.taskId, row.status])).toEqual([
			["at", "skipped"],
			["no", "blocked"],
			["no-2", "skipped"],
			["outbox", "succeeded"],
		]);
		expect(db.state.rows[0]?.detail).toBe("no places of AT in this database");
		expect(db.state.rows[2]?.detail).toBe("no was blocked");
		expect(summary).toMatchObject({ status: "blocked", exitCode: 2, pending: 0 });
	});

	it("is off with ETL_RELEASE_TASKS=false", async () => {
		const db = fakeDb();
		const { spawn, calls } = fakeSpawner();
		const summary = await runReleaseTasks({
			sql: db.sql,
			tasks: [task("one")],
			spawn,
			env: { ETL_RELEASE_TASKS: "false" },
			log: quiet,
		});
		expect(summary.status).toBe("off");
		expect(calls).toHaveLength(0);
	});
});

describe("approving a block the task expected", () => {
	const reimport = (approve: ReleaseTask["approve"]) =>
		task("no-reimport", { command: "etl:no", args: ["--force"], markets: ["NO"], approve });

	/** `etl:no` blocks once with these guards and stats, then succeeds when approved. */
	const blockingOnce = (
		db: ReturnType<typeof fakeDb>,
		guards: GuardCheck[],
		stats: BlockedRun["stats"],
	) =>
		fakeSpawner((argv) => {
			if (argv.some((arg) => arg.startsWith("--approve="))) {
				db.addRun({ source: "no", status: "succeeded", guards: [], stats: null });
				return 0;
			}
			db.addRun({ source: "no", status: "blocked", guards, stats });
			return 2;
		});

	it("approves a breaker within the bound with --approve=<the blocked run> and the same flags", async () => {
		const db = fakeDb({ markets: ["NO"] });
		const { spawn, calls } = blockingOnce(
			db,
			[breaker("breaker.unpublished", false), breaker("breaker.modified", true)],
			blockedStats(21),
		);
		const summary = await runReleaseTasks({
			sql: db.sql,
			tasks: [reimport({ maxUnpublished: 0.04 })],
			spawn,
			env: {},
			log: quiet,
		});
		expect(calls.map((call) => call.argv.join(" "))).toEqual([
			"etl:no --force",
			"etl:no --force --approve=101",
		]);
		expect(summary).toMatchObject({ status: "done", exitCode: 0 });
		expect(db.state.rows[0]).toMatchObject({
			status: "succeeded",
			exitCode: 0,
			etlRunId: 102,
			approvedRunId: 101,
		});
		expect(db.state.rows[0]?.detail).toMatch(/breaker.unpublished 2.10% within 4.00%/);
	});

	it("never approves beyond the bound: recorded blocked, not retried", async () => {
		const db = fakeDb({ markets: ["NO"] });
		const { spawn, calls } = blockingOnce(
			db,
			[breaker("breaker.unpublished", false)],
			blockedStats(45),
		);
		const tasks = [reimport({ maxUnpublished: 0.04 })];
		const summary = await runReleaseTasks({ sql: db.sql, tasks, spawn, env: {}, log: quiet });
		expect(calls).toHaveLength(1);
		expect(summary).toMatchObject({ status: "blocked", exitCode: 2 });
		expect(db.state.rows[0]).toMatchObject({
			status: "blocked",
			exitCode: 2,
			etlRunId: 101,
			approvedRunId: null,
		});
		expect(db.state.rows[0]?.detail).toMatch(/4.50% is above the task's bound 4.00%/);

		const again = fakeSpawner();
		await runReleaseTasks({ sql: db.sql, tasks, spawn: again.spawn, env: {}, log: quiet });
		expect(again.calls).toHaveLength(0);
	});

	it("never approves a guard the bound does not name, nor without a bound", async () => {
		const db = fakeDb({ markets: ["NO"] });
		const { spawn, calls } = blockingOnce(
			db,
			[breaker("breaker.unpublished", false), breaker("breaker.modified", false)],
			blockedStats(10, 1000, 600),
		);
		await runReleaseTasks({
			sql: db.sql,
			tasks: [
				reimport({ maxUnpublished: 0.04 }),
				task("unbounded", { command: "etl:no", markets: ["NO"] }),
			],
			spawn,
			env: {},
			log: quiet,
		});
		expect(calls.map((call) => call.argv.join(" "))).toEqual(["etl:no --force", "etl:no"]);
		expect(db.state.rows.map((row) => row.status)).toEqual(["blocked", "blocked"]);
		expect(db.state.rows[0]?.detail).toMatch(/breaker.modified is outside the task's bound/);
		expect(db.state.rows[1]?.detail).toMatch(/no approval bound/);
	});

	it("keeps the files of a live source and approves on them (--work-dir, then --source-dir)", async () => {
		const db = fakeDb({ markets: ["NO"] });
		const { spawn, calls } = blockingOnce(
			db,
			[breaker("breaker.unpublished", false)],
			blockedStats(30),
		);
		await runReleaseTasks({
			sql: db.sql,
			tasks: [reimport({ maxUnpublished: 0.04, sameFiles: true })],
			spawn,
			env: {},
			log: quiet,
		});
		const [first, approval] = calls.map((call) => call.argv);
		const workDir = first?.[first.indexOf("--work-dir") + 1];
		expect(workDir).toMatch(/apercura-release-no-reimport-/);
		expect(approval).toEqual(["etl:no", "--force", "--approve=101", "--source-dir", workDir]);
	});

	it("retries when the approval fails (the files changed since the block)", async () => {
		const db = fakeDb({ markets: ["NO"] });
		const { spawn } = fakeSpawner((argv) => {
			if (argv.some((arg) => arg.startsWith("--approve="))) return 1;
			db.addRun({
				source: "no",
				status: "blocked",
				guards: [breaker("breaker.unpublished", false)],
				stats: blockedStats(20),
			});
			return 2;
		});
		const summary = await runReleaseTasks({
			sql: db.sql,
			tasks: [reimport({ maxUnpublished: 0.04 })],
			spawn,
			env: {},
			log: quiet,
		});
		expect(summary).toMatchObject({ status: "failed", pending: 1 });
		expect(db.state.rows[0]).toMatchObject({ status: "failed", exitCode: 1, approvedRunId: 101 });
	});
});

describe("withinBound", () => {
	const run = (guards: GuardCheck[], stats: BlockedRun["stats"]): BlockedRun => ({
		id: 7,
		guards,
		stats,
	});

	it("needs page counts to measure a breaker", () => {
		expect(
			withinBound(run([breaker("breaker.unpublished", false)], null), { maxUnpublished: 0.5 }),
		).toMatchObject({
			ok: false,
		});
	});

	it("refuses a guard that cannot be approved, even within a bound", () => {
		const integrity = { ...breaker("breaker.unpublished", false), approvable: false };
		expect(withinBound(run([integrity], blockedStats(1)), { maxUnpublished: 0.5 }).ok).toBe(false);
	});

	it("accepts both breakers within their bounds", () => {
		const verdict = withinBound(
			run(
				[breaker("breaker.unpublished", false), breaker("breaker.modified", false)],
				blockedStats(30, 1000, 150),
			),
			{ maxUnpublished: 0.04, maxModified: 0.15 },
		);
		expect(verdict).toEqual({
			ok: true,
			reason: "breaker.unpublished 3.00% within 4.00%, breaker.modified 12.50% within 15.00%",
		});
	});
});

describe("the public import status (migration 0057, #382)", () => {
	it("gives up a task at the runner's caps", () => {
		// `directory.release_task_status()` derives the states as `taskStates` does, with the caps as
		// its parameters' defaults: the latest migration that defines it must keep them equal.
		const drizzle = join(import.meta.dirname, "..", "..", "db", "drizzle");
		const latest = readdirSync(drizzle)
			.filter((name) => name.endsWith(".sql"))
			.sort()
			.map((name) => readFileSync(join(drizzle, name), "utf8"))
			.filter((text) => /FUNCTION directory\.release_task_status\(/.test(text))
			.at(-1);
		expect(latest).toMatch(new RegExp(`p_max_attempts integer DEFAULT ${MAX_ATTEMPTS}\\b`));
		expect(latest).toMatch(
			new RegExp(`p_max_interruptions integer DEFAULT ${MAX_INTERRUPTIONS}\\b`),
		);
	});
});
