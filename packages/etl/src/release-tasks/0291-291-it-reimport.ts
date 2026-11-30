import type { ReleaseTask } from "../release-tasks";

// #291: hospital names cut at 40 characters are completed and their abbreviations written out,
// and their slugs follow (the old URLs end with the same key and redirect).
export default {
	id: "291-it-reimport",
	command: "etl:it",
	args: ["--force"],
	reason:
		"#291: hospital names cut at 40 characters completed and abbreviations written out (about 230 of about 29,000 pages), initials and quoted names cased; --force because unchanged lists would skip the run",
	markets: ["IT"],
} satisfies ReleaseTask;
