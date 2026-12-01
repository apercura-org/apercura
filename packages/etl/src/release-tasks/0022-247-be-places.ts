import type { ReleaseTask } from "../release-tasks";

// Belgium (#247): a new market, as the Netherlands.
export default {
	id: "247-be-places",
	command: "etl:places",
	args: ["--country", "be"],
	reason: "#247: the Belgian provinces, municipalities, localities and postcodes (GeoNames)",
} satisfies ReleaseTask;
