import type { ReleaseTask } from "../release-tasks";

// See 0013-239-fi-places.ts.
export default {
	id: "239-place-names",
	command: "etl:place-names",
	args: ["--country", "se,fi,ee,lv,lt,cy"],
	reason: "#239: GeoNames' other names of the places (Visby, Helsingfors, Нарва, Limassol)",
	markets: ["SE", "FI", "EE", "LV", "LT", "CY"],
	after: ["239-fi-places"],
} satisfies ReleaseTask;
