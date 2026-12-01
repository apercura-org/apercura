import type { ReleaseTask } from "../release-tasks";

// Croatia, again (#273): a new market in production, so no `markets` condition, as the
// Netherlands and Belgium. Where `251-hr-*` ran, these run the same imports again: the places
// are upserted, and an unchanged HZZO page skips the import. No `etl:place-names`: GeoNames'
// other names have no rule for Croatia, whose places import writes the settlements' names.
export default {
	id: "273-hr-places",
	command: "etl:places",
	args: ["--country", "hr"],
	reason:
		"#273 (#250, #251): Croatian settlements and postcodes, which place the institutions; 251-hr-places was skipped where Croatia had no places",
} satisfies ReleaseTask;
