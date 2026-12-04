import type { ReleaseTask } from "../release-tasks";

// #382: `374-es-reimport` (#374, Catalonia's care homes and the Catalan lists' phones) did not
// take effect in production: on 4 December 2026 the Spanish pages still read "Última importación
// 3 de diciembre de 2026" and no Catalan care home was published, while the tasks after it ran.
// The runner therefore recorded it `blocked` or gave it up, and never retries either. Nobody can
// read production's database or logs, so the cause was found by elimination: a reproduction of
// 4 December as `apercura_etl` on that day's lists succeeds (exit code 0, 1,051 care homes added,
// 75 of 114,942 existing pages changed, 0.07%, none unpublished, both breakers far below their
// thresholds), so the night's cause was transient: a per-list guard on a REGCESS extract
// regenerated during the night (a block) or three failed downloads (given up). The same command
// again, with a new id. No approval bound: the measured change passes every breaker, and a block
// beyond that is for a person to read, now at `/api/status/imports`. `--force`: unchanged
// extracts would skip the run.
export default {
	id: "382-es-reimport",
	command: "etl:es",
	args: ["--force"],
	reason:
		"#382: 374-es-reimport again (blocked or given up at night, transient): Catalonia's care homes (1,051 pages) and the Catalan lists' phones, 75 of 114,942 pages changed (0.07%), none unpublished",
	markets: ["ES"],
} satisfies ReleaseTask;
