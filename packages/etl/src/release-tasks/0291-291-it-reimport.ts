import type { ReleaseTask } from "../release-tasks";

// #291: hospital names cut at 40 characters are completed and their abbreviations written out,
// and their slugs follow (the old URLs end with the same key and redirect). Measured on the live
// lists of 1 December 2026: 285 renamed pages of about 29,000 (1.0%: 227 hospitals, 39 pharmacies
// and 19 parapharmacies whose initials or quoted names are cased), none unpublished, far under the
// breakers (10% modified, 1% unpublished). No approval: a bound under a breaker's own threshold
// could never apply.
export default {
	id: "291-it-reimport",
	command: "etl:it",
	args: ["--force"],
	reason:
		"#291: hospital names cut at 40 characters completed and abbreviations written out (285 of about 29,000 pages, 1.0%, none unpublished), initials and quoted names cased; --force because unchanged lists would skip the run",
	markets: ["IT"],
} satisfies ReleaseTask;
