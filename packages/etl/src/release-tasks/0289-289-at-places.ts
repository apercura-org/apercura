import type { ReleaseTask } from "../release-tasks";

// #289: the Gemeinden's postcodes (Statistik Austria's Gemeindeliste), which tell a list's town
// name from a slip (a Radstadt dentist filed under Bischofshofen). `etl:at` reads the places only
// when the market has none, so they are refreshed first.
export default {
	id: "289-at-places",
	command: "etl:places",
	args: ["--country", "at"],
	reason: "#289: the postcodes of the Austrian Gemeinden (Statistik Austria's Gemeindeliste)",
	markets: ["AT"],
} satisfies ReleaseTask;
