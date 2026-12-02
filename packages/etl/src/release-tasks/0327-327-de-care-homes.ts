import type { ReleaseTask } from "../release-tasks";

// #327: Germany lists the care homes of North Rhine-Westphalia, Berlin, Brandenburg, Hamburg and
// Thuringia and the hospices of Berlin and Thuringia, from the Länder's open lists, and Berlin's
// pharmacies (the LAGeSo's list of 3 July 2024). Dry run of 2 December 2026 on the live lists,
// against an import of the same Destatis, Thuringian and Brandenburg files by main's code
// (4,778 pages): +4,056 pages (2,212 NRW homes, 262 Berlin homes, 21 Berlin hospices, 347
// Brandenburg homes, 131 Hamburg homes, 331 Thuringian homes, 50 Thuringian hospices, 702 Berlin
// pharmacies), 4,053 of them indexable (3 Brandenburg homes in districts no Gemeinde or other
// facility names stay unplaced), 0 of 4,778 pages changed, 0 unpublished, no orphan. No breaker
// trips on that measure. The bound, just above the breakers' limits (1% unpublished, 10%
// changed), covers what the lists already imported may change between the measure and the
// deploy (Thuringia's and Brandenburg's pharmacies, a scheduled run's closures) without leaving
// production to a person; it approves breakers only, never a source guard. `sameFiles`:
// Brandenburg's and NRW's endpoints differ at every download, so an approval runs on the kept
// files. `--force`: unchanged Destatis files must not skip the run.
export default {
	id: "327-de-care-homes",
	command: "etl:de",
	args: ["--force"],
	reason:
		"#327: care homes and hospices of five Länder and Berlin's pharmacies (+4,056 pages, 0 of 4,778 changed)",
	markets: ["DE"],
	approve: { maxUnpublished: 0.015, maxModified: 0.12, sameFiles: true },
} satisfies ReleaseTask;
