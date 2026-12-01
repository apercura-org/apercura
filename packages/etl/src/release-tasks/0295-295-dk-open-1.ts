import type { ReleaseTask } from "../release-tasks";

// Denmark (#295): a new market, so no `markets` condition (#273): on a database without Danish
// places the task must still run, or /dk would never open. The places first: GeoNames' regions
// (in their shape of 2027), 98 municipalities, localities and postcodes, which place the list.
export default {
	id: "295-dk-open-1",
	command: "etl:places",
	args: ["--country", "dk"],
	reason: "#295: the Danish regions, municipalities, localities and postcodes (GeoNames)",
} satisfies ReleaseTask;
