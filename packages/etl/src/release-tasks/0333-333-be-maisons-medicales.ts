import type { ReleaseTask } from "../release-tasks";

// #333: Belgium lists the community health centres paid by the forfait (maisons médicales,
// wijkgezondheidscentra) from INAMI/RIZIV's list, a third list of `etl:be`. Dry run of 2 December
// 2026 on the three live lists (INAMI's workbook of 2 September 2026: 286 centres, 283 read, one
// nursing-only forfait and two names naming a doctor left out), over an import of the same
// Flemish and Walloon files (1,705 pages): +283 pages, all indexable, each placed in its
// municipality (275 by their postcode's only municipality, 8 by the town the list writes) at its
// centre, since the list gives no point; 0 matched to a regional list's place (one centre shares
// a care home's address under another name, and keeps its page), 0 ambiguous; 0 of 1,705 pages
// changed, 0 unpublished. No breaker trips: no approval. `--force`, as the earlier Belgian runs.
export default {
	id: "333-be-maisons-medicales",
	command: "etl:be",
	args: ["--force"],
	reason:
		"#333: INAMI's maisons médicales paid by the forfait (+283 pages, 0 of 1,705 changed, 0 unpublished)",
	markets: ["BE"],
} satisfies ReleaseTask;
