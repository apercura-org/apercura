import { parseSearchQuery } from "@apercura/core";
import { describe, expect, it, vi } from "vitest";
import { type Locale, type MarketCountry, marketOf } from "~/i18n/locales";
import { listingLabel } from "~/lib/listing-index";
import type { PlaceSuggestion } from "./queries/search";
import { searchRedirect } from "./search-redirect";

/*
 * A small directory: the places of each market a search may name, the listing pages that exist
 * there (`listing@place`) and in their departments (`listing@department slug`), and the
 * market-wide hubs. "Springfield" is in France and the UK, "Exampleton" too.
 */
const place = (
	id: number,
	name: string,
	slug: string,
	departmentSlug: string,
	code = String(id),
): PlaceSuggestion => ({
	id,
	kind: "commune",
	code,
	name,
	slug,
	departmentCode: null,
	departmentName: null,
	departmentSlug,
	regionCode: null,
	alias: null,
	population: null,
});

/** A place with its population, as France's, Germany's, Spain's and Ireland's places carry. */
const populated = (population: number, ...args: Parameters<typeof place>): PlaceSuggestion => ({
	...place(...args),
	population,
});

/*
 * Homonyms across markets: Bergen (Norway's city, a German Gemeinde), Bergheim (a French commune
 * of 2,000, a German town of 62,000), Baden (an Austrian and a Swiss town).
 */
const PLACES: Record<MarketCountry, PlaceSuggestion[]> = {
	FR: [
		populated(2_200_000, 1, "Paris", "paris", "75-paris"),
		populated(2_000, 2, "Springfield", "springfield", "01-ain"),
		populated(2_000, 3, "Bergheim", "bergheim", "68-haut-rhin"),
		populated(900, 4, "Exampleton", "exampleton", "02-aisne"),
		populated(700, 5, "Sampleville", "sampleville", "02-aisne"),
	],
	AT: [
		place(10, "Wien", "wien", "wien"),
		place(11, "Salzburg", "salzburg", "salzburg"),
		place(12, "Baden", "baden", "baden"),
	],
	GB: [
		place(20, "Bristol", "bristol", "bristol-city-of"),
		place(21, "Springfield", "springfield", "essex"),
		place(22, "Newport", "newport", "newport"),
		place(23, "Newport", "newport-2", "isle-of-wight"),
		place(24, "Exampleton", "exampleton", "kent"),
	],
	CZ: [place(30, "Brno", "brno", "brno-mesto"), place(31, "Praha", "praha", "praha")],
	ES: [
		{ ...place(40, "Madrid", "madrid", "madrid", "28079"), departmentCode: "28" },
		{ ...place(41, "València", "valencia", "valencia", "46250"), departmentCode: "46" },
	],
	IT: [
		place(40, "Roma", "roma", "roma"),
		place(41, "Milano", "milano", "milano"),
		place(42, "Napoli", "napoli", "napoli"),
	],
	DE: [
		place(50, "Berlin", "berlin", "berlin", "11000000"),
		place(51, "Unterhaching", "unterhaching", "landkreis-muenchen", "09184148"),
		populated(13_000, 52, "Bergen", "bergen", "landkreis-celle", "03351004"),
		populated(62_000, 53, "Bergheim", "bergheim", "rhein-erft-kreis", "05362008"),
	],
	CH: [
		place(50, "Genève", "geneve", "canton-de-geneve"),
		place(51, "Zürich", "zuerich", "bezirk-zuerich"),
		place(52, "Basel", "basel", "kanton-basel-stadt"),
		place(53, "Lugano", "lugano", "distretto-di-lugano"),
		place(54, "Baden", "baden", "bezirk-baden"),
		place(55, "Uster", "uster", "bezirk-uster"),
	],
	EE: [
		place(60, "Tartu linn", "tartu-linn", "tartu-linn", "8151"),
		place(61, "Tallinn", "tallinn", "tallinn", "0784"),
	],
	PL: [
		place(60, "Kraków", "krakow", "krakow", "1261011"),
		place(61, "Skawina", "skawina", "powiat-krakowski", "1206113"),
	],
	NO: [
		place(70, "Bergen", "bergen", "vestland", "4601"),
		place(71, "Tromsø", "tromso", "troms", "5501"),
	],
	IE: [
		place(60, "Dublin", "dublin", "dublin"),
		place(61, "Cork", "cork", "cork"),
		place(62, "An Spidéal", "an-spideal", "galway"),
	],
	FI: [
		place(70, "Tampere", "tampere", "pirkanmaan-hyvinvointialue", "837"),
		place(71, "Helsinki", "helsinki", "helsinki", "091"),
	],
	LT: [
		place(60, "Vilnius", "vilnius", "vilniaus-miesto-savivaldybe", "31003"),
		place(61, "Kaunas", "kaunas", "kauno-miesto-savivaldybe", "17507"),
		place(62, "Klaipėda", "klaipeda", "klaipedos-miesto-savivaldybe", "18067"),
	],
	SI: [
		place(60, "Ljubljana", "ljubljana", "osrednjeslovenska"),
		place(61, "Maribor", "maribor", "podravska"),
	],
	HR: [
		place(95, "Split", "split", "splitsko-dalmatinska"),
		place(96, "Rijeka", "rijeka", "primorsko-goranska"),
	],
	CY: [
		place(80, "Λεμεσός", "lemesos", "eparchia-lemesou", "5000"),
		place(81, "Στρόβολος", "strovolos", "eparchia-lefkosias", "1012"),
		place(82, "Λευκωσία", "lefkosia", "eparchia-lefkosias", "1000"),
		place(83, "Λάρνακα", "larnaka", "eparchia-larnakas", "4000"),
	],
	LV: [
		place(60, "Rīga", "riga", "riga", "0001000"),
		place(61, "Sigulda", "sigulda", "siguldas-novads", "0048200"),
	],
	SE: [
		place(80, "Stockholm", "stockholm", "stockholms-lan", "0180"),
		place(81, "Göteborg", "goteborg", "vastra-gotalands-lan", "1480"),
		place(82, "Malmö", "malmo", "skane-lan", "1280"),
	],
	MT: [
		place(80, "Valletta", "valletta", "southern-harbour", "01101"),
		place(81, "Sliema", "sliema", "northern-harbour", "01259"),
		place(82, "San Ġiljan", "san-giljan", "northern-harbour", "01252"),
		{
			...place(83, "Gozo and Comino District", "gozo-and-comino", "gozo-and-comino", "026"),
			kind: "department",
		},
	],
	NL: [
		populated(931_298, 90, "Amsterdam", "amsterdam", "noord-holland", "0363"),
		populated(566_221, 91, "’s-Gravenhage", "s-gravenhage", "zuid-holland", "0518"),
		populated(374_238, 92, "Utrecht", "utrecht", "utrecht", "0344"),
	],
	// Belgium's municipalities: Brussels' carry both their names, found by either (place names).
	BE: [
		populated(262_219, 100, "Gent", "gent", "oost-vlaanderen", "44021"),
		populated(197_327, 101, "Liège", "liege", "liege", "62063"),
		populated(
			181_726,
			102,
			"Bruxelles / Brussel",
			"bruxelles-brussel",
			"bruxelles-capitale-brussel-hoofdstad",
			"21004",
		),
	],
	DK: [populated(62_000, 110, "Viborg", "viborg", "midtjylland", "791")],
	// Slovakia's municipalities, in the districts of the regions covered.
	SK: [populated(78_484, 110, "Banská Bystrica", "banska-bystrica", "banska-bystrica", "508438")],
	IS: [populated(19_000, 120, "Akureyri", "akureyri", "nordurland-eystra", "6000")],
};

