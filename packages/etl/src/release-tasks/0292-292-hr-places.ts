import type { ReleaseTask } from "../release-tasks";

// #292: Zagreb's institutions in the district of their street. The places import reads the State
// Geodetic Administration's addresses and the City of Zagreb's districts into the locator (about
// 90 MB downloaded, 8 s, 700 MB); `292-hr-reimport` then places the institutions with them.
export default {
	id: "292-hr-places",
	command: "etl:places",
	args: ["--country", "hr"],
	reason: "#292: Zagreb's streets and city districts (DGU addresses, City of Zagreb districts)",
	markets: ["HR"],
} satisfies ReleaseTask;
