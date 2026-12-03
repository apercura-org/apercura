import type { ReleaseTask } from "../release-tasks";

// #358: a UK site whose address names a village or town before its post town, in the same local
// authority and within 3 km of the postcode, is placed there, not in its post town ("3 High
// Street, Cuckfield, Haywards Heath": Cuckfield). Reproduced on 3 December 2026 against the live
// lists: imported with the code of main (e44fa939), then `etl:gb --force` with this fix as
// `apercura_etl`: 5,399 of 60,273 pages changed (8.96%; 5,153 sites placed anew, mostly care
// homes and practices in villages), none unpublished. That is just under the 10% breaker, and
// production runs on lists a few days newer: their churn can push the run over it, and a blocked
// change would then block every weekly UK import after it (as Spain's and Italy's stalled for a
// week, #343). The bound is about twice the measure; nothing may be unpublished beyond the
// breaker's own threshold. `--force` because unchanged lists would skip the run.
export default {
	id: "358-gb-reimport",
	command: "etl:gb",
	args: ["--force"],
	reason:
		"#358: UK sites placed in the village or town their address names before the post town: 5,399 of 60,273 pages changed (8.96%), none unpublished",
	markets: ["GB"],
	approve: { maxModified: 0.18 },
} satisfies ReleaseTask;
