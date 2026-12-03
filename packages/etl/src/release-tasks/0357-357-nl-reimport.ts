import type { ReleaseTask } from "../release-tasks";

// #357: the Dutch pharmacies under their own names, without the company form the IGJ register
// writes (`Apotheek Vaals B.V.` → `Apotheek Vaals`), under the name they trade as (`h/o`,
// `h.o.d.n.`, `|`, `locatie Apotheek …`), and a hospital's pharmacy named after the hospital, not
// its foundation (`Stichting Ziekenhuis Gelderse Vallei` → `Apotheek Ziekenhuis Gelderse Vallei`).
// Reproduced on 3 December 2026 against the live register: imported with the code of main
// (e44fa939), then `etl:nl --force` with this fix as `apercura_etl`: blocked at 660 of 2,315 pages
// changed (28.51%, every one a pharmacy renamed), none unpublished, no slug changed. The bound is
// about twice the measure. `--force` because an unchanged register would skip the run.
export default {
	id: "357-nl-reimport",
	command: "etl:nl",
	args: ["--force"],
	reason:
		"#357: Dutch pharmacies without company forms, hospital pharmacies under their hospital: 660 of 2,315 pages renamed (28.51%), none unpublished",
	markets: ["NL"],
	approve: { maxModified: 0.6 },
} satisfies ReleaseTask;
