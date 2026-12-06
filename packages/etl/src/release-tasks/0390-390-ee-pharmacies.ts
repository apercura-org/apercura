import type { ReleaseTask } from "../release-tasks";

// #390: the production run of 3 December left the pharmacy list out at fetch.
// A fresh whole-market baseline then a pharmacy-only dry run on the same
// real snapshot, both as apercura_etl, succeeded: 1,984 pages, zero changed,
// zero unpublished, no list left out. Re-attempt the public export; no bound.
export default {
	id: "390-ee-pharmacies",
	command: "etl:ee",
	args: ["--force", "--sources=apteegid"],
	reason: "#390: retry Ravimiamet's public pharmacy export without rewriting the MEDRE list",
	markets: ["EE"],
} satisfies ReleaseTask;
