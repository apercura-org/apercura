import type { ReleaseTask } from "../release-tasks";

// See 0004-231-no-reimport-1.ts.
export default {
	id: "231-fi-reimport-2",
	command: "etl:fi",
	args: ["--force"],
	reason:
		"#231: Finnish wards grouped under their hospital, second run (−474 units of 3,752 indexable pages, ~12.6%)",
	markets: ["FI"],
	after: ["231-fi-reimport-1"],
	approve: { maxUnpublished: 0.18, sameFiles: true },
} satisfies ReleaseTask;
