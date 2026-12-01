/**
 * Gathers the release tasks' files (`./release-tasks/<order>-<id>.ts`, see the README there) in
 * their order: by `<order>`, a number, then by file name.
 *
 * A Bun macro: `./release-tasks.ts` imports it `with { type: "macro" }`, so Bun runs it when it
 * transpiles the registry, under `bun` as when it bundles the image's CLI
 * (`docker/build-cli.ts`), and writes the tasks it returns into the code as plain data. The
 * bundled CLI needs neither the directory nor a list of imports, and a PR adds a task without
 * touching a file another PR touches. Vitest knows no macros: it calls the function at run time,
 * on the same files.
 *
 * A file it cannot read (a name out of the pattern, no default export, an id other than the
 * file's) throws, so the tests, the CLI and the image's build fail rather than leave it out.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReleaseTask } from "./release-tasks";

/** `<order>-<id>.ts`: the order (four figures or more), then the task's id. */
export const TASK_FILE = /^(\d{4,})-([a-z0-9][a-z0-9-]*)\.ts$/;

/** The directory of the task files. */
export const TASK_DIRECTORY = fileURLToPath(new URL("./release-tasks/", import.meta.url));

/** A task file's name, order and id, as its name gives them. */
export type TaskFile = { name: string; order: number; id: string };

/** The task files, in order; throws on a file that is not one. */
export function taskFiles(directory: string = TASK_DIRECTORY): TaskFile[] {
	const files: TaskFile[] = [];
	for (const name of readdirSync(directory)) {
		// The rules, and the files an editor or the system leaves (.DS_Store).
		if (name === "README.md" || name.startsWith(".")) continue;
		const match = TASK_FILE.exec(name);
		if (!match?.[1] || !match[2]) {
			throw new Error(`release-tasks/${name} is not a release task file (<order>-<id>.ts)`);
		}
		files.push({ name, order: Number(match[1]), id: match[2] });
	}
	return files.sort(
		(a, b) => a.order - b.order || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
	);
}

/** Every release task, in order: each file's default export. */
export async function releaseTaskFiles(directory: string = TASK_DIRECTORY): Promise<ReleaseTask[]> {
	const tasks: ReleaseTask[] = [];
	for (const file of taskFiles(directory)) {
		const module = (await import(join(directory, file.name))) as { default?: ReleaseTask };
		if (module.default?.id !== file.id) {
			throw new Error(
				`release-tasks/${file.name} must default-export the release task whose id is ${file.id}`,
			);
		}
		tasks.push(module.default);
	}
	return tasks;
}
