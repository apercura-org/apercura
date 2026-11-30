import type { RegistrySource } from "./types";

/**
 * GeoNames (geonames.org), whose populated places and alternate names give the other names a
 * market's places are found by in the search: the localities inside a municipality (Visby,
 * Mölnlycke, Ivalo), exonyms (Famagusta) and names in Cyrillic letters (Нарва, Рига). Published
 * under CC BY 4.0 with the credit "GeoNames, geonames.org"; `etl:place-names` reads it. `licence`
 * and `licenceUrl` name the licence in the market's language, as its other sources do.
 */
export const geonamesSource = (licence: string, licenceUrl: string): RegistrySource => ({
	id: "geonames",
	name: "GeoNames: populated places and alternate names",
	publisher: "GeoNames (geonames.org)",
	url: "https://www.geonames.org/",
	licence,
	licenceUrl,
	attribution: "GeoNames, geonames.org (CC BY 4.0)",
	provides: ["places"],
});
