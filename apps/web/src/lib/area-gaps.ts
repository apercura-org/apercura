/*
 * Areas of a market its sources leave out, whatever kind of care is searched there or for some
 * kinds only, as the directory's sources define them rather than as its pages happen to fall:
 *
 * - Cyprus: the areas where the Government of the Republic does not exercise effective control
 *   (the district of Kyrenia and the north of the others). No open source lists a facility there,
 *   so the market has no place there either: a town of theirs is known by its name alone (#347).
 * - Finland: Åland, which organises its own health care; the Service Catalogue gives no location
 *   of it, so its places list nothing.
 * - Belgium: Brussels, where only the places of care the Flemish Community recognises (and the
 *   maisons médicales, nationwide) are on the lists the directory is built from; and the
 *   German-speaking Community, whose homes for older people Wallonia's list leaves out.
 *
 * A search there that finds nothing says so, rather than "check the spelling" or nothing at all,
 * and a listing page of the area says what it leaves out. Each gap's text is a message of its own
 * (`AreaGap.<id>`), read by its market's pages only.
 */
import { BE_GERMAN_MUNICIPALITIES } from "@apercura/core/country";
import type { MarketCountry } from "~/i18n/locales";
import { normalizeText } from "./listing-index";

export type AreaGapId = "cyNorth" | "aland" | "beBrussels" | "beGermanCommunity";

export type AreaGap = {
	id: AreaGapId;
	country: MarketCountry;
	/**
	 * True when the area lists nothing at all, so a search there is "not covered" outright; false
	 * when some kinds or some lists are covered there (Brussels' Flemish places, the German-speaking
	 * Community's hospitals).
	 */
	whole: boolean;
	/** Departments of the area, by code: every place of theirs is in it. */
	departments?: readonly string[];
	/** Communes of the area, by code, and the department they are in. */
	communes?: { readonly codes: readonly string[]; readonly department: string };
	/** Names of the area's towns the market has no place for, as "Où ?" may type them. */
	names?: readonly string[];
	/** The kinds of care (listing slugs) the area's lists leave out; every kind when absent. */
	listings?: readonly string[];
};

/** Belgium's kinds whose lists are regional (Flanders' and Wallonia's), not INAMI's national one. */
const BE_REGIONAL_LISTINGS = [
	"ziekenhuizen",
	"psychiatrische-ziekenhuizen",
	"woonzorgcentra",
	"psychiatrische-verzorgingstehuizen",
	"geestelijke-gezondheidszorg",
	"thuisverpleging",
] as const;

export const AREA_GAPS: readonly AreaGap[] = [
	{
		id: "cyNorth",
		country: "CY",
		whole: true,
		// The district of Kyrenia and the main towns of the north, in Greek, in Latin letters and
		// in Turkish. Famagusta is not here: its name leads to the district of Αμμόχωστος, whose
		// free part the market covers.
		names: [
			"Κερύνεια",
			"Kyrenia",
			"Keryneia",
			"Girne",
			"Επαρχία Κερύνειας",
			"Λάπηθος",
			"Lapithos",
			"Lapta",
			"Καραβάς",
			"Karavas",
			"Alsancak",
			"Μπέλλαπαïς",
			"Bellapais",
			"Bellapaïs",
			"Μόρφου",
			"Morphou",
			"Morfou",
			"Güzelyurt",
			"Λεύκα",
			"Lefka",
			"Lefke",
			"Τρίκωμο",
			"Trikomo",
			"İskele",
			"Iskele",
			"Λευκόνοικο",
			"Lefkoniko",
			"Geçitkale",
			"Ριζοκάρπασο",
			"Rizokarpaso",
			"Dipkarpaz",
			"Gazimağusa",
			"Mağusa",
			"Βαρώσια",
			"Varosha",
			"Maraş",
			"Κιόνελι",
			"Gönyeli",
			"Βόρεια Κύπρος",
			"North Cyprus",
			"Northern Cyprus",
			"Kuzey Kıbrıs",
			"KKTC",
			"TRNC",
		],
	},
	{
		id: "aland",
		country: "FI",
		whole: true,
		departments: ["91"],
		names: ["Åland", "Ahvenanmaa", "Åland Islands", "Ahvenanmaan maakunta", "Landskapet Åland"],
	},
	{
		id: "beBrussels",
		country: "BE",
		whole: false,
		departments: ["04000"],
		listings: BE_REGIONAL_LISTINGS,
	},
	{
		id: "beGermanCommunity",
		country: "BE",
		whole: false,
		communes: { codes: Object.keys(BE_GERMAN_MUNICIPALITIES), department: "60000" },
		listings: ["woonzorgcentra"],
	},
];

/**
 * True when a gap leaves out the kind `listingSlug`; a name (null) may be any kind, so every gap
 * of its place answers it.
 */
function leavesOut(gap: AreaGap, listingSlug: string | null): boolean {
	return listingSlug === null || !gap.listings || gap.listings.includes(listingSlug);
}

/** A place, as the search and the listing pages know it. */
export type GapPlace = { kind: string; code: string; departmentCode: string | null };

/**
 * The gap of a market a place lies in, for a search of the kind `listingSlug` (null: a name, or
 * no "Qui ?"), or null. A name searched in an area some kinds of which are left out (Brussels) is
 * answered with the gap too: the place of care it names may be one of them.
 */
export function areaGapOf(
	country: MarketCountry,
	place: GapPlace,
	listingSlug: string | null,
): AreaGap | null {
	return (
		AREA_GAPS.find(
			(gap) =>
				gap.country === country &&
				leavesOut(gap, listingSlug) &&
				(gap.departments?.includes(place.departmentCode ?? "") ||
					(place.kind === "department" && gap.departments?.includes(place.code)) ||
					((place.kind === "commune" || place.kind === "arrondissement") &&
						gap.communes?.codes.includes(place.code))),
		) ?? null
	);
}

/**
 * The gap a listing page of the kind `listingSlug` in `place` should name, of an area some of
 * whose places of care its lists leave out (a page lists someone, so never an area left out
 * whole): the place's own, or, for a department, one of its communes' (Liège's care homes leave
 * out the German-speaking Community's).
 */
export function listingAreaGapOf(
	country: MarketCountry,
	place: GapPlace,
	listingSlug: string,
): AreaGap | null {
	const own = areaGapOf(country, place, listingSlug);
	if (own) return own.whole ? null : own;
	if (place.kind !== "department") return null;
	return (
		AREA_GAPS.find(
			(gap) =>
				gap.country === country &&
				!gap.whole &&
				gap.communes?.department === place.code &&
				leavesOut(gap, listingSlug),
		) ?? null
	);
}

/** Each gap's names, normalised as the search compares them. */
const NAMES = new Map<AreaGap, ReadonlySet<string>>(
	AREA_GAPS.map((gap) => [gap, new Set((gap.names ?? []).map(normalizeText))]),
);

/**
 * The gap whose town "Où ?" names when no place of the market bears that name ("Kyrenia",
 * "Girne"): a gap of `country` when given, else of any open market. Null otherwise.
 */
export function areaGapNamed(where: string, country: MarketCountry | null = null): AreaGap | null {
	const key = normalizeText(where);
	if (!key) return null;
	return (
		AREA_GAPS.find(
			(gap) => (country === null || gap.country === country) && NAMES.get(gap)?.has(key),
		) ?? null
	);
}
