import type { ReleaseTask } from "../release-tasks";

// See 0296-296-sk-open-1.ts. GeoNames' other names of the Slovak places: the parts of the
// municipalities and the Hungarian names of the south's towns (Dunaszerdahely, Losonc), which the
// search finds them by.
export default {
	id: "296-sk-open-3",
	command: "etl:place-names",
	args: ["--country", "sk"],
	reason: "#296: GeoNames' other names of the Slovak places (Dunaszerdahely, Losonc)",
	after: ["296-sk-open-2"],
} satisfies ReleaseTask;
