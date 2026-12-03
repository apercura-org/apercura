import type { ReleaseTask } from "../release-tasks";

// #347: Malta's localities' other names (their Maltese names and the parts and English names of
// `MT_LOCALITIES`: Marsalforn, St Julian's, Buġibba) placed the pharmacies only; the places
// import now writes them to `directory.place_names` too (source `mt-places`), where "Où ?" finds
// them. Run on 3 December 2026 against the Planning Authority's live boundaries: 100 names on 68
// localities (0 before); the places and their lookup rows are written only where the boundaries
// changed; 2 s, 0.12 GB peak RSS.
export default {
	id: "347-mt-places",
	command: "etl:places",
	args: ["--country", "mt"],
	reason:
		"#347: Malta's localities' other names (Marsalforn, St Julian's) in place_names, where the search finds them: 100 names on 68 localities",
	markets: ["MT"],
} satisfies ReleaseTask;
