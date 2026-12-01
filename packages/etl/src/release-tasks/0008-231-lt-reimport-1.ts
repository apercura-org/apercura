import type { ReleaseTask } from "../release-tasks";

// See 0004-231-no-reimport-1.ts.
export default {
	id: "231-lt-reimport-1",
	command: "etl:lt",
	args: ["--force"],
	reason: "#231: Lithuanian kinds of care, first run (kinds change at once)",
	markets: ["LT"],
	approve: { maxUnpublished: 0.04 },
} satisfies ReleaseTask;
