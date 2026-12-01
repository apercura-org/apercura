import type { ReleaseTask } from "../release-tasks";

// Slovakia (#296): a new market, so no `markets` condition (#273): on a database without Slovak
// places the task must still run, or /sk would never open. The places first: GeoNames' eight
// regions, 79 districts and 2,927 municipalities with their postcodes, which place the layers.
export default {
	id: "296-sk-open-1",
	command: "etl:places",
	args: ["--country", "sk"],
	reason: "#296: the Slovak regions, districts, municipalities and postcodes (GeoNames)",
} satisfies ReleaseTask;
