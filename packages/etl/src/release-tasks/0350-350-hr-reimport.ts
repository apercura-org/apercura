import type { ReleaseTask } from "../release-tasks";

// #350: Croatia's pharmacies under their brand and street, its hospitals in sentence case, its
// doctors' practices under readable names, and the settlements' own post offices of
// `350-hr-places`. Reproduced on 3 December 2026 against the live lists and places: imported with
// the code of main (e35969e0), then `350-hr-places` and `etl:hr --force` with this fix as
// `apercura_etl`: blocked at 5,786 of 6,595 pages changed (87.73%: 1,140 pharmacies and 31
// hospitals renamed, 4,578 practices' names, 776 postcodes, 12 pharmacies placed anew), none
// unpublished, no slug changed. Twice the measure would exceed every page: the bound is the
// measure plus a new HZZO edition's churn, as `343-es-reimport` set it. `--force` because
// unchanged lists would skip the run.
export default {
	id: "350-hr-reimport",
	command: "etl:hr",
	args: ["--force"],
	reason:
		"#350: Croatian pharmacy, hospital and practice names, and settlements' own post offices: 5,786 of 6,595 pages changed (87.73%), none unpublished",
	markets: ["HR"],
	after: ["350-hr-places"],
	approve: { maxModified: 0.95 },
} satisfies ReleaseTask;
