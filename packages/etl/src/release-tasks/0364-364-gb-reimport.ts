import type { ReleaseTask } from "../release-tasks";

// #364: `358-gb-reimport` was blocked in production. The CQC's file of 2 December 2026 writes its
// phones without the leading zero (`1244350500`), so the import read none and would have taken
// the phone off every CQC page and every NHS England dental page given a CQC phone (#325): 25,330
// of 60,273 pages changed (42.03%), over that task's 18% bound. Production's UK pages were rebuilt
// on 3 December 2026 by replaying its imports as `apercura_etl` (30 November, 286, 325, with a
// CQC file whose phones keep their zero, as the one of 25 November production read). Then
// `etl:gb --force` with this fix on the live lists: 5,399 of 60,273 pages changed (8.96%: #358's
// villages, Cuckfield and not Haywards Heath), none unpublished, every phone kept. The bound is
// about twice the measure. Nothing may be unpublished beyond the breaker's own threshold.
// `--force` because unchanged lists would skip the run.
export default {
	id: "364-gb-reimport",
	command: "etl:gb",
	args: ["--force"],
	reason:
		"#364: #358's villages, which 358-gb-reimport left blocked; CQC phones written without their leading zero read again: 5,399 of 60,273 pages changed (8.96%), none unpublished",
	markets: ["GB"],
	approve: { maxModified: 0.18 },
} satisfies ReleaseTask;
