import type { ReleaseTask } from "../release-tasks";

// #283: Poland's places listed by their own cells, ambulance bases and the like left out, a
// laboratory network filed as a laboratory, people's names taken out of more establishment names.
// Measured with a dry run on the register of 30 November 2026 over an import of the same file by
// the previous code: 2,428 of 34,114 pages change (7.1%, under the 10% breaker), 425 of them change
// kind, 15 establishments whose only cells are emergency or transport teams are counted missing
// (0.04%; the scheduled runs remove them), 3,186 listing pages appear and 1,192 go. The bound,
// about twice the measure, lets the task through should a day of the register's own churn on top
// trip the breaker. Migration 0047 adds the per-place listings and counts this run fills.
export default {
	id: "283-pl-reimport",
	command: "etl:pl",
	args: ["--force"],
	reason:
		"#283: each place listed by its own cells (a laboratory network's collection points among the laboratories, an ambulance base nowhere), and fewer people's names in establishment names (2,428 of 34,114 pages, 7.1%)",
	markets: ["PL"],
	approve: { maxModified: 0.15, maxUnpublished: 0.005 },
} satisfies ReleaseTask;
