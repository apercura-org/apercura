import type { ReleaseTask } from "../release-tasks";

export default {
	id: "229-pl-reimport",
	command: "etl:pl",
	args: ["--force"],
	reason:
		"#229: hospices filed by their main activity (about 200 pages change listing, under the 10% breaker); --force because an unchanged export would skip the run",
	markets: ["PL"],
} satisfies ReleaseTask;
