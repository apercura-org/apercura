import type { ReleaseTask } from "../release-tasks";

// #374: Catalonia's own lists. The care homes for older people of its register of social services
// (RESES: 974 assisted residences, 77 residential homes), which REGCESS does not hold, become
// Spanish pages (`residencias`), located by "Equipaments de Catalunya"; the Catalan lists give a
// phone to the centres they place whose register gives none. Dry run of 4 December 2026 as
// `apercura_etl` on the live lists (REGCESS's extracts, RESES of 3 December, the directory of
// 2 December), over an import of the same files by origin/main (bb714ad3), whose own dry run
// changed nothing: 1,051 care homes added (1,010 at the directory's point, 39 points set aside as
// far from their municipality), 75 of 114,942 existing pages changed (0.07%: a phone from
// Catalonia's pharmacies or dental clinics), none unpublished. Both breakers pass, so no approval.
// `--force`: unchanged extracts would skip the run.
export default {
	id: "374-es-reimport",
	command: "etl:es",
	args: ["--force"],
	reason:
		"#374: Catalonia's care homes (1,051 pages) and the Catalan lists' phones: 75 of 114,942 pages changed (0.07%), none unpublished",
	markets: ["ES"],
} satisfies ReleaseTask;
