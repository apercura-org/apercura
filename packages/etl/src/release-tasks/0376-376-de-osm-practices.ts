import type { ReleaseTask } from "../release-tasks";

// #376: Germany lists the doctors', dentists', psychotherapists' and physiotherapists' practices
// OpenStreetMap maps (ODbL), a new source (`osm`) of a market already open: a re-import of
// Germany, so it carries the `markets` condition (a database without German places skips it).
// Measured on 4 December 2026 as `apercura_etl`: Germany imported with main's code (bb714ad3) from
// the live lists (8,834 pages), then `etl:de --dry-run` with this change against the live
// Overpass API (run 5, 41 minutes, the server busy): 72,094 objects, 68,361 practices read, 24 the
// registers already list left out; +68,337 pages (68,334 indexable, 3 in no Gemeinde), 2 of 8,834
// changed (the lists' own changes), 0 unpublished, no orphan. No breaker trips: no approval.
// `--force`: the registers' unchanged files must not skip the run. A busy Overpass server leaves
// the source out (exit 3): the attempt fails and the runner tries again, up to its limit; the
// monthly run imports it in any case.
export default {
	id: "376-de-osm-practices",
	command: "etl:de",
	args: ["--force"],
	reason:
		"#376: Germany's doctors', dentists', psychotherapists' and physiotherapists' practices from OpenStreetMap (+68,337 pages, 2 of 8,834 changed, none unpublished)",
	markets: ["DE"],
} satisfies ReleaseTask;
