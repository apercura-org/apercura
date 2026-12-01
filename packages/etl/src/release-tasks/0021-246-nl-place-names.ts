import type { ReleaseTask } from "../release-tasks";

// See 0019-246-nl-places.ts.
export default {
	id: "246-nl-place-names",
	command: "etl:place-names",
	args: ["--country", "nl"],
	reason: "#246: GeoNames' other names of the Dutch places (Scheveningen, Den Haag)",
	after: ["246-nl-import"],
} satisfies ReleaseTask;
