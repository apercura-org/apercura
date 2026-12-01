import type { ReleaseTask } from "../release-tasks";

// See 0004-231-no-reimport-1.ts.
export default {
	// The PR approved with `etl:ie --approve=<id>` alone, which reads every list and so never
	// sees the blocked run's files: the approval reruns with the task's own `--sources psi`.
	id: "231-ie-reimport-1",
	command: "etl:ie",
	args: ["--force", "--sources", "psi"],
	reason: "#231: Irish pharmacies (PSI), first run",
	markets: ["IE"],
	approve: { maxUnpublished: 0.06 },
} satisfies ReleaseTask;
