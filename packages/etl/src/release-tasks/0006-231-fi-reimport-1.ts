import type { ReleaseTask } from "../release-tasks";

// See 0004-231-no-reimport-1.ts.
export default {
	id: "231-fi-reimport-1",
	command: "etl:fi",
	args: ["--force"],
	reason: "#231: Finnish wards grouped under their hospital, first run",
	markets: ["FI"],
	approve: { maxUnpublished: 0.18, sameFiles: true },
} satisfies ReleaseTask;
