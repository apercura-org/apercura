import type { ReleaseTask } from "../release-tasks";

// #291: the Madrid pharmacies REGCESS names by a number only are named after their address, and
// their slugs follow (the old URLs end with the same key and redirect).
export default {
	id: "291-es-reimport",
	command: "etl:es",
	args: ["--force"],
	reason:
		"#291: the Madrid pharmacies REGCESS names by a number only (1,782 of about 114,900 pages, ~1.6%) are named after their address; --force because unchanged extracts would skip the run",
	markets: ["ES"],
} satisfies ReleaseTask;
