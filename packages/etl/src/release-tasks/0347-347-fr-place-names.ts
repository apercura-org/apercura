import type { ReleaseTask } from "../release-tasks";

// #347: the names of France's former communes (communes déléguées and associées, geo.api's list
// #261 places structures with), each on the commune that absorbed it, where "Où ?" finds it
// (Berneval-le-Grand in Petit-Caux). Run on 3 December 2026 against geo.api's live list, over its
// 34,969 communes: 2,576 former communes read, 2,498 names written (0 before; the 78 others
// are their commune's own name); 1 s, 0.11 GB peak RSS.
export default {
	id: "347-fr-place-names",
	command: "etl:place-names",
	args: ["--country", "fr"],
	reason:
		"#347: France's former communes' names on the communes that absorbed them (Berneval-le-Grand in Petit-Caux): 2,498 names",
	markets: ["FR"],
} satisfies ReleaseTask;
