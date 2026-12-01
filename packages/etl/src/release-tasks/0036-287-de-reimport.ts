import type { ReleaseTask } from "../release-tasks";

// #287: hospitals and clinics known closed leave Germany's and Switzerland's directories in one
// run (`sources/de/closures.ts`, `sources/ch/closures.ts`), a facility is placed only in its own
// list's Land or canton, and Zürich city's homes get pages of their own. Measured on 1 December
// 2026 against production's state, with the live sources. Germany: 34 sites removed (0.71% of
// 4,812 indexable pages, under the 1% breaker but close to it) and 1 pharmacy moved back to
// Brandenburg. Switzerland (Geneva's lists off, as on the server): 5 pages removed (0.41%), 37
// homes added, and 186 of 1,214 pages modified (15.3%), 179 of them because swisstopo's
// postcode directory of December moves postcode centres by about a metre, which a scheduled
// run meets as well. Bounds about twice the measures; Basel's and Brandenburg's lists differ at
// every download, so an approval runs on the kept files.
export default {
	id: "287-de-reimport",
	command: "etl:de",
	args: ["--force"],
	reason:
		"#287: 34 hospitals and clinics closed since the directory's 31 December 2024 removed (0.71% of 4,812 pages), a Brandenburg pharmacy placed back in Brandenburg",
	markets: ["DE"],
	approve: { maxUnpublished: 0.015, sameFiles: true },
} satisfies ReleaseTask;