const LANDINGS = new Set([
	"chirurgien-dentiste@Paris",
	"chirurgien-dentiste@Springfield",
	"dental-practices@Bristol",
	"dental-practices@Springfield",
	"dental-practices@Exampleton",
	"gp-practices@Bristol",
	"zahnaerzte@Salzburg",
	"allgemeinmedizin@Wien",
	"zubni-lekar@Brno",
	"zubni-lekar@Praha",
	"dentistas@Madrid",
	"centros-de-salud@Madrid",
	"hospitales@Madrid",
	"farmacias@Madrid",
	"farmacie@Roma",
	"ospedali@Roma",
	"farmacie@Milano",
	"krankenhaeuser@Berlin",
	"apotheken@Berlin",
	"krankenhaeuser@Unterhaching",
	"apotheke@Genève",
	"spital@Genève",
	"spital@Zürich",
	"spital@Lugano",
	"perearstikeskused@Tartu linn",
	"apteegid@Tartu linn",
	"haiglad@Tallinn",
	"szpitale@Kraków",
	"stomatologia@Skawina",
	"tannklinikker@Bergen",
	"sykehus@Bergen",
	"spital@Baden",
	"apotek@Tromsø",
	"pharmacy@Cork",
	"pharmacy@Dublin",
	"hospitals@Dublin",
	"nursing-homes@Cork",
	"hammashoitolat@Tampere",
	"terveysasemat@Tampere",
	"odontologijos-klinikos@Vilnius",
	"ligonines@Vilnius",
	"seimos-medicina@Kaunas",
	"zobozdravnik@Ljubljana",
	"druzinski-zdravnik@Ljubljana",
	"druzinski-zdravnik@Maribor",
	"dentalna-medicina@Split",
	"obiteljska-medicina@Rijeka",
	"farmakeia@Λεμεσός",
	"farmakeia@Στρόβολος",
	"kentra-ygeias@Στρόβολος",
	"farmakeia@Λευκωσία",
	"nosokomeia@Λάρνακα",
	"aptiekas@Rīga",
	"gimenes-arstu-prakses@Rīga",
	"slimnicas@Sigulda",
	"apoteken@Stockholm",
	"apoteken@Malmö",
	"vardcentraler@Göteborg",
	"community-pharmacies@Valletta",
	"community-pharmacies@Sliema",
	"woonzorgcentra@Gent",
	"woonzorgcentra@Liège",
	"ziekenhuizen@Gent",
]);

/*
 * Department pages, for the places with none of their own. Limassol's hospital is in Kato
 * Polemidia, on the district's page only (#197).
 */
const DEPARTMENT_LANDINGS = new Set([
	"nosokomeia@eparchia-lemesou",
	"farmakeia@eparchia-lemesou",
	"spital@bezirk-uster",
	"chirurgien-dentiste@02-aisne",
]);

const HUBS = new Set([
	"chirurgien-dentiste:fr",
	"dental-practices:gb",
	"krankenhaeuser:de",
	"pharmacy:ie",
	"community-pharmacies:mt",
]);

/** The places a name names: their own name, or one of a bilingual name's two (`Bruxelles / Brussel`). */
const named = (country: MarketCountry, where: string) =>
	PLACES[country].filter((candidate) =>
		[candidate.name, ...candidate.name.split(" / ")].some(
			(name) => name.toLowerCase() === where.toLowerCase(),
		),
	);

/** The places of some postcodes, by market: `75008` and `33100` are French postcodes too. */
const POSTCODES: Partial<Record<MarketCountry, Record<string, string>>> = {
	FR: { "75008": "Paris", "33100": "Paris", "01100": "Paris" },
	FI: { "33100": "Tampere" },
	BE: { "9000": "Gent", "4000": "Liège" },
};

/** The postcodes with a point (`directory.postcodes`, #366), by market. */
const POINTS: Partial<Record<MarketCountry, ReadonlySet<string>>> = {
	DE: new Set(["20144"]),
	SI: new Set(["1000"]),
	GB: new Set(["SW1A 1AA"]),
};

vi.mock("./queries/postcodes", () => ({
	postcodePoint: async (country: MarketCountry, typed: string) =>
		POINTS[country]?.has(typed) ? { code: typed, place: null, town: null, lat: 50, lon: 10 } : null,
}));

/** The markets the lookup across markets was asked about, by search (`acrossCalls`). */
const acrossCalls: { countries: readonly MarketCountry[]; where: string }[] = [];

vi.mock("./queries/search", () => ({
	matchPlaces: async ({
		country,
		where,
		postcode,
	}: {
		country: MarketCountry;
		where: string;
		postcode?: string;
	}) => {
		if (!postcode) return named(country, where);
		const name = POSTCODES[country]?.[postcode];
		return name ? named(country, name) : [];
	},
	matchPlacesAcross: async (countries: readonly MarketCountry[], where: string) => {
		acrossCalls.push({ countries, where });
		return new Map(
			countries
				.map((country) => [country, named(country, where)] as const)
				.filter(([, places]) => places.length > 0),
		);
	},
	landingTarget: async (listingSlug: string, target: PlaceSuggestion) =>
		LANDINGS.has(`${listingSlug}@${target.name}`)
			? { listingSlug, deptSlug: target.departmentSlug, communeSlug: target.slug }
			: null,
	departmentLandingTarget: async (listingSlug: string, target: PlaceSuggestion) =>
		DEPARTMENT_LANDINGS.has(`${listingSlug}@${target.departmentSlug}`)
			? { listingSlug, deptSlug: target.departmentSlug }
			: null,
	listingHubExists: async (listingSlug: string, country: string) =>
		HUBS.has(`${listingSlug}:${country.toLowerCase()}`),
	placeSiteCounts: async () => new Map(),
	practitionerSlugByRpps: async () => null,
}));

const search = (
	locale: Locale,
	params: { quoi?: string; ou?: string; pres?: string; nouveaux?: string },
	options: { page?: number; chosen?: MarketCountry } = {},
) =>
	searchRedirect(
		// As the proxy and the page read it: a postcode in the format of the market searched only.
		parseSearchQuery(params, options.chosen ?? marketOf(locale)),
		options.page ?? 1,
		locale,
		options.chosen ?? null,
	);

const listing = (locale: Locale, specialite: string, dept: string, commune: string) => ({
	href: {
		pathname: "/[specialite]/[dept]/[[...rest]]",
		params: { specialite, dept, rest: [commune] },
	},
	locale,
});

const searchPage = (locale: Locale, query: Record<string, string>) => ({
	href: { pathname: "/recherche", query },
	locale,
});

describe("a search for a place of Latvia", () => {
	it("moves to Latvia's listing from any market, in Latvian", async () => {
		expect(await search("fr", { quoi: "pharmacie", ou: "Rīga" })).toEqual(
			listing("lv-LV", "aptiekas", "riga", "riga"),
		);
		expect(await search("en-GB", { quoi: "GP", ou: "Riga" })).toEqual(
			listing("lv-LV", "gimenes-arstu-prakses", "riga", "riga"),
		);
		expect(await search("de-DE", { quoi: "Krankenhaus", ou: "Sigulda" })).toEqual(
			listing("lv-LV", "slimnicas", "siguldas-novads", "sigulda"),
		);
	});

	it("keeps a Latvian search in Latvia", async () => {
		expect(await search("lv-LV", { quoi: "ģimenes ārsts", ou: "Rīga" })).toEqual(
			listing("lv-LV", "gimenes-arstu-prakses", "riga", "riga"),
		);
	});
});

describe("a local postcode (#219)", () => {
	it("is searched in the market of the page, never in France where it is a postcode too", async () => {
		acrossCalls.length = 0;
		expect(await search("fi-FI", { quoi: "hammaslääkäri", ou: "33100" })).toEqual(
			listing("fi-FI", "hammashoitolat", "pirkanmaan-hyvinvointialue", "tampere"),
		);
		// No Swedish or Lithuanian place has it here: their own search says so.
		expect(await search("sv-SE", { quoi: "apotek", ou: "75008" })).toBeNull();
		expect(await search("lt-LT", { quoi: "odontologas", ou: "01100" })).toBeNull();
		// Figures that are no postcode of the market: never looked up elsewhere either.
		expect(await search("nb-NO", { ou: "75008" })).toBeNull();
		expect(acrossCalls).toEqual([]);
		// France's own postcodes stay French.
		expect(await search("fr", { quoi: "dentiste", ou: "75008" })).toEqual({
			href: { pathname: "/[specialite]/[dept]/[[...rest]]", params: expect.anything() },
			locale: "fr",
		});
	});

	it("with a point, is searched around it, never sent to a place's listing page (#366)", async () => {
		acrossCalls.length = 0;
		// The page's own search lists what is nearest the postcode, of the kind asked.
		expect(await search("de-DE", { quoi: "Krankenhaus", ou: "20144" })).toBeNull();
		expect(await search("de-DE", { ou: "20144 Hamburg" })).toBeNull();
		expect(await search("en-GB", { quoi: "dentist", ou: "sw1a1aa" })).toBeNull();
		expect(await search("sl-SI", { ou: "1000" })).toBeNull();
		// Another market chosen in the form: its own search, in its language.
		expect(await search("fr", { quoi: "", ou: "20144" }, { chosen: "DE" })).toEqual(
			searchPage("de-DE", { ou: "20144" }),
		);
		expect(acrossCalls).toEqual([]);
		// Without a point (before the first load), a postcode leads where it led before.
		expect(await search("fr", { quoi: "dentiste", ou: "75008" })).toEqual({
			href: { pathname: "/[specialite]/[dept]/[[...rest]]", params: expect.anything() },
			locale: "fr",
		});
	});

	it("looks a Cyrillic name up in the other markets' other names, and stays when none has it", async () => {
		acrossCalls.length = 0;
		// Нарва and Рига are found by their other names (`directory.place_names`, #221): one
		// indexed lookup across the other markets when the market searched has none.
		expect(await search("et-EE", { quoi: "стоматолог", ou: "Нарва" })).toBeNull();
		expect(await search("lv-LV", { quoi: "аптека", ou: "Рига" })).toBeNull();
		expect(acrossCalls.map((call) => call.countries.includes("EE"))).toEqual([false, true]);
		expect(acrossCalls[1]?.countries).not.toContain("LV");
	});

	it("never looks a text in a script no place name reads up", async () => {
		acrossCalls.length = 0;
		expect(await search("et-EE", { quoi: "hambaarst", ou: "ナルヴァ" })).toBeNull();
		expect(acrossCalls).toEqual([]);
	});

	it("looks a name the market does not know up in the other markets at once", async () => {
		acrossCalls.length = 0;
		// Sigulda: no main city of Europe (`@apercura/core/geo`), so nothing tells its market first.
		await search("fr", { quoi: "dentiste", ou: "Sigulda" });
		expect(acrossCalls).toHaveLength(1);
		expect(acrossCalls[0]?.countries).not.toContain("FR");
	});
});

