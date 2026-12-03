import type { ReleaseTask } from "../release-tasks";

// #356: an Italian name or street the lists write with every word capitalised has its
// prepositions with an article and its conjunctions in lower case, as a name written in capitals
// already had (`Farmacia Delle Pelagie` → `Farmacia delle Pelagie`, `Via Del Mercato 4` → `Via del
// Mercato 4`); `Di`, `De`, `Da` and `Dal…` stay, as surnames begin with them. Reproduced on 3
// December 2026 against the live lists: imported with the code of main (e44fa939), then `etl:it
// --force` with this fix as `apercura_etl`: 745 of 31,185 pages changed (2.39%: 234 names, 545
// addresses), none unpublished, no slug changed (only letters' case). Under the breakers: no
// approval. `--force` because the ministry's unchanged lists would skip the run.
export default {
	id: "356-it-reimport",
	command: "etl:it",
	args: ["--force"],
	reason:
		"#356: Italian prepositions and conjunctions in lower case inside names and streets: 745 of 31,185 pages changed (2.39%), none unpublished",
	markets: ["IT"],
} satisfies ReleaseTask;
