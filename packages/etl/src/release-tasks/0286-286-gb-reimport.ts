import type { ReleaseTask } from "../release-tasks";

// #286: the UK's names and places. Dry run of 1 December 2026 on the live lists, from an import
// of the same lists: 2,447 of 31,221 pages change (7.8%, under the 10% breaker: Scottish
// pharmacies named by trading name and place, address-named practices given their kind,
// Northern Irish GP practices placed in their town, dispensing GP practices marked so), of
// which 2,207 are new names (the same lists read by main's parsers and this branch's); 79 of
// 31,200 indexable pages are unpublished (0.25%: the dispensing GP practices of the Scottish
// dispenser list, now shown once, as GP practices). The bounds are about twice that, should the
// lists have moved by deploy time. The dispenser list's pages leave for good at the second
// weekly run that misses them.
export default {
	id: "286-gb-reimport",
	command: "etl:gb",
	args: ["--force"],
	reason:
		"#286: Scottish pharmacies named by trading name and place, dispensing GP practices listed once, address-named practices given their kind, Northern Irish GP practices placed in their town",
	markets: ["GB"],
	approve: { maxModified: 0.16, maxUnpublished: 0.005 },
} satisfies ReleaseTask;