describe("a search for a place of another market", () => {
	it("moves to that market's listing, the profession carried over", async () => {
		expect(await search("fr", { quoi: "dentiste", ou: "Bristol" })).toEqual(
			listing("en-GB", "dental-practices", "bristol-city-of", "bristol"),
		);
		expect(await search("fr", { quoi: "dentiste", ou: "Praha" })).toEqual(
			listing("cs-CZ", "zubni-lekar", "praha", "praha"),
		);
		expect(await search("fr", { quoi: "médecin généraliste", ou: "Wien" })).toEqual(
			listing("de-AT", "allgemeinmedizin", "wien", "wien"),
		);
		expect(await search("en-GB", { quoi: "GP", ou: "Wien" })).toEqual(
			listing("de-AT", "allgemeinmedizin", "wien", "wien"),
		);
	});

	it("moves to Spain's listing from any market, in Spanish", async () => {
		expect(await search("fr", { quoi: "dentiste", ou: "Madrid" })).toEqual(
			listing("es-ES", "dentistas", "madrid", "madrid"),
		);
		expect(await search("cs-CZ", { quoi: "zubař", ou: "Madrid" })).toEqual(
			listing("es-ES", "dentistas", "madrid", "madrid"),
		);
		expect(await search("en-GB", { quoi: "GP", ou: "Madrid" })).toEqual(
			listing("es-ES", "centros-de-salud", "madrid", "madrid"),
		);
		// France in Spanish moves to Spain in Spanish, and back.
		expect(await search("es", { quoi: "farmacia", ou: "Madrid" })).toEqual(
			listing("es-ES", "farmacias", "madrid", "madrid"),
		);
		expect(await search("es-ES", { quoi: "dentista", ou: "Paris" })).toEqual(
			listing("es", "chirurgien-dentiste", "75-paris", "paris"),
		);
		// Spain lists no such listing in València: its search, in its own words.
		expect(await search("fr", { quoi: "dentiste", ou: "València" })).toEqual(
			searchPage("es-ES", { quoi: listingLabel("dentistas", "es-ES") ?? "", ou: "València" }),
		);
	});

	it("moves to Italy's listing from any market, under the city's Italian name", async () => {
		expect(await search("fr", { quoi: "pharmacie", ou: "Rome" })).toEqual(
			listing("it-IT", "farmacie", "roma", "roma"),
		);
		expect(await search("fr", { quoi: "pharmacie", ou: "Roma" })).toEqual(
			listing("it-IT", "farmacie", "roma", "roma"),
		);
		expect(await search("en-GB", { quoi: "pharmacy", ou: "Milan" })).toEqual(
			listing("it-IT", "farmacie", "milano", "milano"),
		);
		expect(await search("fr", { quoi: "hôpital", ou: "Rome" })).toEqual(
			listing("it-IT", "ospedali", "roma", "roma"),
		);
		expect(await search("cs-CZ", { quoi: "lékárna", ou: "Řím" })).toEqual(
			listing("it-IT", "farmacie", "roma", "roma"),
		);
		// France in Italian moves to Italy in Italian.
		expect(await search("it", { quoi: "farmacia", ou: "Roma" })).toEqual(
			listing("it-IT", "farmacie", "roma", "roma"),
		);
		// No listing page fits: Italy's search, the place under its own name.
		expect(await search("fr", { ou: "Rome" })).toEqual(searchPage("it-IT", { ou: "Roma" }));
		expect(await search("fr", { quoi: "pharmacie", ou: "Naples" })).toEqual(
			searchPage("it-IT", { quoi: listingLabel("farmacie", "it-IT") ?? "", ou: "Napoli" }),
		);
		// An Italian city the places do not know: Italy's search says so, never "not covered".
		expect(await search("fr", { quoi: "pharmacie", ou: "Turin" })).toEqual(
			searchPage("it-IT", { quoi: listingLabel("farmacie", "it-IT") ?? "", ou: "Turin" }),
		);
		expect(await search("it-IT", { quoi: "farmacia", ou: "Torino" })).toBeNull();
	});

	it("moves to Germany's listing, in German, for the care it lists", async () => {
		expect(await search("fr", { quoi: "hôpital", ou: "Berlin" })).toEqual(
			listing("de-DE", "krankenhaeuser", "berlin", "berlin"),
		);
		expect(await search("es-ES", { quoi: "hospital", ou: "Berlin" })).toEqual(
			listing("de-DE", "krankenhaeuser", "berlin", "berlin"),
		);
		expect(await search("en-GB", { quoi: "pharmacy", ou: "Berlin" })).toEqual(
			listing("de-DE", "apotheken", "berlin", "berlin"),
		);
		expect(await search("de-DE", { quoi: "Krankenhaus", ou: "Unterhaching" })).toEqual(
			listing("de-DE", "krankenhaeuser", "landkreis-muenchen", "unterhaching"),
		);
		// France in German (`/fr-de`) moves to Germany, and Germany to France in German.
		expect(await search("de", { quoi: "Klinik", ou: "Berlin" })).toEqual(
			listing("de-DE", "krankenhaeuser", "berlin", "berlin"),
		);
		expect(await search("de-DE", { quoi: "Zahnarzt", ou: "Paris" })).toEqual(
			listing("de", "chirurgien-dentiste", "75-paris", "paris"),
		);
		// Germany lists the practices OpenStreetMap maps (#376), never a practitioner: the kind in
		// German, searched where no listing page of it is known.
		expect(await search("fr", { quoi: "dentiste", ou: "Berlin" })).toEqual(
			searchPage("de-DE", { quoi: "Zahnarztpraxen", ou: "Berlin" }),
		);
		expect(await search("fr", { quoi: "sage-femme", ou: "Berlin" })).toEqual(
			searchPage("de-DE", { ou: "Berlin" }),
		);
	});
	it("moves to Estonia's listing, in Estonian, for the care it lists", async () => {
		expect(await search("fr", { quoi: "pharmacie", ou: "Tartu linn" })).toEqual(
			listing("et-EE", "apteegid", "tartu-linn", "tartu-linn"),
		);
		expect(await search("en-GB", { quoi: "family doctor", ou: "Tartu linn" })).toEqual(
			listing("et-EE", "perearstikeskused", "tartu-linn", "tartu-linn"),
		);
		// A city typed in another language is looked up under its own name ("Tallin" → Tallinn).
		expect(await search("fr", { quoi: "hôpital", ou: "Tallin" })).toEqual(
			listing("et-EE", "haiglad", "tallinn", "tallinn"),
		);
		expect(await search("et-EE", { quoi: "haigla", ou: "Tallinn" })).toEqual(
			listing("et-EE", "haiglad", "tallinn", "tallinn"),
		);
		// "Estonie" moves to Estonia's home.
		expect(await search("fr", { ou: "Estonie" })).toEqual({ href: "/", locale: "et-EE" });
	});
	it("moves to Norway's listing, in Norwegian, for the care it lists", async () => {
		expect(await search("fr", { quoi: "dentiste", ou: "Bergen" })).toEqual(
			listing("nb-NO", "tannklinikker", "vestland", "bergen"),
		);
		expect(await search("de-DE", { quoi: "Krankenhaus", ou: "Bergen" })).toEqual(
			listing("nb-NO", "sykehus", "vestland", "bergen"),
		);
		// A city typed without its Norwegian letter is looked up under its own name.
		expect(await search("en-GB", { quoi: "pharmacy", ou: "Tromso" })).toEqual(
			listing("nb-NO", "apotek", "troms", "tromso"),
		);
		expect(await search("nb-NO", { quoi: "tannlege", ou: "Bergen" })).toEqual(
			listing("nb-NO", "tannklinikker", "vestland", "bergen"),
		);
		// "Norvège" moves to Norway's home.
		expect(await search("fr", { ou: "Norvège" })).toEqual({ href: "/", locale: "nb-NO" });
	});
	it("moves to Cyprus's listing, in Greek, for the care it lists", async () => {
		expect(await search("fr", { quoi: "pharmacie", ou: "Limassol" })).toEqual(
			listing("el-CY", "farmakeia", "eparchia-lemesou", "lemesos"),
		);
		// Limassol lists no hospital of its own: Cyprus's search says so (#347).
		expect(await search("en-GB", { quoi: "hospital", ou: "Limassol" })).toEqual(
			searchPage("el-CY", { quoi: listingLabel("nosokomeia", "el-CY") ?? "", ou: "Λεμεσός" }),
		);
		expect(await search("el-CY", { quoi: "φαρμακείο", ou: "Στρόβολος" })).toEqual(
			listing("el-CY", "farmakeia", "eparchia-lefkosias", "strovolos"),
		);
		expect(await search("el-CY", { quoi: "κέντρο υγείας", ou: "Στρόβολος" })).toEqual(
			listing("el-CY", "kentra-ygeias", "eparchia-lefkosias", "strovolos"),
		);
		// The main cities by their exonyms, straight to their listing.
		expect(await search("fr", { quoi: "pharmacie", ou: "Nicosie" })).toEqual(
			listing("el-CY", "farmakeia", "eparchia-lefkosias", "lefkosia"),
		);
		expect(await search("en-GB", { quoi: "pharmacy", ou: "Nicosia" })).toEqual(
			listing("el-CY", "farmakeia", "eparchia-lefkosias", "lefkosia"),
		);
		expect(await search("en-GB", { quoi: "hospital", ou: "Larnaca" })).toEqual(
			listing("el-CY", "nosokomeia", "eparchia-larnakas", "larnaka"),
		);
		expect(await search("el-CY", { quoi: "φαρμακείο", ou: "Λευκωσία" })).toEqual(
			listing("el-CY", "farmakeia", "eparchia-lefkosias", "lefkosia"),
		);
		// "Chypre" and "Κύπρος" move to Cyprus's home.
		expect(await search("fr", { ou: "Chypre" })).toEqual({ href: "/", locale: "el-CY" });
		expect(await search("de-DE", { ou: "Κύπρος" })).toEqual({ href: "/", locale: "el-CY" });
	});
	it("moves to Switzerland's listing in the visitor's language, the city under its own name", async () => {
		// A French reader lands on Switzerland in French, an Italian one in Italian, the others
		// on its German pages.
		expect(await search("fr", { quoi: "pharmacie", ou: "Genève" })).toEqual(
			listing("fr-CH", "apotheke", "canton-de-geneve", "geneve"),
		);
		expect(await search("fr", { quoi: "pharmacie", ou: "Genf" })).toEqual(
			listing("fr-CH", "apotheke", "canton-de-geneve", "geneve"),
		);
		expect(await search("en-GB", { quoi: "hospital", ou: "Zurich" })).toEqual(
			listing("de-CH", "spital", "bezirk-zuerich", "zuerich"),
		);
		expect(await search("it-IT", { quoi: "ospedale", ou: "Zurigo" })).toEqual(
			listing("it-CH", "spital", "bezirk-zuerich", "zuerich"),
		);
		expect(await search("it", { quoi: "ospedale", ou: "Lugano" })).toEqual(
			listing("it-CH", "spital", "distretto-di-lugano", "lugano"),
		);
		expect(await search("fr", { quoi: "hôpital", ou: "Ginevra" })).toEqual(
			listing("fr-CH", "spital", "canton-de-geneve", "geneve"),
		);
		// From Switzerland in French, France stays France in French.
		expect(await search("fr-CH", { quoi: "dentiste", ou: "Paris" })).toEqual(
			listing("fr", "chirurgien-dentiste", "75-paris", "paris"),
		);
		// No listing page fits: Switzerland's search, the place under its own name.
		expect(await search("fr", { quoi: "hôpital", ou: "Bâle" })).toEqual(
			searchPage("fr-CH", { quoi: listingLabel("spital", "fr-CH") ?? "", ou: "Basel" }),
		);
		// A doctor is not listed in Switzerland: its search, without the care it does not list.
		expect(await search("fr", { quoi: "médecin", ou: "Genève" })).toEqual(
			searchPage("fr-CH", { ou: "Genève" }),
		);
		// A Swiss city the places do not know: Switzerland's search says so, never "not covered".
		expect(await search("fr", { quoi: "pharmacie", ou: "Lausanne" })).toEqual(
			searchPage("fr-CH", { quoi: listingLabel("apotheke", "fr-CH") ?? "", ou: "Lausanne" }),
		);
		expect(await search("en-GB", { ou: "Bern" })).toEqual(searchPage("de-CH", { ou: "Bern" }));
		expect(await search("fr-CH", { quoi: "pharmacie", ou: "Lausanne" })).toBeNull();
		expect(await search("de-CH", { quoi: "Apotheke", ou: "Zürich" })).toBeNull();
	});

	it("moves to a market's hospitals from a market that lists none, in its words", async () => {
		// "hôpital" (France's hospitals since #323) reaches Poland's and Spain's by kind of care.
		expect(await search("fr", { quoi: "hôpital", ou: "Kraków" })).toEqual(
			listing("pl-PL", "szpitale", "krakow", "krakow"),
		);
		expect(await search("fr", { quoi: "hôpital", ou: "Madrid" })).toEqual(
			listing("es-ES", "hospitales", "madrid", "madrid"),
		);
		expect(await search("cs-CZ", { quoi: "nemocnice", ou: "Kraków" })).toEqual(
			listing("pl-PL", "szpitale", "krakow", "krakow"),
		);
		// Austria lists no hospital: its search, without the care it does not list.
		expect(await search("fr", { quoi: "hôpital", ou: "Wien" })).toEqual(
			searchPage("de-AT", { ou: "Wien" }),
		);
		expect(await search("en-GB", { quoi: "hospital", ou: "Wien" })).toEqual(
			searchPage("de-AT", { ou: "Wien" }),
		);
	});

	it("moves to Lithuania's listing, in Lithuanian, for the care it lists", async () => {
		expect(await search("fr", { quoi: "dentiste", ou: "Vilnius" })).toEqual(
			listing("lt-LT", "odontologijos-klinikos", "vilniaus-miesto-savivaldybe", "vilnius"),
		);
		expect(await search("en-GB", { quoi: "hospital", ou: "Vilnius" })).toEqual(
			listing("lt-LT", "ligonines", "vilniaus-miesto-savivaldybe", "vilnius"),
		);
		expect(await search("de-DE", { quoi: "Hausarzt", ou: "Kaunas" })).toEqual(
			listing("lt-LT", "seimos-medicina", "kauno-miesto-savivaldybe", "kaunas"),
		);
		expect(await search("lt-LT", { quoi: "odontologas", ou: "Vilnius" })).toEqual(
			listing("lt-LT", "odontologijos-klinikos", "vilniaus-miesto-savivaldybe", "vilnius"),
		);
		// From Lithuania, France stays France in French.
		expect(await search("lt-LT", { quoi: "odontologas", ou: "Paris" })).toEqual(
			listing("fr", "chirurgien-dentiste", "75-paris", "paris"),
		);
		// Lithuania lists no pharmacy: its search, without the care it does not list.
		expect(await search("fr", { quoi: "pharmacie", ou: "Klaipėda" })).toEqual(
			searchPage("lt-LT", { ou: "Klaipėda" }),
		);
		// A Lithuanian city the places do not know: Lithuania's search says so, never "not covered".
		expect(await search("fr", { ou: "Šiauliai" })).toEqual(searchPage("lt-LT", { ou: "Šiauliai" }));
		expect(await search("lt-LT", { quoi: "odontologas", ou: "Kaunas" })).toBeNull();
	});

	it("reads the words of the market searched too", async () => {
		expect(await search("fr", { quoi: "zubař", ou: "Brno" })).toEqual(
			listing("cs-CZ", "zubni-lekar", "brno-mesto", "brno"),
		);
		expect(await search("en-GB", { quoi: "Zahnarzt", ou: "Salzburg" })).toEqual(
			listing("de-AT", "zahnaerzte", "salzburg", "salzburg"),
		);
		// Poland: a French or Polish word for a dentist, in a Polish gmina.
		expect(await search("fr", { quoi: "dentiste", ou: "Skawina" })).toEqual(
			listing("pl-PL", "stomatologia", "powiat-krakowski", "skawina"),
		);
		expect(await search("en-GB", { quoi: "dentysta", ou: "Skawina" })).toEqual(
			listing("pl-PL", "stomatologia", "powiat-krakowski", "skawina"),
		);
		// Finland: a French or Finnish word, in a Finnish municipality of its wellbeing services county.
		expect(await search("fr", { quoi: "dentiste", ou: "Tampere" })).toEqual(
			listing("fi-FI", "hammashoitolat", "pirkanmaan-hyvinvointialue", "tampere"),
		);
		expect(await search("en-GB", { quoi: "terveyskeskus", ou: "Tampere" })).toEqual(
			listing("fi-FI", "terveysasemat", "pirkanmaan-hyvinvointialue", "tampere"),
		);
	});

	it("opens in the visitor's language when the market offers it", async () => {
		expect(await search("en-GB", { quoi: "dentist", ou: "Paris" })).toEqual(
			listing("en", "chirurgien-dentiste", "75-paris", "paris"),
		);
		expect(await search("de-AT", { quoi: "Zahnarzt", ou: "Paris" })).toEqual(
			listing("de", "chirurgien-dentiste", "75-paris", "paris"),
		);
		expect(await search("en", { quoi: "dentist", ou: "Bristol" })).toEqual(
			listing("en-GB", "dental-practices", "bristol-city-of", "bristol"),
		);
		expect(await search("cs-CZ", { quoi: "zubař", ou: "Paris" })).toEqual(
			listing("fr", "chirurgien-dentiste", "75-paris", "paris"),
		);
	});

	it("chooses the likeliest of the markets knowing a place of that name", async () => {
		// Bergen is Norway's city, before a German Gemeinde, from any page.
		expect(await search("fr", { quoi: "hôpital", ou: "Bergen" })).toEqual(
			listing("nb-NO", "sykehus", "vestland", "bergen"),
		);
		expect(await search("fr", { ou: "Bergen" })).toEqual(searchPage("nb-NO", { ou: "Bergen" }));
		expect(await search("de-DE", { ou: "Bergen" })).toEqual(searchPage("nb-NO", { ou: "Bergen" }));
		// Baden: Switzerland's has a hospital page, Austria lists no hospitals.
		expect(await search("fr", { quoi: "hôpital", ou: "Baden" })).toEqual(
			listing("fr-CH", "spital", "bezirk-baden", "baden"),
		);
		// Nothing else tells them apart: the order of the markets.
		expect(await search("fr", { ou: "Baden" })).toEqual(searchPage("de-AT", { ou: "Baden" }));
		// Both carry their population: the largest, Germany's Bergheim from a British page.
		expect(await search("en-GB", { ou: "Bergheim" })).toEqual(
			searchPage("de-DE", { ou: "Bergheim" }),
		);
		// The page's own market still comes first.
		expect(await search("fr", { ou: "Bergheim" })).toBeNull();
	});

	it("prefers the page's own market when both know the place", async () => {
		expect(await search("fr", { quoi: "dentiste", ou: "Springfield" })).toEqual(
			listing("fr", "chirurgien-dentiste", "01-ain", "springfield"),
		);
		expect(await search("en-GB", { quoi: "dentist", ou: "Springfield" })).toEqual(
			listing("en-GB", "dental-practices", "essex", "springfield"),
		);
	});

	it("lands on that market's search with the place set when no listing page fits", async () => {
		// The UK lists no cardiologists: the place alone.
		expect(await search("fr", { quoi: "cardiologue", ou: "Bristol" })).toEqual(
			searchPage("en-GB", { ou: "Bristol" }),
		);
		// Austria lists dentists, none in Wien: its search says so, in its own words.
		expect(await search("fr", { quoi: "dentiste", ou: "Wien" })).toEqual(
			searchPage("de-AT", { quoi: listingLabel("zahnaerzte", "de-AT") ?? "", ou: "Wien" }),
		);
		// Homonyms: that market's search lists them.
		expect(await search("fr", { quoi: "dentiste", ou: "Newport" })).toEqual(
			searchPage("en-GB", { quoi: "Dental practices", ou: "Newport" }),
		);
		// A name is kept as typed.
		expect(await search("fr", { quoi: "Dupont", ou: "Bristol" })).toEqual(
			searchPage("en-GB", { quoi: "Dupont", ou: "Bristol" }),
		);
		expect(await search("fr", { ou: "Bristol" })).toEqual(searchPage("en-GB", { ou: "Bristol" }));
	});

	it("leaves the page's own market alone", async () => {
		expect(await search("fr", { quoi: "dentiste", ou: "Paris" })).toEqual(
			listing("fr", "chirurgien-dentiste", "75-paris", "paris"),
		);
		expect(await search("fr", { quoi: "cardiologue", ou: "Paris" })).toBeNull();
		expect(await search("fr", { quoi: "Dupont", ou: "Paris" })).toBeNull();
		expect(await search("fr", { quoi: "dentiste", ou: "Nullepart" })).toBeNull();
		expect(await search("fr", { quoi: "dentiste", ou: "Bristol" }, { page: 2 })).toBeNull();
		expect(await search("fr", { quoi: "dentiste" })).toEqual({
			href: { pathname: "/[specialite]", params: { specialite: "chirurgien-dentiste" } },
			locale: "fr",
		});
	});
});

