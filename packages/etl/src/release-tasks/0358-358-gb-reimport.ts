import type { ReleaseTask } from "../release-tasks";

// #358: a UK site whose address names a village or town before its post town, in the same local
// authority and within 3 km of the postcode, is placed there, not in its post town ("3 High
// Street, Cuckfield, Haywards Heath": Cuckfield). Reproduced on 3 December 2026 against the live
// lists: imported with the code of main (e44fa939), then `etl:gb --force` with this fix as
// `apercura_etl`: 5,399 of 60,273 pages changed (8.96%; 5,153 sites placed anew, mostly care
// homes and practices in villages), none unpublished. Under the breakers (10% modified): no
// approval, though close to the threshold. `--force` because unchanged lists would skip the run.
export default {
	id: "358-gb-reimport",
	command: "etl:gb",
	args: ["--force"],
	reason:
		"#358: UK sites placed in the village or town their address names before the post town: 5,399 of 60,273 pages changed (8.96%), none unpublished",
	markets: ["GB"],
} satisfies ReleaseTask;
