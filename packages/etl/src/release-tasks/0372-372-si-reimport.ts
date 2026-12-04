import type { ReleaseTask } from "../release-tasks";

// #372: Slovenian doctors at the locations ZZZS's workbook of the personal doctors' locations
// gives (a health station rather than the health centre's seat), each practice with the
// location's phone. Reproduced on 4 December 2026 against the live lists and workbook: imported
// with the code of main (73419294), then `etl:si --force --dry-run` with this change as
// `apercura_etl`: blocked at 1,981 of 2,885 pages changed (68.67%: 650 pages at another address,
// 387 of them in another municipality, 60 at a second location, 1,330 with a phone only), none
// unpublished, no slug changed; 793 practices became 1,008, 807 of them with a phone. Twice the
// measure would exceed every page: the bound is the measure plus a daily edition's churn, as
// `350-hr-reimport` set it. `--force` because unchanged lists would skip the run.
export default {
	id: "372-si-reimport",
	command: "etl:si",
	args: ["--force"],
	reason:
		"#372: Slovenian doctors at their practice locations with the locations' phones (ZZZS's workbook of locations): 1,981 of 2,885 pages changed (68.67%), none unpublished",
	markets: ["SI"],
	approve: { maxModified: 0.9 },
} satisfies ReleaseTask;
