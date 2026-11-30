import type { ReleaseTask } from "../release-tasks";

// #278: GeoNames' other names of the Norwegian places are new: the search finds a town that is
// no municipality by them (Jessheim → Ullensaker, Kirkenes → Sør-Varanger, Sandvika → Bærum).
export default {
	id: "278-no-place-names",
	command: "etl:place-names",
	args: ["--country", "no"],
	reason: "#278: GeoNames' other names of the Norwegian places (Jessheim, Kirkenes, Sandvika)",
	markets: ["NO"],
} satisfies ReleaseTask;
