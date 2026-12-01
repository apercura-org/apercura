/*
 * Where a market lists a kind of care, to tell a regional gap from a typo. Several markets' sources
 * are regional: Austria's doctors come from the lists of Wien, Steiermark and Salzburg, Germany's
 * pharmacies from Thüringen's and Brandenburg's, Switzerland's pharmacies and nursing homes from
 * a few cantons', Sweden's health centres from Västra Götaland's. A search for that kind in a
 * place outside them finds nobody, and saying "check the spelling" would blame the visitor for
 * the directory's gap: the search says instead that the area is not covered yet, and names the
 * areas that are.
 *
 * The coverage is read from what the directory publishes (the listing pages of each department,
 * `getListingCoverage`), never from a list of sources: a list that was not imported is never
 * claimed, and a new one counts from its first import, as the Swiss coverage texts do.
 */

/**
 * Markets whose every kind of care comes from one national source, so that no area of theirs is
 * left out by the choice of sources: Finland's Service Catalogue (PTV) covers every wellbeing
 * services county. A kind missing from an area there is an empty result, never a regional gap
 * blamed on the open lists (#277).
 */
export const NATIONAL_SOURCE_MARKETS: ReadonlySet<string> = new Set(["FI"]);

/** True when a search of the market may answer with a regional gap. */
export const mayHaveRegionalGap = (country: string): boolean =>
	!NATIONAL_SOURCE_MARKETS.has(country);

/** A department of a market (a Bundesland, a Kreis, a county), and whether it lists the kind. */
export type CoverageDepartment = {
	code: string;
	name: string;
	/** Its region (a German Land, a Swiss canton, a French région), empty where there is none. */
	regionCode: string;
	regionName: string;
	/** True when the kind has a listing page with someone in it in this department. */
	listed: boolean;
};

/** An area the gap names: a region where the market groups its departments, else a department. */
export type CoverageArea = { code: string; name: string };

/** The kind is listed elsewhere in the market but not in the place's area. */
export type RegionalGap = {
	/** The area of the place searched (Bayern for München, Oberösterreich for Linz). */
	area: CoverageArea;
	/** The areas that list the kind, by name. */
	covered: CoverageArea[];
};

/**
 * The regional gap of a search for a kind in the department `departmentCode`, or null when there
 * is none: the place's area lists the kind (somebody may still be missing there: an ordinary
 * empty result), the market lists it nowhere, or the place's department is unknown.
 *
 * The areas are the market's regions where it groups its departments into regions (Germany's
 * Länder over its Kreise, Switzerland's cantons over its districts), else its departments
 * (Austria's Bundesländer, Sweden's counties): a Kreis without a pharmacy of its own in Thüringen
 * is no gap, Bayern is.
 */
export function regionalGap(
	departments: readonly CoverageDepartment[],
	departmentCode: string | null,
): RegionalGap | null {
	if (!departmentCode) return null;
	const place = departments.find((department) => department.code === departmentCode);
	if (!place) return null;
	const byRegion = departments.some((department) => department.regionCode !== "");
	const areaOf = (department: CoverageDepartment): CoverageArea =>
		byRegion && department.regionCode
			? { code: department.regionCode, name: department.regionName }
			: { code: department.code, name: department.name };
	const covered = new Map<string, CoverageArea>();
	for (const department of departments) {
		if (!department.listed) continue;
		const area = areaOf(department);
		covered.set(area.code, area);
	}
	const area = areaOf(place);
	if (covered.size === 0 || covered.has(area.code)) return null;
	return {
		area,
		covered: [...covered.values()].sort((a, b) => a.name.localeCompare(b.name)),
	};
}

/** How many covered areas the search names one by one; more are counted instead. */
export const NAMED_AREAS = 8;
