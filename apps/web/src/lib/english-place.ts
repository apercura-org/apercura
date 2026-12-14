import { MT_DISTRICTS } from "@apercura/core/country";
import type { PlaceForms, PlaceRef } from "./place-ref";

/*
 * English joins most places to "in" and "of" bare ("in Camden", "of County Cork"), but some take
 * "the" ("in the North East", "in the Netherlands", "of the Vale of Glamorgan") and an island
 * "on" ("on the Isle of Wight"). The English catalogs write "{placeAt}" and "{placeOf}" for "in
 * {place}" and "of {place}"; this module gives both forms, by the place's official code:
 *
 * - England's regions named after a compass point (`GB_REGION_ARTICLES`): "in the North East",
 *   "in the East of England"; London, Yorkshire and The Humber and the nations take none;
 * - the UK's local authorities whose name takes "the" or "on the" (`GB_AREA_FORMS`, by ONS code);
 * - Malta's districts ("in the Northern Harbour District");
 * - the markets English pages name that take "the" (`COUNTRY_ARTICLES`: "the United Kingdom").
 *
 * Every other place, Ireland's counties ("in County Cork") and France's departments on France's
 * English pages ("in Puy-de-Dôme (63)") included, reads bare.
 */

/** England's regions that take "the", by ONS code. */
export const GB_REGION_ARTICLES: ReadonlySet<string> = new Set([
	"E12000001", // the North East
	"E12000002", // the North West
	"E12000004", // the East Midlands
	"E12000005", // the West Midlands
	"E12000006", // the East of England
	"E12000008", // the South East
	"E12000009", // the South West
]);

/**
 * The UK's local authorities whose name takes "the" (`in`: "in the City of London") or, for an
 * island, "on the" (`on`: "on the Isle of Wight"), by ONS code. Every other one reads bare
 * ("in Wirral", "in Highland", "in Fylde", as their councils write).
 */
export const GB_AREA_FORMS: Readonly<Record<string, "in" | "on">> = {
	E06000011: "in", // the East Riding of Yorkshire
	E06000046: "on", // the Isle of Wight
	E06000053: "on", // the Isles of Scilly
	E07000035: "in", // the Derbyshire Dales
	E07000080: "in", // the Forest of Dean
	E07000091: "in", // the New Forest
	E07000180: "in", // the Vale of White Horse
	E07000198: "in", // the Staffordshire Moorlands
	E09000001: "in", // the City of London
	S12000023: "in", // the Orkney Islands
	S12000026: "in", // the Scottish Borders
	S12000027: "in", // the Shetland Islands
	S12000036: "in", // the City of Edinburgh
	W06000001: "on", // the Isle of Anglesey
	W06000014: "in", // the Vale of Glamorgan
};

/** The markets an English page names that take "the". */
const COUNTRY_ARTICLES: ReadonlySet<string> = new Set(["GB", "NL"]);

const bare = (label: string): PlaceForms => ({ at: `in ${label}`, of: `of ${label}` });

const withThe = (label: string, preposition: "in" | "on" = "in"): PlaceForms => ({
	at: `${preposition} the ${label}`,
	of: `of the ${label}`,
});

/** True for a place whose name takes "the" or "on the", and which. */
function articleOf(place: PlaceRef): "in" | "on" | null {
	if (place.kind === "country") return COUNTRY_ARTICLES.has(place.code) ? "in" : null;
	if (place.country === "GB" && place.kind === "region") {
		return GB_REGION_ARTICLES.has(place.code) ? "in" : null;
	}
	if (place.country === "GB" && place.kind === "department") {
		return GB_AREA_FORMS[place.code] ?? null;
	}
	if (place.country === "MT" && place.kind === "department" && MT_DISTRICTS[place.code]) {
		return "in";
	}
	return null;
}

/** The "in" and "of" forms of a place as an English page displays it (`label`). */
export function englishPlaceForms(label: string, place?: PlaceRef | null): PlaceForms {
	const preposition = place ? articleOf(place) : null;
	return preposition ? withThe(label, preposition) : bare(label);
}
