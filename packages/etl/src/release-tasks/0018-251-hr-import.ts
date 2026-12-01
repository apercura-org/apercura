import type { ReleaseTask } from "../release-tasks";

// See 0017-251-hr-places.ts.
export default {
	id: "251-hr-import",
	command: "etl:hr",
	args: [],
	reason:
		"#250, #251: HZZO's outpatient specialists, home nursing, labs, pharmacies and hospitals next to the doctors (nine lists)",
	markets: ["HR"],
	after: ["251-hr-places"],
} satisfies ReleaseTask;
