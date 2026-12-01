import type { ReleaseTask } from "../release-tasks";

// See 0004-231-no-reimport-1.ts.
export default {
	id: "231-no-reimport-2",
	command: "etl:no",
	args: ["--force"],
	reason: "#231: Norwegian kinds of care, second run (−119 units of about 6,000 pages, ~2%)",
	markets: ["NO"],
	after: ["231-no-reimport-1"],
	approve: { maxUnpublished: 0.04 },
} satisfies ReleaseTask;
