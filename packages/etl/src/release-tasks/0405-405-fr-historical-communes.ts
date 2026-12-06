import type { ReleaseTask } from "../release-tasks";

// #405: nationwide, same real source files, restricted apercura_etl role, all eight
// configured professions. On 6 December 2026 the historical correspondence resolved
// 281 site codes, adding 216 indexable practitioner pages. 315 of 824,490 existing
// pages changed (0.038%); none unpublished. Both guards passed without an approval.
// Keep the full default profession scope: a physician-only import would unpublish others.
export default {
	id: "405-fr-historical-communes",
	command: "etl:fr",
	args: ["--force"],
	reason:
		"#405: unique corroborated INSEE historical commune successors; 216 additional indexable pages, 315 of 824,490 changed (0.038%), none unpublished",
	markets: ["FR"],
} satisfies ReleaseTask;
