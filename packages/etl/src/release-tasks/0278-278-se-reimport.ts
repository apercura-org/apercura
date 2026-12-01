import type { ReleaseTask } from "../release-tasks";

// See 0278-278-no-reimport.ts. Measured on the live files of 1 December 2026: 470 of 1,662
// Swedish pages (28.3%); the bound is about twice that. Läkemedelsverket's export differs at
// every download: the approval runs on the kept files. After #279's two runs.
export default {
	id: "278-se-reimport",
	command: "etl:se",
	args: ["--force"],
	reason:
		"#278: Swedish pages print the post town (621 45 Visby, 980 10 Vittangi, 837 31 Järpen): 470 of 1,662 pages change (28%)",
	markets: ["SE"],
	after: ["279-se-reimport-2"],
	approve: { maxModified: 0.57, sameFiles: true },
} satisfies ReleaseTask;