describe("a search for a place with none of the care asked (#197, #347)", () => {
	it("is never widened to its department's listing without a word", async () => {
		// Limassol's hospital is in Kato Polemidia: Cyprus's search says Limassol lists none and
		// offers the district's hospitals, from any market.
		const hospitals = listingLabel("nosokomeia", "el-CY") ?? "";
		expect(await search("fr", { quoi: "hôpital", ou: "Limassol" })).toEqual(
			searchPage("el-CY", { quoi: hospitals, ou: "Λεμεσός" }),
		);
		expect(await search("el-CY", { quoi: "νοσοκομείο", ou: "Λεμεσός" })).toBeNull();
		expect(await search("en-GB", { quoi: "hospital", ou: "Λεμεσός" })).toEqual(
			searchPage("el-CY", { quoi: hospitals, ou: "Λεμεσός" }),
		);
		// France: its own search says so, in the page's own market too.
		expect(await search("fr", { quoi: "dentiste", ou: "Sampleville" })).toBeNull();
	});

	it("moves to the search in the visitor's language of a multilingual market", async () => {
		expect(await search("fr", { quoi: "hôpital", ou: "Uster" })).toEqual(
			searchPage("fr-CH", { quoi: listingLabel("spital", "fr-CH") ?? "", ou: "Uster" }),
		);
		expect(await search("it", { quoi: "ospedale", ou: "Uster" })).toEqual(
			searchPage("it-CH", { quoi: listingLabel("spital", "it-CH") ?? "", ou: "Uster" }),
		);
		expect(await search("en-GB", { quoi: "hospital", ou: "Uster" })).toEqual(
			searchPage("de-CH", { quoi: listingLabel("spital", "de-CH") ?? "", ou: "Uster" }),
		);
		expect(await search("de-CH", { quoi: "Spital", ou: "Uster" })).toBeNull();
	});

	it("keeps the place's own listing when it has one", async () => {
		// Limassol lists pharmacies of its own, and so does its district.
		expect(await search("fr", { quoi: "pharmacie", ou: "Limassol" })).toEqual(
			listing("el-CY", "farmakeia", "eparchia-lemesou", "lemesos"),
		);
		expect(await search("fr", { quoi: "dentiste", ou: "Springfield" })).toEqual(
			listing("fr", "chirurgien-dentiste", "01-ain", "springfield"),
		);
	});

	it("falls back to the search when the department lists none either", async () => {
		// No hospital in Strovolos's district, no health centre in Larnaka's.
		expect(await search("el-CY", { quoi: "νοσοκομείο", ou: "Στρόβολος" })).toBeNull();
		expect(await search("el-CY", { quoi: "κέντρο υγείας", ou: "Λάρνακα" })).toBeNull();
		expect(await search("fr", { quoi: "hôpital", ou: "Bâle" })).toEqual(
			searchPage("fr-CH", { quoi: listingLabel("spital", "fr-CH") ?? "", ou: "Basel" }),
		);
		// Homonyms are still left to the visitor, a department page or not.
		expect(await search("fr", { quoi: "dentiste", ou: "Newport" })).toEqual(
			searchPage("en-GB", { quoi: "Dental practices", ou: "Newport" }),
		);
	});

	it("prefers a market listing the place itself over one listing only its department", async () => {
		// Exampleton: the UK lists its dentists, France only its department's.
		expect(await search("de-DE", { quoi: "Zahnarzt", ou: "Exampleton" })).toEqual(
			listing("en-GB", "dental-practices", "kent", "exampleton"),
		);
		// Without a page of the place, a market whose department lists the care still beats the
		// others: France's search, in its German pages, says Sampleville lists none.
		expect(await search("de-DE", { quoi: "Zahnarzt", ou: "Sampleville" })).toEqual(
			searchPage("de", {
				quoi: listingLabel("chirurgien-dentiste", "de") ?? "",
				ou: "Sampleville",
			}),
		);
	});
});

