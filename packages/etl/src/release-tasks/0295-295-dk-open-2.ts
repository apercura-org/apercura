import type { ReleaseTask } from "../release-tasks";

// See 0295-295-dk-open-1.ts. The first import of the Medicines Agency's list: 542 pharmacies and
// branches in the dry run of the list of 1 October 2026, no guard tripped (a first run has no
// previous run to compare with), so no `approve` bound.
export default {
	id: "295-dk-open-2",
	command: "etl:dk",
	args: [],
	reason: "#295: open /dk (the Danish Medicines Agency's pharmacies and their branches)",
	after: ["295-dk-open-1"],
} satisfies ReleaseTask;
