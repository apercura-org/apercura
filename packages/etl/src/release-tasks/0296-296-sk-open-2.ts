import type { ReleaseTask } from "../release-tasks";

// See 0296-296-sk-open-1.ts. The first import of the Banská Bystrica and Trnava regions' eVÚC
// layers: 5,252 facilities and pharmacies in the dry run of 1 December 2026 (2,881 + 271 of
// Banská Bystrica, 1,857 + 243 of Trnava), every one placed, no guard tripped (a first run has
// no previous run to compare with), so no `approve` bound.
export default {
	id: "296-sk-open-2",
	command: "etl:sk",
	args: [],
	reason:
		"#296: open /sk (the Banská Bystrica and Trnava regions' health facilities and pharmacies, eVÚC, CC BY)",
	after: ["296-sk-open-1"],
} satisfies ReleaseTask;
