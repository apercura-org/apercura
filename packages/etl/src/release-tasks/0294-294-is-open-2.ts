import type { ReleaseTask } from "../release-tasks";

// See 0294-294-is-open-1.ts. The first import of the Medicines Agency's two lists: 79 pharmacies,
// 28 branches and 13 medical centres, all 120 placed and indexable, in the dry run of 2 December
// 2026; no guard tripped (a first run has no previous run to compare with), so no `approve` bound.
export default {
	id: "294-is-open-2",
	command: "etl:is",
	args: [],
	reason:
		"#294: open /is (the Icelandic Medicines Agency's pharmacies, branches and medical centres)",
	after: ["294-is-open-1"],
} satisfies ReleaseTask;
