import type { ReleaseTask } from "../release-tasks";

// See 0025-273-hr-places.ts.
export default {
	id: "273-hr-import",
	command: "etl:hr",
	args: [],
	reason:
		"#273 (#250, #251): open /hr (HZZO's doctors and the nine lists); 251-hr-import was skipped where Croatia had no places",
	after: ["273-hr-places"],
} satisfies ReleaseTask;
