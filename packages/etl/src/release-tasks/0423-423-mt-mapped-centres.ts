import type { ReleaseTask } from "../release-tasks";

// Same real files and restricted-role baseline: 241 active/indexable pages;
// dry run 245, four reviewed centres placed, default breakers passed.
// A subsequent ordinary import kept all 245 pages.
export default {
	id: "423-mt-mapped-centres",
	command: "etl:mt",
	args: ["--force", "--mapped-health-centres"],
	reason: "#423: add the independently reviewed Maltese public primary-care centres",
	markets: ["MT"],
} satisfies ReleaseTask;
