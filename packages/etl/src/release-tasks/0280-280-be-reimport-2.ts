import type { ReleaseTask } from "../release-tasks";

// #280: the second run removes the 24 homes the Public Service of Wallonia's list no longer has,
// two runs after they went missing (`BE_MISSING_RUNS`): 24 of 1,728 pages (1.39%), over the 1%
// breaker. Measured as for `280-be-reimport-1`; the bound is about twice that.
export default {
	id: "280-be-reimport-2",
	command: "etl:be",
	args: ["--force"],
	reason:
		"#280: Wallonia's homes from the Public Service of Wallonia's list, second run (−24 homes the list no longer has)",
	markets: ["BE"],
	after: ["280-be-reimport-1"],
	approve: { maxUnpublished: 0.03, sameFiles: true },
} satisfies ReleaseTask;
