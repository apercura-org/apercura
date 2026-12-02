import type { ReleaseTask } from "../release-tasks";

// #343: Italy's import has failed in production since #291 (1 December 2026): its upsert wrote
// `practitioners.slug`, which the import's role may not write, so every run stopped at the merge
// with "permission denied for table practitioners". `291-it-reimport` was given up after three
// failures, and `331-it-reimport` fails the same way until this fix deploys. The renames now go
// through `directory.follow_renamed_slugs` (migration 0053); this task does what both meant to.
//
// Reproduced on 2 December 2026 against the live lists: the ministry's three imported with the
// code production ran on 30 November (4acec777), then `etl:it --force` with this fix as
// `apercura_etl`: 2,199 new pages (the regional lists of #331; the breaker does not count
// additions), 1,370 of 28,986 pages changed (4.73%: the 285 renames of #291, 198 of them to a new
// slug, and the phones and points of #331), none unpublished; 38 s, 0.43 GB peak RSS. Under the
// breakers (10% modified, 1% unpublished): no approval, as a bound under a breaker's own
// threshold could never apply. No `after`: `331-it-reimport` may be given up, which would skip
// this task. If it succeeds after the fix instead, this one changes next to nothing.
export default {
	id: "343-it-reimport",
	command: "etl:it",
	args: ["--force"],
	reason:
		"#343: Italy's imports failed since #291 (the import's role may not write slugs); re-import with #291's completed hospital names and #331's regional lists: 2,199 new pages, 1,370 of 28,986 changed (4.73%), none unpublished",
	markets: ["IT"],
} satisfies ReleaseTask;
