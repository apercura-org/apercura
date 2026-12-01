import type { ReleaseTask } from "../release-tasks";

// See 0004-231-no-reimport-1.ts.
export default {
	id: "231-ee-reimport",
	command: "etl:ee",
	args: ["--force"],
	reason: "#231: Estonian kinds of care (27 kind changes, nothing removed: one run)",
	markets: ["EE"],
} satisfies ReleaseTask;
