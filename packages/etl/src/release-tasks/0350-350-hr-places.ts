import type { ReleaseTask } from "../release-tasks";

// #350: each Croatian settlement's own post office, from the State Geodetic Administration's
// addresses, which the places import already reads for Zagreb's streets (#292). GeoNames' postal
// file gives a village the head office it reports to (Josipdol 47300, Ogulin's, for 47303).
// Measured on 3 December 2026 against the live archives: 6,749 of 12,406 settlements matched,
// 3,706 changed, 467 communes' postcodes updated; about 90 MB downloaded, 8 s, 0.83 GB peak RSS.
// `350-hr-reimport` then writes the post offices and names onto the pages.
export default {
	id: "350-hr-places",
	command: "etl:places",
	args: ["--country", "hr"],
	reason:
		"#350: each Croatian settlement's own post office from the DGU address register (3,706 of 12,406 settlements changed)",
	markets: ["HR"],
} satisfies ReleaseTask;
