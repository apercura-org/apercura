import type { ReleaseTask } from "../release-tasks";

// #357: Swedish pharmacies' visiting addresses without the P.O. box Läkemedelsverket's list writes
// into some (`Follingbovägen 70 (Box 1193)` → `Follingbovägen 70`). Reproduced on 3 December 2026
// against the live lists: imported with the code of main (e44fa939), then `etl:se --force` with
// this fix as `apercura_etl`: 6 of 1,625 pages changed, none unpublished. Under the breakers: no
// approval. `--force` because unchanged lists would skip the run.
export default {
	id: "357-se-reimport",
	command: "etl:se",
	args: ["--force"],
	reason:
		"#357: Swedish pharmacies' addresses without P.O. boxes: 6 of 1,625 pages changed, none unpublished",
	markets: ["SE"],
} satisfies ReleaseTask;
