import type { ReleaseTask } from "../release-tasks";

// See 0004-231-no-reimport-1.ts.
export default {
	id: "231-lt-reimport-2",
	command: "etl:lt",
	args: ["--force"],
	reason: "#231: Lithuanian kinds of care, second run (−116 of about 6,200 pages, ~2%)",
	markets: ["LT"],
	after: ["231-lt-reimport-1"],
	approve: { maxUnpublished: 0.04 },
} satisfies ReleaseTask;
