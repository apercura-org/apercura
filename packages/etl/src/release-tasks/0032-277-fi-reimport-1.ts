import type { ReleaseTask } from "../release-tasks";

// #277: Finland's Central Finland wellbeing services county, which the catalogue types as an
// association, is kept by its business id (about +180 locations), and kinds are fixed. The
// first run adds and changes pages (3,287 to 3,484, under the 10% breaker); the second removes
// the pages no longer listed (children's homes, social offices, student health rooms, Sairaala
// Nova's units grouped under it: 73 of 3,484 indexable pages, 2.10%, on the catalogue of
// 1 December 2026), which the breaker blocks. Bounds about twice the measure; robust to a
// scheduled run doing the first one, as #231's.
export default {
	id: "277-fi-reimport-1",
	command: "etl:fi",
	args: ["--force"],
	reason: "#277: Central Finland kept by its business id, Finnish kinds fixed, first run",
	markets: ["FI"],
	approve: { maxUnpublished: 0.05, sameFiles: true },
} satisfies ReleaseTask;
