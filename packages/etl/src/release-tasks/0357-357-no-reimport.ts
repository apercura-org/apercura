import type { ReleaseTask } from "../release-tasks";

// #357: Norwegian names without the company form inside them (`Volvat Medisinske Senter AS Storo`
// → `Volvat Medisinske Senter Storo`, `Oris Dental AS avd. 119 Hvaler` → `Oris Dental avd. 119
// Hvaler`), and the medical centres that registered the hospital code filed as specialist
// practices (Volvat's Storo, Majorstuen, Ulriksdal, Stokkan and Tromsø). Reproduced on 3 December
// 2026 against the live register: imported with the code of main (e44fa939), then `etl:no
// --force` with this fix as `apercura_etl`: 200 of 6,026 pages changed (3.32%), all renamed, 5 of
// them re-kinded too; none unpublished, no slug changed. Under the breakers (10% modified, 1%
// unpublished): no approval. `--force` because an unchanged register would skip the run.
export default {
	id: "357-no-reimport",
	command: "etl:no",
	args: ["--force"],
	reason:
		"#357: Norwegian names without inner company forms, Volvat's medical centres as specialist practices: 200 of 6,026 pages changed (3.32%: renamed, 5 re-kinded), none unpublished",
	markets: ["NO"],
} satisfies ReleaseTask;
