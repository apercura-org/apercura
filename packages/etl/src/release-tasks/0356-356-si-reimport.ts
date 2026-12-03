import type { ReleaseTask } from "../release-tasks";

// #356: Slovenian providers' names with a person's name after a title capitalised (`Zdravstveni
// dom dr. Adolfa Drolca Maribor`), a public health centre's unit after a dash (`ZD Ljubljana -
// Bežigrad`) and the Hungarian or Italian half of a bilingual name as that language writes it
// (`Zdravstveni dom Lendava - Egészségház Lendva`, `Casa della sanità Capodistria`). Reproduced on
// 3 December 2026 against the live lists: imported with the code of main (e44fa939), then
// `etl:si --force` with this fix as `apercura_etl`: blocked at 401 of 2,885 pages changed
// (13.90%, the doctors' pages of 18 providers renamed), none unpublished, no slug changed. The
// bound is about twice the measure. `--force` because unchanged lists would skip the run.
export default {
	id: "356-si-reimport",
	command: "etl:si",
	args: ["--force"],
	reason:
		"#356: Slovenian providers' names (doctors' names after a title, bilingual halves): 401 of 2,885 pages changed (13.90%), none unpublished",
	markets: ["SI"],
	approve: { maxModified: 0.3 },
} satisfies ReleaseTask;
