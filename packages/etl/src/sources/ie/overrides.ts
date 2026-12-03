/**
 * Known changes since the HSE's March 2020 snapshot (the hospitals and health centres of the
 * Health Atlas layers), corrected by hand, each with the public page that shows it. The layers
 * are no longer refreshed (and, since late 2026, no longer served without a token), so a facility
 * that closed, moved, was renamed or is listed twice stays wrong until it is listed here.
 *
 * Applied twice, so that a correction holds whether or not the run reads the layer:
 * - to the layer's rows when it is read (`applyIeOverrides`): a removed facility is left out
 *   (and so counted missing, then removed, like any facility the layer drops), a renamed or
 *   moved one is read with its new name, address and point;
 * - to the stored pages when the layer is left out of the run (`applyIeOverridesToPages` in
 *   `../../merge-ie.ts`).
 *
 * Append only, one entry per facility, keyed by the layer's derived key (the page's slug ends
 * with it: `…-h241269023` is `IE-HSE-HOSP` `241269023`). A page keeps its slug.
 */
import type { IeIdScheme } from "@apercura/core";
import { facilityMatchKey } from "./names";
import { count, type IeSourceId, type ParseResult, skip } from "./types";

/** Where a moved facility is now. */
export type IeMove = {
	/** The address in its parts, the town last, as the layer's lines read. */
	addressParts: string[];
	/** The address line a page prints (the parts before the town). */
	street: string;
	eircode: string;
	latitude: number;
	longitude: number;
};

export type IeOverride = {
	source: Extract<IeSourceId, `hse-${string}`>;
	idScheme: IeIdScheme;
	nationalId: string;
	/** What changed, and when. */
	reason: string;
	/** The public page that shows it. */
	evidence: string;
} & (
	| {
			/** A facility that closed, or a second row of a facility listed once already. */
			action: "remove";
	  }
	| {
			/** A facility renamed, or moved (`moved`): its page keeps its key and its slug. */
			action: "replace";
			name: string;
			moved?: IeMove;
	  }
);

export const IE_HSE_OVERRIDES: readonly IeOverride[] = [
	{
		source: "hse-hospitals",
		idScheme: "IE-HSE-HOSP",
		nationalId: "158087843",
		action: "remove",
		reason:
			"Listed twice: 'Temple Street Children's University Hospital' (D01 F772) is the hospital the layer also lists as 'Children's University Hospital, Temple Street' (D01 YC67, the Eircode CHI gives it)",
		evidence: "https://www.childrenshealthireland.ie/your-hospital-visit/our-locations/temple/",
	},
	{
		source: "hse-hospitals",
		idScheme: "IE-HSE-HOSP",
		nationalId: "241269023",
		action: "replace",
		reason:
			"Renamed: the hospital is Children's Health Ireland (CHI) at Temple Street since CHI was established in 2019",
		evidence: "https://www.childrenshealthireland.ie/your-hospital-visit/our-locations/temple/",
		name: "CHI at Temple Street",
	},
	{
		source: "hse-hospitals",
		idScheme: "IE-HSE-HOSP",
		nationalId: "573399289",
		action: "replace",
		reason:
			"Moved and renamed: Barrington's Hospital, George's Quay, closed when Bon Secours Hospital Limerick opened at Towlerton, Ballysimon, in September 2025",
		evidence:
			"https://www.limerick.ie/discover/living/in-your-community/local-services/health/hospitals/bon-secours-hospital-limerick",
		name: "Bon Secours Hospital Limerick",
		moved: {
			addressParts: ["Towlerton", "Ballysimon", "Limerick"],
			street: "Towlerton, Ballysimon",
			eircode: "V94 9D36",
			// The hospital's building on OpenStreetMap (way 1335524644).
			latitude: 52.65269,
			longitude: -8.57807,
		},
	},
	{
		source: "hse-hospitals",
		idScheme: "IE-HSE-HOSP",
		nationalId: "471673142",
		action: "replace",
		reason:
			"Renamed: Our Lady's Children's Hospital Crumlin is Children's Health Ireland (CHI) at Crumlin since CHI was established in 2019",
		evidence: "https://www.childrenshealthireland.ie/contact-us/",
		name: "CHI at Crumlin",
	},
	{
		source: "hse-hospitals",
		idScheme: "IE-HSE-HOSP",
		nationalId: "673905672",
		action: "replace",
		reason: "Renamed: Aut Even Hospital, Kilkenny, is UPMC Aut Even Hospital",
		evidence: "https://upmc.ie/locations/hospitals/aut-even",
		name: "UPMC Aut Even Hospital",
	},
	{
		source: "hse-hospitals",
		idScheme: "IE-HSE-HOSP",
		nationalId: "196649512",
		action: "replace",
		reason: "Renamed: Whitfield Clinic, Waterford, is UPMC Whitfield Hospital",
		evidence: "https://upmc.ie/locations/hospitals/whitfield",
		name: "UPMC Whitfield Hospital",
	},
	{
		source: "hse-hospitals",
		idScheme: "IE-HSE-HOSP",
		nationalId: "602271936",
		action: "replace",
		reason: "Renamed: Sports Surgery Clinic, Santry, is UPMC Sports Surgery Clinic",
		evidence: "https://upmc.ie/locations/hospitals/sports-surgery-clinic",
		name: "UPMC Sports Surgery Clinic",
	},
	{
		source: "hse-health-centres",
		idScheme: "IE-HSE-HC",
		nationalId: "959771020",
		action: "remove",
		reason:
			"Not a place of care (#358): 'HSE - Tipperary Civic Offices / Nenagh Civic Offices', Limerick Road, Nenagh (E45 A099), is Tipperary County Council's head office, which the layer files as a health centre",
		evidence: "https://www.tipperarycoco.ie/",
	},
	{
		source: "hse-health-centres",
		idScheme: "IE-HSE-HC",
		nationalId: "284823690",
		action: "remove",
		reason:
			"Not a place of care (#358): 'Civic Offices', 1/2 Main Street, Duleek (A92 R9KW), names civic offices and no health service; Duleek's health centre is the layer's own 'Duleek Health Centre', Navan Road (A92 KRN8)",
		evidence: "https://www.meath.ie/",
	},
];

/** The overrides of a list, by key. */
export function overridesOf(source: IeSourceId): Map<string, IeOverride> {
	return new Map(
		IE_HSE_OVERRIDES.filter((entry) => entry.source === source).map((entry) => [
			entry.nationalId,
			entry,
		]),
	);
}

/** The layer's rows with the overrides applied: removed rows left out, the others corrected. */
export function applyIeOverrides(result: ParseResult): ParseResult {
	const overrides = overridesOf(result.source);
	if (overrides.size === 0) return result;
	const rows = result.rows.flatMap((row) => {
		const entry = overrides.get(row.nationalId);
		if (!entry) return [row];
		if (entry.action === "remove") {
			skip(result, "closed or listed twice (override list)");
			return [];
		}
		count(result, "correctedByOverride");
		const moved = entry.moved;
		return [
			{
				...row,
				name: entry.name,
				matchNames: [...new Set([...row.matchNames, facilityMatchKey(entry.name)])].filter(Boolean),
				...(moved
					? {
							addressParts: moved.addressParts,
							towns: [...moved.addressParts].reverse(),
							eircode: moved.eircode,
							latitude: moved.latitude,
							longitude: moved.longitude,
						}
					: {}),
			},
		];
	});
	return { ...result, rows };
}
