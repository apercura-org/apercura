import type { ReleaseTask } from "../release-tasks";

// #231: the kinds of care of NO, FI, LT, EE and IE. Kinds change on the first run; the pages no
// longer listed are removed by the second run that misses them, which unpublishes more than 1%
// of the market's indexable pages: the breaker blocks it and the PR approves it. The bounds are
// about twice the PR's measures. Each pair is robust to a scheduled run having done the first
// one already: the first task is then the one that blocks and is approved, the second changes
// nothing.
export default {
	id: "231-no-reimport-1",
	command: "etl:no",
	args: ["--force"],
	reason: "#231: Norwegian kinds of care, first run (+364 dental clinics)",
	markets: ["NO"],
	approve: { maxUnpublished: 0.04 },
} satisfies ReleaseTask;
