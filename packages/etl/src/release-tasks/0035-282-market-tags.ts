import type { ReleaseTask } from "../release-tasks";

// #282: the directory index's total now counts a practitioner once, not once per department
// of their places (Estonia: 1,986, not 2,370). Expire every market's cached index; where a
// market has no data, its tag expires nothing.
export default {
	id: "282-market-tags",
	command: "etl:outbox",
	args: ["--markets=fr,at,gb,cz,es,it,de,ch,ee,pl,no,ie,fi,lt,si,hr,cy,lv,se,mt,nl,be"],
	reason:
		"#282: expire every market's directory index, whose total counted multi-site practitioners several times",
} satisfies ReleaseTask;