describe("a town of an area a market's sources leave out (#347)", () => {
	it("moves to that market's search, which says the area is not covered", async () => {
		expect(await search("fr", { quoi: "pharmacie", ou: "Kyrenia" })).toEqual(
			searchPage("el-CY", { quoi: listingLabel("farmakeia", "el-CY") ?? "", ou: "Kyrenia" }),
		);
		expect(await search("en-GB", { ou: "Girne" })).toEqual(searchPage("el-CY", { ou: "Girne" }));
		// On Cyprus's own pages, its search says so.
		expect(await search("el-CY", { quoi: "φαρμακείο", ou: "Κερύνεια" })).toBeNull();
	});
});

describe("a search in the country chosen in the form", () => {
	it("runs in that market", async () => {
		expect(await search("fr", { quoi: "dentiste" }, { chosen: "GB" })).toEqual({
			href: { pathname: "/[specialite]", params: { specialite: "dental-practices" } },
			locale: "en-GB",
		});
		expect(await search("fr", { quoi: "dentiste", ou: "Springfield" }, { chosen: "GB" })).toEqual(
			listing("en-GB", "dental-practices", "essex", "springfield"),
		);
		expect(await search("fr", { quoi: "Dupont" }, { chosen: "CZ" })).toEqual(
			searchPage("cs-CZ", { quoi: "Dupont" }),
		);
		expect(await search("fr", {}, { chosen: "AT" })).toEqual(searchPage("de-AT", {}));
	});

	it("still finds a place of another market", async () => {
		expect(await search("fr", { quoi: "dentiste", ou: "Paris" }, { chosen: "GB" })).toEqual(
			listing("fr", "chirurgien-dentiste", "75-paris", "paris"),
		);
		expect(await search("fr", { quoi: "dentiste", ou: "Bristol" }, { chosen: "CZ" })).toEqual(
			listing("en-GB", "dental-practices", "bristol-city-of", "bristol"),
		);
	});

	it("says so in that market when no market knows the place", async () => {
		expect(await search("fr", { quoi: "dentiste", ou: "Nullepart" }, { chosen: "GB" })).toEqual(
			searchPage("en-GB", { quoi: "Dental practices", ou: "Nullepart" }),
		);
	});

	it("is the page's market when it names it", async () => {
		expect(await search("fr", { quoi: "Dupont" }, { chosen: "FR" })).toBeNull();
		expect(await search("fr", { quoi: "dentiste", ou: "Paris" }, { chosen: "FR" })).toEqual(
			listing("fr", "chirurgien-dentiste", "75-paris", "paris"),
		);
	});
});

