import type { ReleaseTask } from "../release-tasks";

// #290: France imports physiotherapists, chiropodists, speech therapists and orthoptists, and
// shows Ameli's phone where the register has none; the same run places the structures filed
// under a merged commune's code (#265). Dry run of 1 December 2026 on the live files, from an
// import of 30 November: +142,277 pages (+131,664 indexable, 393,979 → 525,643), 0
// unpublished, 108,609 of 631,257 existing pages changed (17.2%, mostly the 90,429 that gain an
// Ameli phone): above the 10% breaker, so approved up to about twice that. New pages never
// count. `--force`: an unchanged extract would skip the run. The approval downloads the files
// again minutes later, the same night's extract; not `sameFiles`, which France cannot use (its
// `--work-dir` downloads are not laid out as `--source-dir` reads them). Should the extract
// change in between, the approval fails and the next attempt measures again.
export default {
	id: "290-fr-reimport",
	command: "etl:fr",
	args: ["--force"],
	reason:
		"#290 (#265): physiotherapists, chiropodists, speech therapists and orthoptists, Ameli phones, merged communes (108,609 of 631,257 pages changed, 17.2%)",
	markets: ["FR"],
	approve: { maxModified: 0.35 },
} satisfies ReleaseTask;
