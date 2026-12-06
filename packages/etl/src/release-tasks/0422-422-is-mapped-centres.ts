import type { ReleaseTask } from "../release-tasks";

// Restricted-role baseline: 120 indexable pages. Same-snapshot dry run:
// 134 indexable pages, 15 reviewed map objects, one duplicate official address.
// A subsequent ordinary import retained all 14 additional pages. No approval.
export default {
	id: "422-is-mapped-centres",
	command: "etl:is",
	args: ["--force", "--mapped-health-centres"],
	reason: "#422: import the independently reviewed Icelandic capital-region health centres",
	markets: ["IS"],
} satisfies ReleaseTask;
