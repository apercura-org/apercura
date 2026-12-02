import type { ReleaseTask } from "../release-tasks";

// #335: the Netherlands' GP out-of-hours posts (huisartsenposten), from RIVM's map on VZinfo.nl
// ("Locaties huisartsenspoedposten 2025", peildatum december 2025), read as a third Dutch list.
// Dry run of 2 December 2026 on the three live lists, over an import of the IGJ register and
// RIVM's hospital locations of the same day (2,212 pages): 103 posts read, none quarantined;
// +103 pages, all indexable; 103 of 103 placed in their municipality by the BAG address nearest
// their point (100%), all at RIVM's point; 0 matched to a pharmacy or hospital, 0 ambiguous; 0 of
// 2,212 pages change, none unpublished; listing pages 560 → 667 (264 → 278 indexable). Under every
// breaker: no approval. --force because the two other lists may be unchanged since the last run.
export default {
	id: "335-nl-huisartsenposten",
	command: "etl:nl",
	args: ["--force"],
	reason:
		"#335: the Netherlands' GP out-of-hours posts from RIVM's map: +103 pages, 103 of 103 placed, 0 of 2,212 pages changed, none unpublished",
	markets: ["NL"],
} satisfies ReleaseTask;
