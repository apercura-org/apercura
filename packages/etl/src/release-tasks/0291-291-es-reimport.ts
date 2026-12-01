import type { ReleaseTask } from "../release-tasks";

// #291: the Madrid pharmacies REGCESS names by a number only are named after their address, and
// their slugs follow (the old URLs end with the same key and redirect). Measured on the live
// extract of 1 December 2026: 1,777 renamed pages of about 114,900 (1.5%), none unpublished, far
// under the breakers (10% modified, 1% unpublished). No approval: a bound under a breaker's own
// threshold could never apply.
export default {
	id: "291-es-reimport",
	command: "etl:es",
	args: ["--force"],
	reason:
		"#291: the Madrid pharmacies REGCESS names by a number only (1,777 of about 114,900 pages, 1.5%, none unpublished) are named after their address; --force because unchanged extracts would skip the run",
	markets: ["ES"],
} satisfies ReleaseTask;
