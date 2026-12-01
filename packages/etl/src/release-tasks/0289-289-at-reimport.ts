import type { ReleaseTask } from "../release-tasks";

// #289: the Salzburg dentists' names read surname first (330 of 345), "DDr." printed (264
// pages), each page shown at a practice of the specialty it is listed under (143), a Mittersill
// GP listed as a GP, and two practices placed by their postcode and point. The PR measured
// 1,363 of 10,385 pages changed (13.1%) on the lists of 1 December 2026, above the 10% breaker:
// the bound is about twice that. Vienna's WFS answers different bytes on every download, so the
// approval runs on the same files.
export default {
	id: "289-at-reimport",
	command: "etl:at",
	args: ["--force"],
	reason:
		"#289: Salzburg dentists' names and double doctorates, the practice of the listed specialty, placement by postcode and point (1,363 of 10,385 pages, 13.1%)",
	markets: ["AT"],
	after: ["289-at-places"],
	approve: { maxModified: 0.26, sameFiles: true },
} satisfies ReleaseTask;
