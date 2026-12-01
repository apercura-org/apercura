import type { ReleaseTask } from "../release-tasks";

// #275: the first imports of the Netherlands, Belgium and Croatia never expired the views that
// sum up a market (home figures, directory index), which only a coarse tag reached. Imports
// now send `market:<cc>` and `hub:<place id>`; this sends the three markets' tags once. Listed
// after Croatia's opening import but not `after` it: a blocked Croatian import must not keep
// the Dutch and Belgian homes empty. No `markets` condition: where a market has no data, its
// tags expire nothing.
export default {
	id: "275-market-tags",
	command: "etl:outbox",
	args: ["--markets=nl,be,hr"],
	reason:
		"#275: expire the home figures and directory index of /nl, /be, /be-fr and /hr, cached empty before their first import",
} satisfies ReleaseTask;
