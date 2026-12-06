import type { ReleaseTask } from "../release-tasks";

// #389: the FOPH authorised the 2024 edition. On a production-like baseline of 1,246
// published Swiss pages, the real restricted-role dry run preserved 109 of 120 changed
// hospital keys, modified 297 pages (23.84%) and unpublished 10 (0.80%). Only the modified
// breaker blocked; its bound is approximately twice that measured. The unpublished guard
// stays at its usual threshold. Geneva's inaccessible lists remain excluded (#390).
export default {
	id: "389-ch-reimport",
	command: "etl:ch",
	args: ["--force", "--sources=-ge-hopitaux,-ge-ems,-ge-pharmacies"],
	reason:
		"#389: FOPH 2024 hospital edition with reconciled site identities; 23.84% modified in the real restricted-role dry run, approved up to 48%",
	markets: ["CH"],
	// Basel-Stadt serves differently ordered CSVs between downloads. Approve the exact
	// measured snapshot, not a second download.
	approve: { maxModified: 0.48, sameFiles: true },
} satisfies ReleaseTask;
