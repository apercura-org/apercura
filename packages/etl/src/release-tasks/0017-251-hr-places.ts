import type { ReleaseTask } from "../release-tasks";

// Croatia (#250, #251): the places carry the settlements and postcodes that place the new
// lists, then the nine lists (ETL_HR_SOURCES' default since #251). Their `markets` condition
// was a mistake: wherever Croatia had no places yet (production), both are skipped for good.
// Kept, as the list is append-only; `273-hr-*` (0025, 0026) open Croatia.
export default {
	id: "251-hr-places",
	command: "etl:places",
	args: ["--country", "hr"],
	reason: "#250, #251: Croatian settlements and postcodes, which place the institutions",
	markets: ["HR"],
} satisfies ReleaseTask;
