import type { ReleaseTask } from "../release-tasks";

export default {
	id: "210-outbox",
	command: "etl:outbox",
	args: [],
	reason:
		"#210: migration 0035 repaired the +330… phone numbers; send the pages' cache tags still queued",
} satisfies ReleaseTask;
