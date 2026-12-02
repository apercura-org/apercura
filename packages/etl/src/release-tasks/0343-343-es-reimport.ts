import type { ReleaseTask } from "../release-tasks";

// #343: Spain's import has failed in production since #291 (1 December 2026): its upsert wrote
// `practitioners.slug`, which the import's role may not write, so every run stopped at the merge
// with "permission denied for table practitioners". `291-es-reimport` was given up after three
// failures, and `329-es-points` fails the same way until this fix deploys (after some three hours
// of CartoCiudad lookups, which stay cached). The renames now go through
// `directory.follow_renamed_slugs` (migration 0053); this task does what both meant to.
//
// Reproduced on 2 December 2026 against the live extracts and regional lists: Spain imported with
// the code production ran on 26 November (34ca4287, 114,942 pages), then `etl:es --force
// --geocode-limit 0` with this fix as `apercura_etl`: blocked at 28,002 of 114,942 pages changed
// (24.36%: the 1,777 Madrid pharmacies of #291 and the regional lists' points of #329), none
// unpublished. CartoCiudad then moves the centres left at their municipality's point that have a
// numbered address: 78,018 more pages at most, so every change together is at most 106,019 pages
// (92.24%), about 95,700 (83%) at the 86.8% of addresses #329 found. The bound is that ceiling
// plus a monthly extract's churn, as `329-es-points` set it; twice the measure would exceed every
// page. The same files are approved (`sameFiles`): the first attempt's lookups take hours, and the
// approval reads the extracts and lists that attempt downloaded, its answers from the cache.
//
// No `after`: `329-es-points` may be given up, which would skip this task. If it succeeds after
// the fix instead, this one changes next to nothing.
export default {
	id: "343-es-reimport",
	command: "etl:es",
	args: ["--force"],
	reason:
		"#343: Spain's imports failed since #291 (the import's role may not write slugs); re-import with #291's Madrid pharmacy names and #329's points: 28,002 of 114,942 pages changed before CartoCiudad (24.36%), at most 106,019 with it (92.24%), none unpublished",
	markets: ["ES"],
	approve: { maxModified: 0.95, sameFiles: true },
} satisfies ReleaseTask;
