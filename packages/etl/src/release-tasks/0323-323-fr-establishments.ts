import type { ReleaseTask } from "../release-tasks";

// #323: France gives the FINESS+ establishments a patient visits or contacts (pharmacies, EHPAD,
// laboratories, health centres, hospitals…) pages of their own, listed by kind, and reads
// Ameli's list of health centres. MEASURE. `--force`: an unchanged extract would skip the run
// (the new Ameli file alone makes it differ, but the task must not depend on it).
export default {
	id: "323-fr-establishments",
	command: "etl:fr",
	args: ["--force"],
	reason: "#323: pages, listings and hubs for France's FINESS+ establishments",
	markets: ["FR"],
} satisfies ReleaseTask;
