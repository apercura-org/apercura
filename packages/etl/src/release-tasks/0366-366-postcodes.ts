import type { ReleaseTask } from "../release-tasks";

// #366: the point of every postcode of the open markets (`directory.postcodes`, migration 0055),
// which the search lists the places of care nearest to: GeoNames' postal codes (CC BY 4.0) for
// every market, Code-Point Open's sectors and outward codes (OGL) for Great Britain. A first load,
// needed by every database whatever its markets: no `markets` condition. Each code is placed in
// the market's places, so it runs after every market's places (production has them all). Measured
// on 3 December 2026 against the live sources, as `apercura_etl`, with `--dry-run`: 123,273 codes
// (FR 6,065, AT 2,500, DE 10,815, GB 13,784, ES 11,150, IT 4,736, CZ 2,694, CH 3,358, EE 5,293,
// PL 20,299, NO 5,132, IE 139, FI 3,576, LT 2,023, SI 556, CY 1,125, LV 697, SE 18,887, MT 73,
// HR 309, NL 4,086, BE 1,147, DK 1,154, SK 3,480, IS 195), 0 before; 36 s, 0.39 GB peak RSS. No
// page changes, so no circuit breaker applies.
export default {
	id: "366-postcodes",
	command: "etl:postcodes",
	args: [],
	reason:
		"#366: the point of every postcode (GeoNames, Code-Point Open), which the search lists the nearest places of care from: 123,273 codes in 25 markets",
} satisfies ReleaseTask;
