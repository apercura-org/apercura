import type { ReleaseTask } from "../release-tasks";

// See 0022-247-be-places.ts.
export default {
	id: "247-be-import",
	command: "etl:be",
	args: [],
	reason: "#247: open /be and /be-fr (Flanders' care facilities, Wallonia's care homes)",
	after: ["247-be-places"],
} satisfies ReleaseTask;
