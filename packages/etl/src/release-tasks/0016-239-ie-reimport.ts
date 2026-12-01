import type { ReleaseTask } from "../release-tasks";

// See 0013-239-fi-places.ts.
export default {
	id: "239-ie-reimport",
	command: "etl:ie",
	args: ["--force"],
	reason:
		"#239: re-place the nursing homes (Ballyragget, Newpark); --force because unchanged lists would skip the run",
	markets: ["IE"],
	after: ["239-ie-places"],
} satisfies ReleaseTask;
