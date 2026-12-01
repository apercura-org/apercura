import type { ReleaseTask } from "../release-tasks";

// See 0032-277-fi-reimport-1.ts.
export default {
	id: "277-fi-reimport-2",
	command: "etl:fi",
	args: ["--force"],
	reason: "#277: Finnish kinds fixed, second run (−73 units of about 3,480 indexable pages, ~2.1%)",
	markets: ["FI"],
	after: ["277-fi-reimport-1"],
	approve: { maxUnpublished: 0.05, sameFiles: true },
} satisfies ReleaseTask;
