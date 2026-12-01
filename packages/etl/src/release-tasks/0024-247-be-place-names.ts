import type { ReleaseTask } from "../release-tasks";

// See 0022-247-be-places.ts.
export default {
	id: "247-be-place-names",
	command: "etl:place-names",
	args: ["--country", "be"],
	reason: "#247: GeoNames' other names of the Belgian places (Anvers, Luik, Gand)",
	after: ["247-be-import"],
} satisfies ReleaseTask;
