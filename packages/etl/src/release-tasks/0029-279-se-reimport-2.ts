import type { ReleaseTask } from "../release-tasks";

// See 0028-279-se-reimport-1.ts.
export default {
	id: "279-se-reimport-2",
	command: "etl:se",
	args: ["--force"],
	reason: "#279: the same pharmacies removed, second run",
	markets: ["SE"],
	after: ["279-se-reimport-1"],
	approve: { maxUnpublished: 0.05, sameFiles: true },
} satisfies ReleaseTask;
