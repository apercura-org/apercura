import type { ReleaseTask } from "../release-tasks";

// #386: `374-es-reimport` (#374, Catalonia's care homes and the Catalan lists' phones) was blocked
// in production, not given up: `/api/status/imports` (#385) records its attempt of 4 December 2026
// (03:08–03:14 UTC) `blocked` with class `no_approval_bound`, one failed guard,
// `breaker.modified 12.18%` (approvable), and the `es` import run `blocked` on `breaker.modified`
// with no list left out. The unpublished breaker passed: nothing is unpublished.
//
// #374 and #382 measured 0.07% because their reproduction imported its baseline fresh from that
// day's lists before measuring #374's change over it. Production's Spanish pages date from its
// import of 3 December, so its run also carries a day of REGCESS extract and regional points churn
// on top of #374's changes: 12.18% together, above the 10% breaker. `382-es-reimport` has no
// bound and will block the same way.
//
// The same command with a bound of about twice production's measure. It covers `breaker.modified`
// only: nothing is unpublished, so any unpublished block is still for a person. No `after`: an
// `after` on `382-es-reimport` would skip this task once that one is blocked, and the file's
// number already runs it after 382. `--force`: unchanged extracts would skip the run.
export default {
	id: "386-es-reimport",
	command: "etl:es",
	args: ["--force"],
	reason:
		"#386: 374-es-reimport blocked in production at breaker.modified 12.18% (a day of REGCESS and points churn since 3 December plus #374's changes), none unpublished: Catalonia's care homes and the Catalan lists' phones, approved up to 25% modified",
	markets: ["ES"],
	approve: { maxModified: 0.25 },
} satisfies ReleaseTask;
