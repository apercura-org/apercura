import type { ReleaseTask } from "../release-tasks";

// #279: Sweden lists only the pharmacies a patient walks into. The first run unpublishes the
// 37 others (2.23% of 1,662 indexable pages, measured on 1 December 2026: above the 1% breaker),
// the second removes them (nothing unpublished). Every download of the register differs, so an
// approval runs on the kept files.
export default {
	id: "279-se-reimport-1",
	command: "etl:se",
	args: ["--force"],
	reason:
		"#279: online, dose-dispensing, veterinary and hospital pharmacies left out, first run (−37 of 1,662 indexable pages, 2.2%)",
	markets: ["SE"],
	approve: { maxUnpublished: 0.05, sameFiles: true },
} satisfies ReleaseTask;
