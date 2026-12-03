import type { ReleaseTask } from "../release-tasks";

// #370: France publishes the practitioners the registry places nowhere at the practice address
// Ameli gives them, when the match leaves no doubt (Dr Yann Prigent, Le Faouët). Dry run of
// 3 December 2026 as `apercura_etl` on the live files, over an import of the same files by
// origin/main: 4,152 practitioners published at 3,729 addresses, 4,153 of 824,496 existing pages
// changed (0.50%: those pages, which become indexable, and the practitioner the namesake rule
// moved), none unpublished, no orphan. Both breakers pass, so no approval. `--force`: an
// unchanged extract would skip the run.
export default {
	id: "370-fr-reimport",
	command: "etl:fr",
	args: ["--force"],
	reason:
		"#370: practitioners the registry places nowhere, published at their Ameli practice address (about 4,150 pages, 0.50% of pages changed, none unpublished)",
	markets: ["FR"],
} satisfies ReleaseTask;
