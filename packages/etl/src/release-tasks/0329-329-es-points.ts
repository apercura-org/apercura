import type { ReleaseTask } from "../release-tasks";

// #329: Spain's centres at their own points: the regional lists' (Madrid, Castilla y León,
// Navarra, Catalonia, joined on the register's codes), then CartoCiudad's entrance of their
// address. Dry run of 2 December 2026 on the live extracts and lists, asking CartoCiudad for 4,000
// of the 68,042 addresses (Álava, Albacete, part of Alicante): 31,878 of 114,942 pages change
// (27.7%: 28,001 regional points and 3,877 CartoCiudad ones), 0 unpublished. Extrapolated to every
// address (86.8% found in the sample), about 95,500 pages change (83%); every centre with a list's
// point or a numbered address is 92.1%, so the bound is that ceiling plus a monthly extract's churn,
// not twice the measure (which would exceed every page).
//
// The first attempt asks CartoCiudad for some 64,000 addresses: about three hours (5.7 a second
// measured). Answers are cached as they come, so an attempt interrupted by a deploy goes on where
// it was; the blocked run is then approved and run again from the cache in a few minutes.
export default {
	id: "329-es-points",
	command: "etl:es",
	args: ["--force"],
	reason:
		"#329: Spanish centres located at their address: regional lists' points (Madrid, Castilla y León, Navarra, Catalonia) and CartoCiudad's entrances instead of their municipality's point (about 83% of the pages change, none unpublished)",
	markets: ["ES"],
	approve: { maxModified: 0.95 },
} satisfies ReleaseTask;
