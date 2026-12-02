import type { ReleaseTask } from "../release-tasks";

// #323: France gives the FINESS+ establishments a patient visits or contacts (pharmacies, EHPAD,
// laboratories, health centres, hospitals…) pages of their own, listed by kind, and reads Ameli's
// list of health centres. 50,921 open establishments of the kinds kept in the daily file of
// 2 December 2026, all placed; 7,788 of them had a page already (they keep their URLs), so about
// 43,100 URLs are new. Dry run of 2 December 2026 on the live files (`--department 75`, against an
// import of the same files by main's code): +1,758 pages, 0 unpublished, 0 of 42,280 existing
// pages changed, no orphan. The breakers count changed and unpublished pages, never new ones: none
// trips, so no `approve` bound. `--force`: an unchanged extract would skip the run (the new Ameli
// file alone makes it differ, but the task must not depend on it).
export default {
	id: "323-fr-establishments",
	command: "etl:fr",
	args: ["--force"],
	reason: "#323: pages, listings and hubs for France's FINESS+ establishments (about 43,100 new)",
	markets: ["FR"],
} satisfies ReleaseTask;
