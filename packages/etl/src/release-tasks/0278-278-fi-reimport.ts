import type { ReleaseTask } from "../release-tasks";

// See 0278-278-no-reimport.ts. Measured with a dry run on the live catalogue of 1 December 2026:
// 459 of 3,411 Finnish pages (13.5%, over the 10% breaker) carry their post office (Tammisaari in
// Raasepori, Nummela in Vihti, Ivalo in Inari); the bound is about twice that. The catalogue
// differs at every download: the approval runs on the kept files. After #277's two runs.
export default {
	id: "278-fi-reimport",
	command: "etl:fi",
	args: ["--force"],
	reason:
		"#278: Finnish pages print the post office (99800 Ivalo, 10600 Tammisaari): 459 of 3,411 pages change (13.5%)",
	markets: ["FI"],
	after: ["277-fi-reimport-2"],
	approve: { maxModified: 0.27, sameFiles: true },
} satisfies ReleaseTask;
