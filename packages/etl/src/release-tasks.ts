/**
 * Release tasks: the one-off data operations a deploy needs, run once, in this order, by
 * `etl:release-tasks` (`./release-runner.ts`), which the scheduler starts every 15 minutes. They
 * replace the "operator steps" a PR used to leave for someone with a shell on the server.
 *
 * Rules (docs/data-import.md, "Release tasks"):
 * - Append only. A task's `id` is stable: it is what `directory.release_task_runs` remembers, so
 *   renaming one runs it again, and editing a task that already ran changes nothing. To run a
 *   task again (a new bound, a fixed import), add a new task with a new id.
 * - Every task must be safe wherever the image is deployed: on a self-hosted or fixture database
 *   a task that re-imports a market names it in `markets`, and is skipped when that market has no
 *   places there.
 * - `markets` is for re-imports only, never for a market's first import. A skip is final: it is
 *   recorded `skipped` and never looked at again, even once the market has places. A market's
 *   opening tasks (its places, its import, its other names) therefore carry no `markets`
 *   condition: on a database without the market they would be skipped for good, and the market
 *   would never open (#273).
 * - `approve` only for a block the PR measured and expected, with the bound it measured.
 */
import type { Command } from "./index";

/** The commands a release task may run: any import command but this one. */
export type ReleaseTaskCommand = Exclude<Command, "etl:release-tasks">;

/**
 * How far a task may approve its own import's block (`--approve=<run_id>`), because the PR that
 * queued it measured the change and expected the circuit breaker to stop it. The runner approves
 * only when every failed guard of the blocked run is a breaker below its bound here; anything
 * else (a source guard, a breaker without a bound, a share above it) is recorded as `blocked`
 * and left to a person.
 */
export type ApprovalBound = {
	/** Highest share of the market's indexable pages the run may unpublish (`breaker.unpublished`). */
	maxUnpublished?: number;
	/** Highest share of the market's pages the run may change (`breaker.modified`). */
	maxModified?: number;
	/**
	 * Keep the downloaded files (`--work-dir`) and approve on them (`--source-dir`), for a source
	 * whose every download differs (Finland's live catalogue): an approval needs the same files.
	 */
	sameFiles?: boolean;
};

export type ReleaseTask = {
	/** Stable and unique: `<issue or PR>-<what>`. */
	id: string;
	command: ReleaseTaskCommand;
	/** Added after the market's `ETL_<CC>_SCHEDULE_ARGS`, so they win over them. */
	args: readonly string[];
	/** Why, with the PR or issue number. */
	reason: string;
	/**
	 * Markets (ISO codes) the task concerns: it runs only when at least one of them has places in
	 * the database, and is skipped otherwise, for good. For re-imports only: leave out for a task
	 * every database needs, and for a market's first import.
	 */
	markets?: readonly string[];
	/** Tasks that must have succeeded first; when one of them cannot, this one is skipped. */
	after?: readonly string[];
	approve?: ApprovalBound;
};

