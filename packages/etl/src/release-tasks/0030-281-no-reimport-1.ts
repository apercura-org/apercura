import type { ReleaseTask } from "../release-tasks";

// #281: Norway's legevakter and administrative units. The first run changes three kinds (3 of
// 6,065 pages) and counts 42 units missing once; the second removes them (42 of 6,065 indexable
// pages, 0.69%, under the 1% breaker on the files of 1 December 2026). The bound, about twice
// that, covers a week of the register's own churn on top. Robust to a scheduled run having done
// the first one already.
export default {
	id: "281-no-reimport-1",
	command: "etl:no",
	args: ["--force"],
	reason:
		"#281: legevakter run by a health trust, misspelt or named Akutten; auxiliary and administrative units, a legevakt car and a nursing-home on-call service left out, first run (3 kinds change)",
	markets: ["NO"],
	approve: { maxUnpublished: 0.015 },
} satisfies ReleaseTask;
