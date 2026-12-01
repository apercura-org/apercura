import type { ReleaseTask } from "../release-tasks";

// See 0036-287-de-reimport.ts.
export default {
	id: "287-ch-reimport",
	command: "etl:ch",
	args: ["--force"],
	reason:
		"#287: 4 closed clinics removed, Zürich city's 37 homes in place of the canton's single entry, border homes placed in their list's canton (186 of 1,214 pages modified, 15.3%, mostly the December postcode directory)",
	markets: ["CH"],
	approve: { maxModified: 0.31, sameFiles: true },
} satisfies ReleaseTask;
