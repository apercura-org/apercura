import type { ReleaseTask } from "../release-tasks";

export default {
	id: "227-at-reimport",
	command: "etl:at",
	args: ["--force"],
	reason:
		"#227: Austrian GPs with another specialty listed as GPs (about 232 of 10,400 pages, under the 10% breaker); --force because unchanged files would skip the run",
	markets: ["AT"],
} satisfies ReleaseTask;