describe("a search for a European place outside the open markets", () => {
	it("stays on the page for a country not covered yet, or one of its cities", async () => {
		expect(await search("fr", { quoi: "dentiste", ou: "Budapest" })).toBeNull();
		expect(await search("fr", { quoi: "dentiste", ou: "Debrecen" })).toBeNull();
		expect(await search("fr", { quoi: "dentiste", ou: "Hongrie" })).toBeNull();
		expect(await search("fr", { ou: "Lisbonne" })).toBeNull();
		// Denmark is open (#295): its capital moves the search to /dk.
		expect((await search("fr", { ou: "Copenhague" }))?.locale).toBe("da-DK");
		expect(await search("fr", { quoi: "dentiste", ou: "Szeged" })).toBeNull();
		expect(await search("en-GB", { quoi: "dentist", ou: "Hungary" })).toBeNull();
		// Even when another market was chosen in the form: this page says so.
		expect(await search("fr", { quoi: "dentiste", ou: "Budapest" }, { chosen: "GB" })).toBeNull();
		expect(await search("fr", { quoi: "Dupont", ou: "Hongrie" }, { chosen: "CZ" })).toBeNull();
	});

	it("never says Poland is not covered: its places move the search to /pl", async () => {
		expect(await search("fr", { quoi: "dentiste", ou: "Kraków" })).not.toBeNull();
		expect(await search("fr", { ou: "Pologne" })).not.toBeNull();
	});

	it("never says Spain is not covered: its cities move the search to /es", async () => {
		expect(await search("fr", { ou: "Madrid" })).toEqual(searchPage("es-ES", { ou: "Madrid" }));
		expect(await search("fr", { quoi: "dentiste", ou: "Madrid" })).toEqual(
			listing("es-ES", "dentistas", "madrid", "madrid"),
		);
		// A Spanish city the places do not know: Spain's search says so, not this page.
		expect(await search("fr", { quoi: "dentiste", ou: "Barcelona" })).toEqual(
			searchPage("es-ES", { quoi: listingLabel("dentistas", "es-ES") ?? "", ou: "Barcelona" }),
		);
		expect(await search("es-ES", { quoi: "dentista", ou: "Barcelona" })).toBeNull();
	});

	it("never says Germany is not covered: its cities move the search to /de", async () => {
		expect(await search("fr", { ou: "Berlin" })).toEqual(searchPage("de-DE", { ou: "Berlin" }));
		// A German city the places do not know: Germany's search says so, not this page.
		expect(await search("fr", { quoi: "hôpital", ou: "München" })).toEqual(
			searchPage("de-DE", { quoi: listingLabel("krankenhaeuser", "de-DE") ?? "", ou: "München" }),
		);
		expect(await search("de-DE", { quoi: "Krankenhaus", ou: "München" })).toBeNull();
	});

	it("never says Sweden is not covered: its cities move the search to /se, in Swedish", async () => {
		expect(await search("fr", { ou: "Stockholm" })).toEqual(
			searchPage("sv-SE", { ou: "Stockholm" }),
		);
		expect(await search("fr", { quoi: "pharmacie", ou: "Stockholm" })).toEqual(
			listing("sv-SE", "apoteken", "stockholms-lan", "stockholm"),
		);
		expect(await search("en-GB", { quoi: "pharmacy", ou: "Malmö" })).toEqual(
			listing("sv-SE", "apoteken", "skane-lan", "malmo"),
		);
		// A city typed without its Swedish letters is looked up under its own name.
		expect(await search("en-GB", { quoi: "pharmacy", ou: "Malmo" })).toEqual(
			listing("sv-SE", "apoteken", "skane-lan", "malmo"),
		);
		expect(await search("sv-SE", { quoi: "vårdcentral", ou: "Göteborg" })).toEqual(
			listing("sv-SE", "vardcentraler", "vastra-gotalands-lan", "goteborg"),
		);
		expect(await search("en-GB", { quoi: "GP", ou: "Gothenburg" })).toEqual(
			listing("sv-SE", "vardcentraler", "vastra-gotalands-lan", "goteborg"),
		);
		// "Suède", "Sweden" and "Sverige" move to Sweden's home.
		expect(await search("fr", { ou: "Suède" })).toEqual({ href: "/", locale: "sv-SE" });
		expect(await search("en-GB", { ou: "Sweden" })).toEqual({ href: "/", locale: "sv-SE" });
		expect(await search("nb-NO", { ou: "Sverige" })).toEqual({ href: "/", locale: "sv-SE" });
	});

	it("never says Ireland is not covered: its towns move the search to /ie, in English", async () => {
		expect(await search("fr", { ou: "Dublin" })).toEqual(searchPage("en-IE", { ou: "Dublin" }));
		expect(await search("en-GB", { ou: "Dublin" })).toEqual(searchPage("en-IE", { ou: "Dublin" }));
		expect(await search("en-GB", { quoi: "pharmacy", ou: "Cork" })).toEqual(
			listing("en-IE", "pharmacy", "cork", "cork"),
		);
		expect(await search("fr", { quoi: "pharmacie", ou: "Cork" })).toEqual(
			listing("en-IE", "pharmacy", "cork", "cork"),
		);
		expect(await search("de-DE", { quoi: "Krankenhaus", ou: "Dublin" })).toEqual(
			listing("en-IE", "hospitals", "dublin", "dublin"),
		);
		expect(await search("de-CH", { quoi: "Pflegeheim", ou: "Cork" })).toEqual(
			listing("en-IE", "nursing-homes", "cork", "cork"),
		);
		// "Chemist" is Irish English for a pharmacy.
		expect(await search("en-IE", { quoi: "chemist", ou: "Cork" })).toEqual(
			listing("en-IE", "pharmacy", "cork", "cork"),
		);
		// An Irish town the places do not know: Ireland's search says so, not this page.
		expect(await search("fr", { quoi: "pharmacie", ou: "Galway" })).toEqual(
			searchPage("en-IE", { quoi: listingLabel("pharmacy", "en-IE") ?? "", ou: "Galway" }),
		);
		expect(await search("en-IE", { quoi: "pharmacy", ou: "Galway" })).toBeNull();
		// A GP is not listed in Ireland: its search, without the care it does not list.
		expect(await search("en-GB", { quoi: "GP", ou: "Cork" })).toEqual(
			searchPage("en-IE", { ou: "Cork" }),
		);
	});

	it("never says Slovenia is not covered: its places move the search to /si, the care carried over", async () => {
		expect(await search("fr", { quoi: "dentiste", ou: "Ljubljana" })).toEqual(
			listing("sl-SI", "zobozdravnik", "osrednjeslovenska", "ljubljana"),
		);
		expect(await search("en-GB", { quoi: "GP", ou: "Maribor" })).toEqual(
			listing("sl-SI", "druzinski-zdravnik", "podravska", "maribor"),
		);
		expect(await search("de-AT", { quoi: "Zahnarzt", ou: "Ljubljana" })).toEqual(
			listing("sl-SI", "zobozdravnik", "osrednjeslovenska", "ljubljana"),
		);
		// A Slovenian city the places do not know: Slovenia's search says so, not this page.
		expect(await search("fr", { quoi: "dentiste", ou: "Celje" })).toEqual(
			searchPage("sl-SI", { quoi: listingLabel("zobozdravnik", "sl-SI") ?? "", ou: "Celje" }),
		);
		expect(await search("sl-SI", { quoi: "zobar", ou: "Celje" })).toBeNull();
	});

	it("never says Croatia is not covered: its places move the search to /hr, the care carried over", async () => {
		expect(await search("fr", { quoi: "dentiste", ou: "Split" })).toEqual(
			listing("hr-HR", "dentalna-medicina", "splitsko-dalmatinska", "split"),
		);
		expect(await search("en-GB", { quoi: "GP", ou: "Rijeka" })).toEqual(
			listing("hr-HR", "obiteljska-medicina", "primorsko-goranska", "rijeka"),
		);
		// A Croatian city the places do not know: Croatia's search says so, not this page.
		expect(await search("hr-HR", { quoi: "zubar", ou: "Osijek" })).toBeNull();
	});

	it("never says Malta is not covered: its localities move the search to /mt, in English", async () => {
		expect(await search("fr", { ou: "Valletta" })).toEqual(searchPage("en-MT", { ou: "Valletta" }));
		expect(await search("en-GB", { quoi: "pharmacy", ou: "Sliema" })).toEqual(
			listing("en-MT", "community-pharmacies", "northern-harbour", "sliema"),
		);
		expect(await search("fr", { quoi: "pharmacie", ou: "Valletta" })).toEqual(
			listing("en-MT", "community-pharmacies", "southern-harbour", "valletta"),
		);
		expect(await search("en-IE", { quoi: "chemist", ou: "Sliema" })).toEqual(
			listing("en-MT", "community-pharmacies", "northern-harbour", "sliema"),
		);
		// "Spiżerija" is Maltese for a pharmacy.
		expect(await search("en-MT", { quoi: "spiżerija", ou: "Sliema" })).toEqual(
			listing("en-MT", "community-pharmacies", "northern-harbour", "sliema"),
		);
		// St Julian's in English: Malta's search, under the name its places carry.
		expect(await search("en-GB", { ou: "St Julian's" })).toEqual(
			searchPage("en-MT", { ou: "San Ġiljan" }),
		);
		// A Maltese locality the places do not know: Malta's search says so, not this page.
		expect(await search("fr", { quoi: "pharmacie", ou: "Mosta" })).toEqual(
			searchPage("en-MT", {
				quoi: listingLabel("community-pharmacies", "en-MT") ?? "",
				ou: "Mosta",
			}),
		);
		expect(await search("en-MT", { quoi: "pharmacy", ou: "Mosta" })).toBeNull();
		// A GP is not listed in Malta: its search, without the care it does not list.
		expect(await search("en-GB", { quoi: "GP", ou: "Sliema" })).toEqual(
			searchPage("en-MT", { ou: "Sliema" }),
		);
	});

	it("still lets a place of an open market win over a homonymous foreign city", async () => {
		expect(await search("fr", { quoi: "dentiste", ou: "Wien" })).toEqual(
			searchPage("de-AT", { quoi: listingLabel("zahnaerzte", "de-AT") ?? "", ou: "Wien" }),
		);
		expect(await search("fr", { quoi: "dentiste", ou: "Praha" })).toEqual(
			listing("cs-CZ", "zubni-lekar", "praha", "praha"),
		);
	});
});

