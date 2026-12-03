import type { ReleaseTask } from "../release-tasks";

// #358: the pages of the towns `358-ie-places` renamed in English, and the two councils' civic
// offices the HSE's health centres layer lists, removed by the override list (the layer is no
// longer served without a token, so the stored pages are corrected: `Tipperary Civic Offices /
// Nenagh Civic Offices`, `Civic Offices`, Duleek). Reproduced on 3 December 2026 against the live
// PSI and HIQA lists, the HSE layers left out as production leaves them: imported with the code
// of main (e44fa939), then `358-ie-places` and `etl:ie --force` with this fix as `apercura_etl`:
// 56 of 3,482 pages changed (1.61%), the 2 civic offices removed (0.06% unpublished). Under the
// breakers: no approval. `--force` because unchanged lists would skip the run.
export default {
	id: "358-ie-reimport",
	command: "etl:ie",
	args: ["--force"],
	reason:
		"#358: Irish towns in English and the councils' civic offices removed: 56 of 3,482 pages changed (1.61%), 2 unpublished",
	markets: ["IE"],
	after: ["358-ie-places"],
} satisfies ReleaseTask;
