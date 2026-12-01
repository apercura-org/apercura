import type { ReleaseTask } from "../release-tasks";

// #239: the places' other names. A market's places come before its other names (the GeoNames
// localities are matched to the places), so the two places imports run first.
export default {
	id: "239-fi-places",
	command: "etl:places",
	args: ["--country", "fi"],
	reason: "#239: Statistics Finland's Swedish names of the municipalities (Mariehamn)",
	markets: ["FI"],
} satisfies ReleaseTask;
