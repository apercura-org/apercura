# Release tasks

The one-off data operations a deploy needs, one file per task. `etl:release-tasks`
(`../release-runner.ts`), which the scheduler starts every 15 minutes, runs each
task once, in order. They replace the "operator steps" a PR used to leave for
someone with a shell on the server. How a run goes, approvals and the trigger:
[docs/data-import.md, "Release tasks"](../../../../docs/data-import.md#release-tasks).

## Adding a task

Add a file named `<issue>-<id>.ts`, where `<issue>` is the issue or PR number
the id starts with, on four figures (`0305-305-se-reimport.ts` for the id
`305-se-reimport`). It default-exports the task:

```ts
import type { ReleaseTask } from "../release-tasks";

export default {
	id: "305-se-reimport",
	command: "etl:se",
	args: ["--force"],
	reason: "#305: …",
	markets: ["SE"],
} satisfies ReleaseTask;
```

Nothing else to edit: the registry (`../release-tasks.ts`) gathers every file
of this directory when Bun transpiles it, the image's bundled CLI included, and
the tests fail on a file it cannot gather. Two PRs never share an issue number,
so they never add the same file or touch the same line.

## Order

Tasks run in the order of their file names' number, then of their names. The
first 37 files (`0001` to `0037`) are the tasks of the single list these files
replaced (#304), numbered by their place in it. Every later file is numbered by
its issue or PR, so a task runs after the tasks of earlier issues; the order
among unrelated tasks hardly matters. Several tasks of one issue run in the
order of their names: number them (`-1`, `-2`) when it matters. A real
dependency is written with `after`, which names tasks that come earlier.

## Rules

- **Append only.** A task's `id` is stable: it is what
  `directory.release_task_runs` remembers, so renaming one runs it again, and
  editing a task that already ran changes nothing. To run a task again (a new
  bound, a fixed import), add a new task with a new id. Never renumber or remove
  a file.
- **Safe wherever the image is deployed.** On a self-hosted or fixture database
  a task that re-imports a market names it in `markets`, and is skipped when
  that market has no places there.
- **`markets` is for re-imports only**, never for a market's first import. A
  skip is final: it is recorded `skipped` and never looked at again, even once
  the market has places. A market's opening tasks (its places, its import, its
  other names) therefore carry no `markets` condition: on a database without the
  market they would be skipped for good, and the market would never open (#273).
- **`approve` only for a block the PR measured and expected**, with the bound it
  measured: about twice the PR's measure.
