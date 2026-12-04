import type { ReleaseTask } from "../release-tasks";

// #378: the town each Croatian and Estonian postcode is named after, as its postal authority
// names it: Croatia's post office (`Zagreb` for 10000, not `Zagreb-Trnje`), the city of
// Estonia's district codes (`Tallinn` for 10111, not `Põhja-Tallinna`). The search names a code
// after that town where its place is a district of the town's city (`postcodeNamedByTown`), so
// `directory.postcodes.name` must hold it. A re-run of `etl:postcodes` for the two markets: its
// places are unchanged. Measured on 4 December 2026 against the live sources (GeoNames, with the
// markets' real places and places of care), as `apercura_etl`, with `--dry-run`: HR 309 codes,
// 263 towns updated, 0 replaced; EE 5,293 codes, 279 towns updated, 0 replaced; 3 s, 0.12 GB
// peak RSS. The search then names 6 Croatian codes (10000, 10020, 10040, 10090, 10110, 10135)
// and 271 Estonian ones (Tallinn's and Kohtla-Järve's districts, 261) after their town. No page
// changes, so no circuit breaker applies.
export default {
	id: "378-postcodes-postal-towns",
	command: "etl:postcodes",
	args: ["--country", "hr,ee"],
	reason:
		"#378: Croatian and Estonian postcodes named after their postal town (10000 Zagreb, 10111 Tallinn), not a district",
	markets: ["HR", "EE"],
} satisfies ReleaseTask;
