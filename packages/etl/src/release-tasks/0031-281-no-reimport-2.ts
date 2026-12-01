import type { ReleaseTask } from "../release-tasks";

// See 0030-281-no-reimport-1.ts.
export default {
	id: "281-no-reimport-2",
	command: "etl:no",
	args: ["--force"],
	reason: "#281: second run, removes the 42 units left out (42 of 6,065 indexable pages, 0.69%)",
	markets: ["NO"],
	after: ["281-no-reimport-1"],
	approve: { maxUnpublished: 0.015 },
} satisfies ReleaseTask;
