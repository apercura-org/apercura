import type { ReleaseTask } from "../release-tasks";

// See 0019-246-nl-places.ts.
export default {
	id: "246-nl-import",
	command: "etl:nl",
	args: [],
	reason: "#246: open /nl (IGJ's pharmacies, RIVM's hospital locations)",
	after: ["246-nl-places"],
} satisfies ReleaseTask;
