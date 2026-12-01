import type { ReleaseTask } from "../release-tasks";

// The Netherlands (#246): a new market, so no `markets` condition; the scheduled import would
// open it on Sunday anyway.
export default {
	id: "246-nl-places",
	command: "etl:places",
	args: ["--country", "nl"],
	reason: "#246: the Dutch provinces and municipalities (CBS)",
} satisfies ReleaseTask;
