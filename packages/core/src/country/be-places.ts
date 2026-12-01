/**
 * Belgium's places with fixed names: its provinces and the Brussels-Capital Region (the market's
 * departments), the nineteen municipalities of Brussels and the nine of the German-speaking
 * Community. Plain data with no other import, so the web app's links can read the provinces' and
 * Brussels' official names in both languages (`~/lib/localized-slugs`) without the market's
 * adapter.
 */

/**
 * The provinces of Belgium and the Brussels-Capital Region, the market's departments, by their
 * code in Statbel's register of territorial units (NIS, `10000` Antwerpen … `90000` Namur, `04000`
 * the Brussels-Capital Region) and named as their province names itself, in its own language;
 * the Brussels-Capital Region in both of its. `geonames` is GeoNames' code of the same unit (its
 * ISO 3166-2 subdivision without `BE-`), which its places carry.
 */
export const BE_PROVINCES: Readonly<
	Record<string, { name: string; slug: string; geonames: string; language: "nl" | "fr" | "both" }>
> = {
	"10000": { name: "Antwerpen", slug: "antwerpen", geonames: "VAN", language: "nl" },
	"20001": { name: "Vlaams-Brabant", slug: "vlaams-brabant", geonames: "VBR", language: "nl" },
	"20002": { name: "Brabant wallon", slug: "brabant-wallon", geonames: "WBR", language: "fr" },
	"30000": { name: "West-Vlaanderen", slug: "west-vlaanderen", geonames: "VWV", language: "nl" },
	"40000": { name: "Oost-Vlaanderen", slug: "oost-vlaanderen", geonames: "VOV", language: "nl" },
	"50000": { name: "Hainaut", slug: "hainaut", geonames: "WHT", language: "fr" },
	"60000": { name: "Liège", slug: "liege", geonames: "WLG", language: "fr" },
	"70000": { name: "Limburg", slug: "limburg", geonames: "VLI", language: "nl" },
	"80000": { name: "Luxembourg", slug: "luxembourg", geonames: "WLX", language: "fr" },
	"90000": { name: "Namur", slug: "namur", geonames: "WNA", language: "fr" },
	"04000": {
		name: "Bruxelles-Capitale / Brussel-Hoofdstad",
		slug: "bruxelles-capitale-brussel-hoofdstad",
		geonames: "BRU",
		language: "both",
	},
};

/**
 * The official names of the provinces in Dutch and in French, by NIS code: every province is
 * named in both languages by the Constitution (art. 5, `Luik` / `Liège`, `Henegouwen` /
 * `Hainaut`), the Region by the Special Act on the Brussels institutions (`Brussel-Hoofdstad` /
 * `Bruxelles-Capitale`). Each language's pages name a province's URL in their own language
 * (`~/lib/localized-slugs` of the web app) and names the province in it (`localizedPlaceName`,
 * #280); the database keeps `BE_PROVINCES`' name.
 */
export const BE_PROVINCE_NAMES: Readonly<Record<string, { nl: string; fr: string }>> = {
	"10000": { nl: "Antwerpen", fr: "Anvers" },
	"20001": { nl: "Vlaams-Brabant", fr: "Brabant flamand" },
	"20002": { nl: "Waals-Brabant", fr: "Brabant wallon" },
	"30000": { nl: "West-Vlaanderen", fr: "Flandre occidentale" },
	"40000": { nl: "Oost-Vlaanderen", fr: "Flandre orientale" },
	"50000": { nl: "Henegouwen", fr: "Hainaut" },
	"60000": { nl: "Luik", fr: "Liège" },
	"70000": { nl: "Limburg", fr: "Limbourg" },
	"80000": { nl: "Luxemburg", fr: "Luxembourg" },
	"90000": { nl: "Namen", fr: "Namur" },
	"04000": { nl: "Brussel-Hoofdstad", fr: "Bruxelles-Capitale" },
};

/** A province's NIS code from GeoNames' code of it (`VAN` → `10000`), or null. */
export function beProvinceOfGeonames(code: string | null | undefined): string | null {
	const wanted = (code ?? "").trim().toUpperCase();
	return (
		Object.entries(BE_PROVINCES).find(([, province]) => province.geonames === wanted)?.[0] ?? null
	);
}

/**
 * The nineteen municipalities of the Brussels-Capital Region by their NIS code, under their two
 * official names, French first as most of their people speak it (`Ixelles / Elsene`); every other
 * Belgian municipality carries the name of its language area (GeoNames' name).
 */
export const BE_BRUSSELS_MUNICIPALITIES: Readonly<Record<string, string>> = {
	"21001": "Anderlecht",
	"21002": "Auderghem / Oudergem",
	"21003": "Berchem-Sainte-Agathe / Sint-Agatha-Berchem",
	"21004": "Bruxelles / Brussel",
	"21005": "Etterbeek",
	"21006": "Evere",
	"21007": "Forest / Vorst",
	"21008": "Ganshoren",
	"21009": "Ixelles / Elsene",
	"21010": "Jette",
	"21011": "Koekelberg",
	"21012": "Molenbeek-Saint-Jean / Sint-Jans-Molenbeek",
	"21013": "Saint-Gilles / Sint-Gillis",
	"21014": "Saint-Josse-ten-Noode / Sint-Joost-ten-Node",
	"21015": "Schaerbeek / Schaarbeek",
	"21016": "Uccle / Ukkel",
	"21017": "Watermael-Boitsfort / Watermaal-Bosvoorde",
	"21018": "Woluwe-Saint-Lambert / Sint-Lambrechts-Woluwe",
	"21019": "Woluwe-Saint-Pierre / Sint-Pieters-Woluwe",
};

/**
 * The nine municipalities of the German-speaking Community by their NIS code, under their German
 * name, the official one (GeoNames writes their French exonyms: `Amblève`, `La Calamine`).
 */
export const BE_GERMAN_MUNICIPALITIES: Readonly<Record<string, string>> = {
	"63001": "Amel",
	"63012": "Büllingen",
	"63013": "Bütgenbach",
	"63023": "Eupen",
	"63040": "Kelmis",
	"63048": "Lontzen",
	"63061": "Raeren",
	"63067": "Sankt Vith",
	"63087": "Burg-Reuland",
};

/**
 * The name a Belgian municipality's page carries: both official names in Brussels, the German one
 * in the German-speaking Community, else the name of its language area (`fallback`, GeoNames').
 */
export function beMunicipalityName(code: string, fallback: string): string {
	return BE_BRUSSELS_MUNICIPALITIES[code] ?? BE_GERMAN_MUNICIPALITIES[code] ?? fallback;
}
