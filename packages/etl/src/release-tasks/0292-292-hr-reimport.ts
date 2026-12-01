import type { ReleaseTask } from "../release-tasks";

// #292: Zagreb's pharmacies, hospitals and outpatient sites placed by street, or in the City of
// Zagreb as a whole, never in Gornji grad - Medveščak by default. Measured on HZZO's files of
// 1 December 2026: 334 of 6,595 pages change (5.06%, under the 10% breaker), none unpublished.
// The bound, about twice that, covers a new HZZO edition on top.
export default {
	id: "292-hr-reimport",
	command: "etl:hr",
	args: ["--force"],
	reason:
		"#292: place Zagreb's institutions by street (334 of 6,595 pages, 5.06%); --force because unchanged lists would skip the run",
	markets: ["HR"],
	after: ["292-hr-places"],
	approve: { maxModified: 0.11 },
} satisfies ReleaseTask;
