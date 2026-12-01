import type { ReleaseTask } from "../release-tasks";

// #278: the post town in Norway's, Sweden's and Finland's addresses. The pages carry it
// (`locality`, migration 0049) where it is not the municipality's name, once rebuilt: a forced
// re-import rewrites those pages (the stored data does not change, the payload does), which the
// 10% breaker blocks. Measured on the live files of 1 December 2026: 2,670 of 6,065 Norwegian
// pages (44.0%); the bound is about twice that. It approves on the files it was blocked on
// (`sameFiles`). After #281's two runs: when they ran before this migration, this run rewrites
// the pages; when they ran with it, it changes nothing.
export default {
	id: "278-no-reimport",
	command: "etl:no",
	args: ["--force"],
	reason:
		"#278: Norwegian pages print the post town (9901 Kirkenes, 2050 Jessheim): 2,670 of 6,065 pages change (44%)",
	markets: ["NO"],
	after: ["281-no-reimport-2"],
	approve: { maxModified: 0.88, sameFiles: true },
} satisfies ReleaseTask;