describe("a search for an open country by name", () => {
	it("goes to that market's home when nothing else is asked", async () => {
		expect(await search("fr", { ou: "Autriche" })).toEqual({ href: "/", locale: "de-AT" });
		expect(await search("fr", { ou: "Royaume-Uni" })).toEqual({ href: "/", locale: "en-GB" });
		expect(await search("en", { ou: "UK" })).toEqual({ href: "/", locale: "en-GB" });
		expect(await search("de-AT", { ou: "Tschechien" })).toEqual({ href: "/", locale: "cs-CZ" });
		// Spain is open since #148: its name, in any language, leads to /es.
		expect(await search("fr", { ou: "Espagne" })).toEqual({ href: "/", locale: "es-ES" });
		expect(await search("en-GB", { ou: "Spain" })).toEqual({ href: "/", locale: "es-ES" });
		// France in Spanish reads Spain in Spanish.
		expect(await search("es", { ou: "España" })).toEqual({ href: "/", locale: "es-ES" });
		// Italy is open since #150: its name, in any language, leads to /it.
		expect(await search("fr", { ou: "Italie" })).toEqual({ href: "/", locale: "it-IT" });
		expect(await search("en-GB", { ou: "Italy" })).toEqual({ href: "/", locale: "it-IT" });
		expect(await search("it", { ou: "Italia" })).toEqual({ href: "/", locale: "it-IT" });
		// Germany is open since #152: "Allemagne", "Deutschland" lead to /de.
		expect(await search("fr", { ou: "Allemagne" })).toEqual({ href: "/", locale: "de-DE" });
		expect(await search("de-AT", { ou: "Deutschland" })).toEqual({ href: "/", locale: "de-DE" });
		expect(await search("fr", { quoi: "hôpital", ou: "Allemagne" })).toEqual({
			href: { pathname: "/[specialite]", params: { specialite: "krankenhaeuser" } },
			locale: "de-DE",
		});
		// Switzerland is open: its name leads to /ch, /ch-fr or /ch-it, in the visitor's language.
		expect(await search("fr", { ou: "Suisse" })).toEqual({ href: "/", locale: "fr-CH" });
		expect(await search("en-GB", { ou: "Switzerland" })).toEqual({ href: "/", locale: "de-CH" });
		expect(await search("it-IT", { ou: "Svizzera" })).toEqual({ href: "/", locale: "it-CH" });
		expect(await search("de-AT", { ou: "Schweiz" })).toEqual({ href: "/", locale: "de-CH" });
		// Ireland is open: "Ireland", "Irlande", "Éire" and "Baile Átha Cliath" lead to /ie.
		expect(await search("fr", { ou: "Irlande" })).toEqual({ href: "/", locale: "en-IE" });
		expect(await search("en-GB", { ou: "Ireland" })).toEqual({ href: "/", locale: "en-IE" });
		expect(await search("en-GB", { ou: "Éire" })).toEqual({ href: "/", locale: "en-IE" });
		expect(await search("fr", { quoi: "pharmacie", ou: "Irlande" })).toEqual({
			href: { pathname: "/[specialite]", params: { specialite: "pharmacy" } },
			locale: "en-IE",
		});
		// Dublin's Irish name: Ireland's search, under the name its places carry.
		expect(await search("fr", { ou: "Baile Átha Cliath" })).toEqual(
			searchPage("en-IE", { ou: "Dublin" }),
		);
		// Slovenia is open since #167: "Slovénie", "Slovenija" lead to /si.
		expect(await search("fr", { ou: "Slovénie" })).toEqual({ href: "/", locale: "sl-SI" });
		expect(await search("de-AT", { ou: "Slowenien" })).toEqual({ href: "/", locale: "sl-SI" });
		expect(await search("en-GB", { ou: "Slovenija" })).toEqual({ href: "/", locale: "sl-SI" });
		expect(await search("fr", { quoi: "dentiste", ou: "Slovénie" })).toEqual(
			searchPage("sl-SI", { quoi: listingLabel("zobozdravnik", "sl-SI") ?? "" }),
		);
		// Croatia is open since #245: "Croatie", "Hrvatska" lead to /hr.
		expect(await search("fr", { ou: "Croatie" })).toEqual({ href: "/", locale: "hr-HR" });
		expect(await search("en-GB", { ou: "Hrvatska" })).toEqual({ href: "/", locale: "hr-HR" });
		// Malta is open: "Malta", "Malte" lead to /mt, and pharmacies to its hub.
		expect(await search("fr", { ou: "Malte" })).toEqual({ href: "/", locale: "en-MT" });
		expect(await search("en-GB", { ou: "Malta" })).toEqual({ href: "/", locale: "en-MT" });
		expect(await search("fr", { quoi: "pharmacie", ou: "Malte" })).toEqual({
			href: { pathname: "/[specialite]", params: { specialite: "community-pharmacies" } },
			locale: "en-MT",
		});
		// The page's own market: its home, in the visitor's language.
		expect(await search("en", { ou: "France" })).toEqual({ href: "/", locale: "en" });
	});

	it("goes to that market's hub for the care asked, or its search for a name", async () => {
		expect(await search("fr", { quoi: "dentiste", ou: "UK" })).toEqual({
			href: { pathname: "/[specialite]", params: { specialite: "dental-practices" } },
			locale: "en-GB",
		});
		expect(await search("fr", { quoi: "Dupont", ou: "Tchéquie" })).toEqual(
			searchPage("cs-CZ", { quoi: "Dupont" }),
		);
		expect(await search("fr", { quoi: "Dupont", ou: "France" })).toEqual(
			searchPage("fr", { quoi: "Dupont" }),
		);
		expect(await search("fr", { quoi: "Dupont", ou: "Espagne" })).toEqual(
			searchPage("es-ES", { quoi: "Dupont" }),
		);
		expect(await search("fr", { quoi: "pharmacie", ou: "Italie" })).toEqual(
			searchPage("it-IT", { quoi: listingLabel("farmacie", "it-IT") ?? "" }),
		);
		expect(await search("fr", { quoi: "Dupont", ou: "Italie" })).toEqual(
			searchPage("it-IT", { quoi: "Dupont" }),
		);
		expect(await search("fr", { quoi: "pharmacie", ou: "Suisse" })).toEqual(
			searchPage("fr-CH", { quoi: listingLabel("apotheke", "fr-CH") ?? "" }),
		);
	});
});

