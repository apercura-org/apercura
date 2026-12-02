import type { ReleaseTask } from "../release-tasks";

// Iceland (#294): a new market, so no `markets` condition (#273): on a database without
// Icelandic places the task must still run, or /is would never open. The places first:
// GeoNames' eight regions, 62 municipalities, localities and postcodes, which place the lists.
export default {
	id: "294-is-open-1",
	command: "etl:places",
	args: ["--country", "is"],
	reason: "#294: the Icelandic regions, municipalities, localities and postcodes (GeoNames)",
} satisfies ReleaseTask;
