import type { ReleaseTask } from "../release-tasks";

// #282: the main place of the 341 Estonian providers with several is now told from the
// register (legal address, then the town of the name, then licences), and marked on its
// activity. Measured on the live register of 30 November 2026: 345 of 1,986 pages change
// (17.4%: the 341 marked, and 5 names without their quotes, Põlva Haigla in both), which the
// 10% breaker blocks; nothing is unpublished. The register is rebuilt every night: the
// approval reads the files of the blocked run.
export default {
	id: "282-ee-reimport",
	command: "etl:ee",
	args: ["--force"],
	reason:
		"#282: Estonian providers' main place (161 of 341 multi-site providers change, 124 of them their town; 345 of 1,986 pages, 17.4%)",
	markets: ["EE"],
	approve: { maxModified: 0.35, sameFiles: true },
} satisfies ReleaseTask;
