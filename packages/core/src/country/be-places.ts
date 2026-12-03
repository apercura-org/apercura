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

/**
 * The official names in Dutch and in French of the Belgian municipalities outside Brussels whose
 * two names differ, by NIS code, as Statbel's register of territorial units (REFNIS 2025) writes
 * them (`44021` Gent / Gand, `62063` Luik / Liège, `63001` Amel / Amblève). Each language's pages
 * name the municipality in their language (`localizedPlaceName`, #358); the database keeps its
 * one name (`beMunicipalityName`), and its URL slug stays that name's. Brussels' municipalities
 * are in `BE_BRUSSELS_MUNICIPALITIES`; every other municipality has one name in both.
 */
export const BE_MUNICIPALITY_NAMES: Readonly<Record<string, { nl: string; fr: string }>> = {
	"11002": { nl: "Antwerpen", fr: "Anvers" },
	"12021": { nl: "Lier", fr: "Lierre" },
	"12025": { nl: "Mechelen", fr: "Malines" },
	"13002": { nl: "Baarle-Hertog", fr: "Baerle-Duc" },
	"23009": { nl: "Bever", fr: "Biévène" },
	"23027": { nl: "Halle", fr: "Hal" },
	"23088": { nl: "Vilvoorde", fr: "Vilvorde" },
	"23101": { nl: "Sint-Genesius-Rode", fr: "Rhode-Saint-Genèse" },
	"24062": { nl: "Leuven", fr: "Louvain" },
	"24107": { nl: "Tienen", fr: "Tirlemont" },
	"24130": { nl: "Zoutleeuw", fr: "Léau" },
	"24134": { nl: "Scherpenheuvel-Zichem", fr: "Montaigu-Zichem" },
	"25005": { nl: "Bevekom", fr: "Beauvechain" },
	"25014": { nl: "Eigenbrakel", fr: "Braine-l'Alleud" },
	"25015": { nl: "Kasteelbrakel", fr: "Braine-le-Château" },
	"25031": { nl: "Genepien", fr: "Genappe" },
	"25037": { nl: "Graven", fr: "Grez-Doiceau" },
	"25044": { nl: "Itter", fr: "Ittre" },
	"25048": { nl: "Geldenaken", fr: "Jodoigne" },
	"25050": { nl: "Terhulpen", fr: "La Hulpe" },
	"25072": { nl: "Nijvel", fr: "Nivelles" },
	"25084": { nl: "Perwijs", fr: "Perwez" },
	"25105": { nl: "Tubeke", fr: "Tubize" },
	"25112": { nl: "Waver", fr: "Wavre" },
	"31005": { nl: "Brugge", fr: "Bruges" },
	"32003": { nl: "Diksmuide", fr: "Dixmude" },
	"33011": { nl: "Ieper", fr: "Ypres" },
	"33016": { nl: "Mesen", fr: "Messines" },
	"34022": { nl: "Kortrijk", fr: "Courtrai" },
	"34027": { nl: "Menen", fr: "Menin" },
	"34043": { nl: "Spiere-Helkijn", fr: "Espierres-Helchin" },
	"35013": { nl: "Oostende", fr: "Ostende" },
	"36015": { nl: "Roeselare", fr: "Roulers" },
	"38008": { nl: "De Panne", fr: "La Panne" },
	"38016": { nl: "Nieuwpoort", fr: "Nieuport" },
	"38025": { nl: "Veurne", fr: "Furnes" },
	"41002": { nl: "Aalst", fr: "Alost" },
	"41018": { nl: "Geraardsbergen", fr: "Grammont" },
	"42006": { nl: "Dendermonde", fr: "Termonde" },
	"44021": { nl: "Gent", fr: "Gand" },
	"45035": { nl: "Oudenaarde", fr: "Audenarde" },
	"45041": { nl: "Ronse", fr: "Renaix" },
	"46021": { nl: "Sint-Niklaas", fr: "Saint-Nicolas" },
	"46025": { nl: "Temse", fr: "Tamise" },
	"51004": { nl: "Aat", fr: "Ath" },
	"51017": { nl: "Elzele", fr: "Ellezelles" },
	"51019": { nl: "Vloesberg", fr: "Flobecq" },
	"51067": { nl: "Edingen", fr: "Enghien" },
	"51068": { nl: "Opzullik", fr: "Silly" },
	"51069": { nl: "Lessen", fr: "Lessines" },
	"53044": { nl: "Jurbeke", fr: "Jurbise" },
	"53053": { nl: "Bergen", fr: "Mons" },
	"55004": { nl: "'s Gravenbrakel", fr: "Braine-le-Comte" },
	"55040": { nl: "Zinnik", fr: "Soignies" },
	"57081": { nl: "Doornik", fr: "Tournai" },
	"57096": { nl: "Moeskroen", fr: "Mouscron" },
	"57097": { nl: "Komen-Waasten", fr: "Comines-Warneton" },
	"61031": { nl: "Hoei", fr: "Huy" },
	"62011": { nl: "Bitsingen", fr: "Bassenge" },
	"62063": { nl: "Luik", fr: "Liège" },
	"62108": { nl: "Wezet", fr: "Visé" },
	"63001": { nl: "Amel", fr: "Amblève" },
	"63012": { nl: "Büllingen", fr: "Bullange" },
	"63013": { nl: "Bütgenbach", fr: "Butgenbach" },
	"63040": { nl: "Kelmis", fr: "La Calamine" },
	"63046": { nl: "Limburg", fr: "Limbourg" },
	"63067": { nl: "Sankt Vith", fr: "Saint-Vith" },
	"63080": { nl: "Weismes", fr: "Waimes" },
	"64034": { nl: "Hannuit", fr: "Hannut" },
	"64047": { nl: "Lijsem", fr: "Lincent" },
	"64056": { nl: "Oerle", fr: "Oreye" },
	"64074": { nl: "Borgworm", fr: "Waremme" },
	"71024": { nl: "Herk-de-Stad", fr: "Herck-la-Ville" },
	"71034": { nl: "Leopoldsburg", fr: "Bourg-Léopold" },
	"71053": { nl: "Sint-Truiden", fr: "Saint-Trond" },
	"73109": { nl: "Voeren", fr: "Fourons" },
	"73111": { nl: "Tongeren-Borgloon", fr: "Tongres-Looz" },
	"81001": { nl: "Aarlen", fr: "Arlon" },
	"82039": { nl: "Bastenaken", fr: "Bastogne" },
	"92094": { nl: "Namen", fr: "Namur" },
};
