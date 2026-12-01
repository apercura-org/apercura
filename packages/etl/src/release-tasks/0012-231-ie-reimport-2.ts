import type { ReleaseTask } from "../release-tasks";

// See 0004-231-no-reimport-1.ts.
export default {
	id: "231-ie-reimport-2",
	command: "etl:ie",
	args: ["--force", "--sources", "psi"],
	reason: "#231: Irish pharmacies (PSI), second run (−75 hospital and concourse pharmacies, ~3%)",
	markets: ["IE"],
	after: ["231-ie-reimport-1"],
	approve: { maxUnpublished: 0.06 },
} satisfies ReleaseTask;
