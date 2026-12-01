import type { ReleaseTask } from "../release-tasks";

// #286: the HSE's hospitals and health centres (March 2020 snapshot) corrected by the override
// list (`sources/ie/overrides.ts`): one duplicate page removed (Temple Street), five renamed, one
// moved and renamed (Barrington's Hospital -> Bon Secours Hospital Limerick). Measured on
// 1 December 2026: 1 of 3,481 indexable pages unpublished (0.03%), 7 changed. The HSE's layers
// answer "Token Required" since late 2026, so the run reads the PSI and HIQA only and the
// overrides correct the stored HSE pages. Bounds about twice the measure, with room for a week
// of the registers' own churn.
export default {
	id: "286-ie-reimport",
	command: "etl:ie",
	args: ["--force", "--sources", "psi,hiqa"],
	reason:
		"#286: the HSE 2020 snapshot's known duplicates, renamings and moves corrected (Temple Street, Barrington's -> Bon Secours Hospital Limerick)",
	markets: ["IE"],
	approve: { maxModified: 0.01, maxUnpublished: 0.002 },
} satisfies ReleaseTask;