describe("a search for a place of Belgium", () => {
	it("moves to Belgium's listing from any market, in Dutch or French as the visitor reads", async () => {
		expect(await search("fr", { quoi: "maison de repos", ou: "Liège" })).toEqual(
			listing("fr-BE", "woonzorgcentra", "liege", "liege"),
		);
		expect(await search("nl-NL", { quoi: "ziekenhuis", ou: "Gent" })).toEqual(
			listing("nl-BE", "ziekenhuizen", "oost-vlaanderen", "gent"),
		);
		expect(await search("en-GB", { quoi: "care home", ou: "Gent" })).toEqual(
			listing("nl-BE", "woonzorgcentra", "oost-vlaanderen", "gent"),
		);
		// Brussels is a Belgian city: its search, in the visitor's language.
		expect(await search("fr", { ou: "Bruxelles" })).toEqual(
			searchPage("fr-BE", { ou: "Bruxelles" }),
		);
	});

	it("reads four digits as a Belgian postcode on Belgium's pages only", async () => {
		expect(await search("nl-BE", { quoi: "woonzorgcentrum", ou: "9000" })).toEqual(
			listing("nl-BE", "woonzorgcentra", "oost-vlaanderen", "gent"),
		);
		expect(await search("fr-BE", { quoi: "maison de repos", ou: "B-4000" })).toEqual(
			listing("fr-BE", "woonzorgcentra", "liege", "liege"),
		);
		// The same digits on another market's pages are that market's postcode, never Belgium's.
		expect(await search("de-AT", { quoi: "Pflegeheim", ou: "9000" })).toBeNull();
		expect(await search("fr", { quoi: "maison de repos", ou: "9000" })).toBeNull();
		// Unless the visitor chose Belgium in the form.
		expect(await search("fr", { quoi: "maison de repos", ou: "9000" }, { chosen: "BE" })).toEqual(
			listing("fr-BE", "woonzorgcentra", "oost-vlaanderen", "gent"),
		);
	});
});

describe("a search for a pharmacy on duty", () => {
	it("goes to the pages of on-duty pharmacies in a market with a rota", async () => {
		expect(await search("el-CY", { quoi: "διημερεύοντα φαρμακεία" })).toEqual({
			href: "/pharmacie-de-garde",
			locale: "el-CY",
		});
		expect(await search("el-CY", { quoi: "Εφημερεύον φαρμακείο", ou: "Στρόβολος" })).toEqual({
			href: {
				pathname: "/pharmacie-de-garde/[dept]/[commune]",
				params: { dept: "eparchia-lefkosias", commune: "strovolos" },
			},
			locale: "el-CY",
		});
		// Chosen in the form from another market: Cyprus's page, in Greek.
		expect(
			await search("fr", { quoi: "pharmacie de garde", ou: "Λάρνακα" }, { chosen: "CY" }),
		).toEqual({
			href: {
				pathname: "/pharmacie-de-garde/[dept]/[commune]",
				params: { dept: "eparchia-larnakas", commune: "larnaka" },
			},
			locale: "el-CY",
		});
	});

	it("goes there only where a rota covers the place, in a market covered in part", async () => {
		// Spain: the city of Madrid has a rota; València has none, so its pharmacies' listing.
		expect(await search("es-ES", { quoi: "farmacia de guardia", ou: "Madrid" })).toEqual({
			href: {
				pathname: "/pharmacie-de-garde/[dept]/[commune]",
				params: { dept: "madrid", commune: "madrid" },
			},
			locale: "es-ES",
		});
		expect(await search("es-ES", { quoi: "farmacias de guardia" })).toEqual({
			href: "/pharmacie-de-garde",
			locale: "es-ES",
		});
		const valencia = await search("es-ES", { quoi: "farmacia de guardia", ou: "València" });
		expect(JSON.stringify(valencia ?? null)).not.toContain("pharmacie-de-garde");
	});

	it("reads the query as before where no page of on-duty pharmacies answers", async () => {
		// A place Cyprus does not know: its search, as for any query.
		const unknown = await search("el-CY", { quoi: "διημερεύοντα φαρμακεία", ou: "Κερύνεια" });
		expect(JSON.stringify(unknown ?? null)).not.toContain("pharmacie-de-garde");
		// A market without a rota: no page of on-duty pharmacies.
		expect(await search("fr", { quoi: "pharmacie de garde" })).toBeNull();
		// "Pharmacy" alone is the pharmacies' listing.
		expect(await search("el-CY", { quoi: "φαρμακείο", ou: "Στρόβολος" })).toEqual(
			listing("el-CY", "farmakeia", "eparchia-lefkosias", "strovolos"),
		);
	});
});

describe("a search for those who take new patients", () => {
	const nouveaux = "1";

	it("stays a search where a hub or a listing page would answer it", async () => {
		expect(await search("fr", { quoi: "dentiste" })).not.toBeNull();
		expect(await search("fr", { quoi: "dentiste", nouveaux })).toBeNull();
		expect(await search("fr", { quoi: "dentiste", ou: "Paris" })).not.toBeNull();
		expect(await search("fr", { quoi: "dentiste", ou: "Paris", nouveaux })).toBeNull();
	});

	it("moves to the market of the place, filter included", async () => {
		expect(await search("fr", { quoi: "dentiste", ou: "Ljubljana", nouveaux })).toEqual(
			searchPage("sl-SI", {
				quoi: listingLabel("zobozdravnik", "sl-SI") ?? "",
				ou: "Ljubljana",
				nouveaux,
			}),
		);
		const named = await search("fr", { quoi: "dentiste", ou: "Royaume-Uni", nouveaux });
		expect(named).toEqual(
			searchPage("en-GB", { quoi: listingLabel("dental-practices", "en-GB") ?? "", nouveaux }),
		);
	});

	it("is the plain search for care that holds no list of patients", async () => {
		expect(await search("fr", { quoi: "pharmacie", ou: "Rīga", nouveaux })).toEqual(
			listing("lv-LV", "aptiekas", "riga", "riga"),
		);
	});
});
