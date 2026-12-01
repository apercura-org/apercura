import type { ReleaseTask } from "../release-tasks";

// See 0013-239-fi-places.ts.
export default {
	id: "239-ie-places",
	command: "etl:places",
	args: ["--country", "ie"],
	reason: "#239: Kilkenny's Newpark alias",
	markets: ["IE"],
} satisfies ReleaseTask;
