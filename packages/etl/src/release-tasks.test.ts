/**
 * The release tasks' files (`./release-tasks/`) and the registry that gathers them: every file
 * is gathered, in the order its name gives, under Vitest as in the CLI that Bun bundles.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { releaseTaskFiles, TASK_DIRECTORY, taskFiles } from "./release-task-files";
import { RELEASE_TASKS } from "./release-tasks";

/**
 * The tasks of the single list the files replaced (#304), in its order: production's
 * `release_task_runs` holds rows under these ids. Their files are numbered 0001 to 0037 by that
 * position; no file is ever added among them.
 */
const LISTED_BEFORE_FILES = [
	"210-outbox",
	"227-at-reimport",
	"229-pl-reimport",
	"231-no-reimport-1",
	"231-no-reimport-2",
	"231-fi-reimport-1",
	"231-fi-reimport-2",
	"231-lt-reimport-1",
	"231-lt-reimport-2",
	"231-ee-reimport",
	"231-ie-reimport-1",
	"231-ie-reimport-2",
	"239-fi-places",
	"239-ie-places",
	"239-place-names",
	"239-ie-reimport",
	"251-hr-places",
	"251-hr-import",
	"246-nl-places",
	"246-nl-import",
	"246-nl-place-names",
	"247-be-places",
	"247-be-import",
	"247-be-place-names",
	"273-hr-places",
	"273-hr-import",
	"275-market-tags",
	"279-se-reimport-1",
	"279-se-reimport-2",
	"281-no-reimport-1",
	"281-no-reimport-2",
	"277-fi-reimport-1",
	"277-fi-reimport-2",
	"282-ee-reimport",
	"282-market-tags",
	"287-de-reimport",
	"287-ch-reimport",
];

describe("the release task files", () => {
	it("keep the tasks listed before them first, in the same order", () => {
		expect(RELEASE_TASKS.slice(0, LISTED_BEFORE_FILES.length).map((task) => task.id)).toEqual(
			LISTED_BEFORE_FILES,
		);
		const numbered = taskFiles().filter((file) => file.order <= LISTED_BEFORE_FILES.length);
		expect(numbered.map((file) => file.id)).toEqual(LISTED_BEFORE_FILES);
		expect(numbered.map((file) => file.order)).toEqual(LISTED_BEFORE_FILES.map((_, i) => i + 1));
	});

	// Two PRs never share an issue number, so they never add the same file name or order.
	it("number every later task by the issue or PR its id starts with", () => {
		for (const file of taskFiles().filter((entry) => entry.order > LISTED_BEFORE_FILES.length)) {
			expect(file.order, file.name).toBe(Number(/^(\d+)-/.exec(file.id)?.[1]));
		}
	});

	it("are all gathered, each once", () => {
		const names = readdirSync(TASK_DIRECTORY).filter((name) => name.endsWith(".ts"));
		expect(RELEASE_TASKS.map((task) => task.id).sort()).toEqual(
			taskFiles()
				.map((file) => file.id)
				.sort(),
		);
		expect(RELEASE_TASKS).toHaveLength(names.length);
	});

	it("are the same tasks, in the same order, in the CLI Bun bundles", () => {
		const out = mkdtempSync(join(tmpdir(), "apercura-release-tasks-"));
		try {
			const registry = fileURLToPath(new URL("./release-tasks.ts", import.meta.url));
			const bundle = join(out, "registry.js");
			const build = spawnSync("bun", ["build", registry, "--target=bun", `--outfile=${bundle}`], {
				encoding: "utf8",
			});
			expect(build.status, build.stderr).toBe(0);
			const print = spawnSync(
				"bun",
				[
					"-e",
					"const { RELEASE_TASKS } = await import(process.argv[1]); console.log(JSON.stringify(RELEASE_TASKS));",
					bundle,
				],
				{ encoding: "utf8", cwd: out },
			);
			expect(print.status, print.stderr).toBe(0);
			expect(JSON.parse(print.stdout)).toEqual(RELEASE_TASKS);
		} finally {
			rmSync(out, { recursive: true, force: true });
		}
	});
});

describe("releaseTaskFiles", () => {
	const directories: string[] = [];
	const write = (files: Record<string, string>) => {
		const directory = mkdtempSync(join(tmpdir(), "apercura-release-task-files-"));
		directories.push(directory);
		for (const [name, content] of Object.entries(files)) {
			writeFileSync(join(directory, name), content);
		}
		return directory;
	};
	const task = (id: string) =>
		`export default { id: "${id}", command: "etl:outbox", args: [], reason: "test" };\n`;

	afterEach(() => {
		for (const directory of directories.splice(0)) {
			rmSync(directory, { recursive: true, force: true });
		}
	});

	it("orders by the number, then by the name, and leaves the README out", async () => {
		const dir = write({
			"0310-310-b.ts": task("310-b"),
			"0002-9-a.ts": task("9-a"),
			"0310-310-a.ts": task("310-a"),
			"12000-12000-a.ts": task("12000-a"),
			"README.md": "# Rules\n",
		});
		const tasks = await releaseTaskFiles(dir);
		expect(tasks.map((entry) => entry.id)).toEqual(["9-a", "310-a", "310-b", "12000-a"]);
	});

	it("refuses a file it cannot gather rather than leave it out", async () => {
		await expect(releaseTaskFiles(write({ "310-a.ts": task("310-a") }))).rejects.toThrow(
			"not a release task file",
		);
		await expect(releaseTaskFiles(write({ "0310-310-a.ts": task("310-b") }))).rejects.toThrow(
			"whose id is 310-a",
		);
		await expect(
			releaseTaskFiles(write({ "0310-310-a.ts": "export const task = {};\n" })),
		).rejects.toThrow("whose id is 310-a");
	});
});
