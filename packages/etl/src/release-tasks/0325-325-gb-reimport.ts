import type { ReleaseTask } from "../release-tasks";

// #325: the UK's opticians, care homes, hospitals, hospices, urgent care centres, private dental
// practices and Northern Irish pharmacies, from eight more open lists. Dry run of 2 December 2026
// on the seventeen live lists, over an import of the nine lists of the same day by main's code:
// 29,090 new pages (the breaker does not count additions); 4,984 of 31,153 pages change (16.0%,
// over the 10% breaker: 4,958 NHS England dental practices take the phone of the one CQC dentist
// at their postcode, a few dental names that read as a person's no longer do, and Northern Irish
// GP practices placed in the town most of their postcode sector's sites are in); 0 of 31,140
// indexable pages are unpublished. The bound is about twice that, should the lists have moved by
// deploy time.
export default {
	id: "325-gb-reimport",
	command: "etl:gb",
	args: ["--force"],
	reason:
		"#325: opticians, care homes, hospitals, hospices and urgent care centres (CQC, Care Inspectorate, RQIA, ODS, PHS) and Northern Irish pharmacies; CQC phones on NHS dental pages",
	markets: ["GB"],
	approve: { maxModified: 0.32 },
} satisfies ReleaseTask;