export const RELEASE_TASKS: readonly ReleaseTask[] = [
	{
		id: "210-outbox",
		command: "etl:outbox",
		args: [],
		reason:
			"#210: migration 0035 repaired the +330… phone numbers; send the pages' cache tags still queued",
	},
	{
		id: "227-at-reimport",
		command: "etl:at",
		args: ["--force"],
		reason:
			"#227: Austrian GPs with another specialty listed as GPs (about 232 of 10,400 pages, under the 10% breaker); --force because unchanged files would skip the run",
		markets: ["AT"],
	},
	{
		id: "229-pl-reimport",
		command: "etl:pl",
		args: ["--force"],
		reason:
			"#229: hospices filed by their main activity (about 200 pages change listing, under the 10% breaker); --force because an unchanged export would skip the run",
		markets: ["PL"],
	},
	// #231: the kinds of care of NO, FI, LT, EE and IE. Kinds change on the first run; the pages no
	// longer listed are removed by the second run that misses them, which unpublishes more than 1%
	// of the market's indexable pages: the breaker blocks it and the PR approves it. The bounds are
	// about twice the PR's measures. Each pair is robust to a scheduled run having done the first
	// one already: the first task is then the one that blocks and is approved, the second changes
	// nothing.
	{
		id: "231-no-reimport-1",
		command: "etl:no",
		args: ["--force"],
		reason: "#231: Norwegian kinds of care, first run (+364 dental clinics)",
		markets: ["NO"],
		approve: { maxUnpublished: 0.04 },
	},
	{
		id: "231-no-reimport-2",
		command: "etl:no",
		args: ["--force"],
		reason: "#231: Norwegian kinds of care, second run (−119 units of about 6,000 pages, ~2%)",
		markets: ["NO"],
		after: ["231-no-reimport-1"],
		approve: { maxUnpublished: 0.04 },
	},
	{
		id: "231-fi-reimport-1",
		command: "etl:fi",
		args: ["--force"],
		reason: "#231: Finnish wards grouped under their hospital, first run",
		markets: ["FI"],
		approve: { maxUnpublished: 0.18, sameFiles: true },
	},
	{
		id: "231-fi-reimport-2",
		command: "etl:fi",
		args: ["--force"],
		reason:
			"#231: Finnish wards grouped under their hospital, second run (−474 units of 3,752 indexable pages, ~12.6%)",
		markets: ["FI"],
		after: ["231-fi-reimport-1"],
		approve: { maxUnpublished: 0.18, sameFiles: true },
	},
	{
		id: "231-lt-reimport-1",
		command: "etl:lt",
		args: ["--force"],
		reason: "#231: Lithuanian kinds of care, first run (kinds change at once)",
		markets: ["LT"],
		approve: { maxUnpublished: 0.04 },
	},
	{
		id: "231-lt-reimport-2",
		command: "etl:lt",
		args: ["--force"],
		reason: "#231: Lithuanian kinds of care, second run (−116 of about 6,200 pages, ~2%)",
		markets: ["LT"],
		after: ["231-lt-reimport-1"],
		approve: { maxUnpublished: 0.04 },
	},
	{
		id: "231-ee-reimport",
		command: "etl:ee",
		args: ["--force"],
		reason: "#231: Estonian kinds of care (27 kind changes, nothing removed: one run)",
		markets: ["EE"],
	},
	{
		// The PR approved with `etl:ie --approve=<id>` alone, which reads every list and so never
		// sees the blocked run's files: the approval reruns with the task's own `--sources psi`.
		id: "231-ie-reimport-1",
		command: "etl:ie",
		args: ["--force", "--sources", "psi"],
		reason: "#231: Irish pharmacies (PSI), first run",
		markets: ["IE"],
		approve: { maxUnpublished: 0.06 },
	},
	{
		id: "231-ie-reimport-2",
		command: "etl:ie",
		args: ["--force", "--sources", "psi"],
		reason: "#231: Irish pharmacies (PSI), second run (−75 hospital and concourse pharmacies, ~3%)",
		markets: ["IE"],
		after: ["231-ie-reimport-1"],
		approve: { maxUnpublished: 0.06 },
	},
	// #239: the places' other names. A market's places come before its other names (the GeoNames
	// localities are matched to the places), so the two places imports run first.
	{
		id: "239-fi-places",
		command: "etl:places",
		args: ["--country", "fi"],
		reason: "#239: Statistics Finland's Swedish names of the municipalities (Mariehamn)",
		markets: ["FI"],
	},
	{
		id: "239-ie-places",
		command: "etl:places",
		args: ["--country", "ie"],
		reason: "#239: Kilkenny's Newpark alias",
		markets: ["IE"],
	},
	{
		id: "239-place-names",
		command: "etl:place-names",
		args: ["--country", "se,fi,ee,lv,lt,cy"],
		reason: "#239: GeoNames' other names of the places (Visby, Helsingfors, Нарва, Limassol)",
		markets: ["SE", "FI", "EE", "LV", "LT", "CY"],
		after: ["239-fi-places"],
	},
	{
		id: "239-ie-reimport",
		command: "etl:ie",
		args: ["--force"],
		reason:
			"#239: re-place the nursing homes (Ballyragget, Newpark); --force because unchanged lists would skip the run",
		markets: ["IE"],
		after: ["239-ie-places"],
	},
	// Croatia (#250, #251): the places carry the settlements and postcodes that place the new
	// lists, then the nine lists (ETL_HR_SOURCES' default since #251). Their `markets` condition
	// was a mistake: wherever Croatia had no places yet (production), both are skipped for good.
	// Kept, as the list is append-only; `273-hr-*` below open Croatia.
	{
		id: "251-hr-places",
		command: "etl:places",
		args: ["--country", "hr"],
		reason: "#250, #251: Croatian settlements and postcodes, which place the institutions",
		markets: ["HR"],
	},
	{
		id: "251-hr-import",
		command: "etl:hr",
		args: [],
		reason:
			"#250, #251: HZZO's outpatient specialists, home nursing, labs, pharmacies and hospitals next to the doctors (nine lists)",
		markets: ["HR"],
		after: ["251-hr-places"],
	},
	// The Netherlands (#246): a new market, so no `markets` condition; the scheduled import would
	// open it on Sunday anyway.
	{
		id: "246-nl-places",
		command: "etl:places",
		args: ["--country", "nl"],
		reason: "#246: the Dutch provinces and municipalities (CBS)",
	},
	{
		id: "246-nl-import",
		command: "etl:nl",
		args: [],
		reason: "#246: open /nl (IGJ's pharmacies, RIVM's hospital locations)",
		after: ["246-nl-places"],
	},
	{
		id: "246-nl-place-names",
		command: "etl:place-names",
		args: ["--country", "nl"],
		reason: "#246: GeoNames' other names of the Dutch places (Scheveningen, Den Haag)",
		after: ["246-nl-import"],
	},
	// Belgium (#247): a new market, as the Netherlands.
	{
		id: "247-be-places",
		command: "etl:places",
		args: ["--country", "be"],
		reason: "#247: the Belgian provinces, municipalities, localities and postcodes (GeoNames)",
	},
	{
		id: "247-be-import",
		command: "etl:be",
		args: [],
		reason: "#247: open /be and /be-fr (Flanders' care facilities, Wallonia's care homes)",
		after: ["247-be-places"],
	},
	{
		id: "247-be-place-names",
		command: "etl:place-names",
		args: ["--country", "be"],
		reason: "#247: GeoNames' other names of the Belgian places (Anvers, Luik, Gand)",
		after: ["247-be-import"],
	},
	// Croatia, again (#273): a new market in production, so no `markets` condition, as the
	// Netherlands and Belgium. Where `251-hr-*` ran, these run the same imports again: the places
	// are upserted, and an unchanged HZZO page skips the import. No `etl:place-names`: GeoNames'
	// other names have no rule for Croatia, whose places import writes the settlements' names.
	{
		id: "273-hr-places",
		command: "etl:places",
		args: ["--country", "hr"],
		reason:
			"#273 (#250, #251): Croatian settlements and postcodes, which place the institutions; 251-hr-places was skipped where Croatia had no places",
	},
	{
		id: "273-hr-import",
		command: "etl:hr",
		args: [],
		reason:
			"#273 (#250, #251): open /hr (HZZO's doctors and the nine lists); 251-hr-import was skipped where Croatia had no places",
		after: ["273-hr-places"],
	},
	// #275: the first imports of the Netherlands, Belgium and Croatia never expired the views that
	// sum up a market (home figures, directory index), which only a coarse tag reached. Imports
	// now send `market:<cc>` and `hub:<place id>`; this sends the three markets' tags once. Listed
	// after Croatia's opening import but not `after` it: a blocked Croatian import must not keep
	// the Dutch and Belgian homes empty. No `markets` condition: where a market has no data, its
	// tags expire nothing.
	{
		id: "275-market-tags",
		command: "etl:outbox",
		args: ["--markets=nl,be,hr"],
		reason:
			"#275: expire the home figures and directory index of /nl, /be, /be-fr and /hr, cached empty before their first import",
	},
	// #279: Sweden lists only the pharmacies a patient walks into. The first run unpublishes the
	// 37 others (2.23% of 1,662 indexable pages, measured on 1 December 2026: above the 1% breaker),
	// the second removes them (nothing unpublished). Every download of the register differs, so an
	// approval runs on the kept files.
	{
		id: "279-se-reimport-1",
		command: "etl:se",
		args: ["--force"],
		reason:
			"#279: online, dose-dispensing, veterinary and hospital pharmacies left out, first run (−37 of 1,662 indexable pages, 2.2%)",
		markets: ["SE"],
		approve: { maxUnpublished: 0.05, sameFiles: true },
	},
	{
		id: "279-se-reimport-2",
		command: "etl:se",
		args: ["--force"],
		reason: "#279: the same pharmacies removed, second run",
		markets: ["SE"],
		after: ["279-se-reimport-1"],
		approve: { maxUnpublished: 0.05, sameFiles: true },
	},
	// #281: Norway's legevakter and administrative units. The first run changes three kinds (3 of
	// 6,065 pages) and counts 42 units missing once; the second removes them (42 of 6,065 indexable
	// pages, 0.69%, under the 1% breaker on the files of 1 December 2026). The bound, about twice
	// that, covers a week of the register's own churn on top. Robust to a scheduled run having done
	// the first one already.
	{
		id: "281-no-reimport-1",
		command: "etl:no",
		args: ["--force"],
		reason:
			"#281: legevakter run by a health trust, misspelt or named Akutten; auxiliary and administrative units, a legevakt car and a nursing-home on-call service left out, first run (3 kinds change)",
		markets: ["NO"],
		approve: { maxUnpublished: 0.015 },
	},
	{
		id: "281-no-reimport-2",
		command: "etl:no",
		args: ["--force"],
		reason: "#281: second run, removes the 42 units left out (42 of 6,065 indexable pages, 0.69%)",
		markets: ["NO"],
		after: ["281-no-reimport-1"],
		approve: { maxUnpublished: 0.015 },
	},
	// #277: Finland's Central Finland wellbeing services county, which the catalogue types as an
	// association, is kept by its business id (about +180 locations), and kinds are fixed. The
	// first run adds and changes pages (3,287 to 3,484, under the 10% breaker); the second removes
	// the pages no longer listed (children's homes, social offices, student health rooms, Sairaala
	// Nova's units grouped under it: 73 of 3,484 indexable pages, 2.10%, on the catalogue of
	// 1 December 2026), which the breaker blocks. Bounds about twice the measure; robust to a
	// scheduled run doing the first one, as #231's.
	{
		id: "277-fi-reimport-1",
		command: "etl:fi",
		args: ["--force"],
		reason: "#277: Central Finland kept by its business id, Finnish kinds fixed, first run",
		markets: ["FI"],
		approve: { maxUnpublished: 0.05, sameFiles: true },
	},
	{
		id: "277-fi-reimport-2",
		command: "etl:fi",
		args: ["--force"],
		reason:
			"#277: Finnish kinds fixed, second run (−73 units of about 3,480 indexable pages, ~2.1%)",
		markets: ["FI"],
		after: ["277-fi-reimport-1"],
		approve: { maxUnpublished: 0.05, sameFiles: true },
	},
	// #282: the main place of the 341 Estonian providers with several is now told from the
	// register (legal address, then the town of the name, then licences), and marked on its
	// activity. Measured on the live register of 30 November 2026: 345 of 1,986 pages change
	// (17.4%: the 341 marked, and 5 names without their quotes, Põlva Haigla in both), which the
	// 10% breaker blocks; nothing is unpublished. The register is rebuilt every night: the
	// approval reads the files of the blocked run.
	{
		id: "282-ee-reimport",
		command: "etl:ee",
		args: ["--force"],
		reason:
			"#282: Estonian providers' main place (161 of 341 multi-site providers change, 124 of them their town; 345 of 1,986 pages, 17.4%)",
		markets: ["EE"],
		approve: { maxModified: 0.35, sameFiles: true },
	},
	// #282: the directory index's total now counts a practitioner once, not once per department
	// of their places (Estonia: 1,986, not 2,370). Expire every market's cached index; where a
	// market has no data, its tag expires nothing.
	{
		id: "282-market-tags",
		command: "etl:outbox",
		args: ["--markets=fr,at,gb,cz,es,it,de,ch,ee,pl,no,ie,fi,lt,si,hr,cy,lv,se,mt,nl,be"],
		reason:
			"#282: expire every market's directory index, whose total counted multi-site practitioners several times",
	},
	// #287: hospitals and clinics known closed leave Germany's and Switzerland's directories in one
	// run (`sources/de/closures.ts`, `sources/ch/closures.ts`), a facility is placed only in its own
	// list's Land or canton, and Zürich city's homes get pages of their own. Measured on 1 December
	// 2026 against production's state, with the live sources. Germany: 34 sites removed (0.71% of
	// 4,812 indexable pages, under the 1% breaker but close to it) and 1 pharmacy moved back to
	// Brandenburg. Switzerland (Geneva's lists off, as on the server): 5 pages removed (0.41%), 37
	// homes added, and 186 of 1,214 pages modified (15.3%), 179 of them because swisstopo's
	// postcode directory of December moves postcode centres by about a metre, which a scheduled
	// run meets as well. Bounds about twice the measures; Basel's and Brandenburg's lists differ at
	// every download, so an approval runs on the kept files.
	{
		id: "287-de-reimport",
		command: "etl:de",
		args: ["--force"],
		reason:
			"#287: 34 hospitals and clinics closed since the directory's 31 December 2024 removed (0.71% of 4,812 pages), a Brandenburg pharmacy placed back in Brandenburg",
		markets: ["DE"],
		approve: { maxUnpublished: 0.015, sameFiles: true },
	},
	{
		id: "287-ch-reimport",
		command: "etl:ch",
		args: ["--force"],
		reason:
			"#287: 4 closed clinics removed, Zürich city's 37 homes in place of the canton's single entry, border homes placed in their list's canton (186 of 1,214 pages modified, 15.3%, mostly the December postcode directory)",
		markets: ["CH"],
		approve: { maxModified: 0.31, sameFiles: true },
	},
];
