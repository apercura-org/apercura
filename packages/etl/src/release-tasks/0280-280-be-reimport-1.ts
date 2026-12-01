import type { ReleaseTask } from "../release-tasks";

// #280: Wallonia's care homes from the Public Service of Wallonia's own list (ODWB's copy, which
// production last read, stood still from October 2023 to November 2026), a home's site at the
// home's address merged into its page, which the merged page's URL then redirects to. Measured on
// the live list of 30 November 2026 against production's 1,741 pages (583 Walloon ones, from its
// sitemap): this run removes the 25 merged site pages at once (1.44% unpublished, over the 1%
// breaker), adds 12 homes and counts 24 missing. Should a scheduled run of the former code read
// ODWB's refreshed copy first, this run removes those 24 too: 49 of 1,753 (2.80%). The bound
// covers both; Flanders' OGC API answers differently on every download, so the approval reads
// the blocked run's own files.
export default {
	id: "280-be-reimport-1",
	command: "etl:be",
	args: ["--force"],
	reason:
		"#280: Wallonia's homes from the Public Service of Wallonia's list, first run (−25 merged site pages, +12 homes)",
	markets: ["BE"],
	approve: { maxUnpublished: 0.04, sameFiles: true },
} satisfies ReleaseTask;
