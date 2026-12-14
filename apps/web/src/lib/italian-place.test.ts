import { CH_CANTON_NAMES, CH_CANTONS, IT_REGIONS } from "@apercura/core/country";
import { describe, expect, it } from "vitest";
import {
	CH_CANTON_FORMS,
	IT_ARTICLE_TOWNS,
	IT_PROVINCE_FORMS,
	IT_REGION_FORMS,
	italianPlaceForms,
} from "./italian-place";

/** The provinces' labels as the directory lists them (ISTAT's `DEN_UTS`, `/it/elenco`, 2026). */
const IT_PROVINCES: readonly string[] = [
	"Agrigento",
	"Alessandria",
	"Ancona",
	"Aosta",
	"Arezzo",
	"Ascoli Piceno",
	"Asti",
	"Avellino",
	"Bari",
	"Barletta-Andria-Trani",
	"Belluno",
	"Benevento",
	"Bergamo",
	"Biella",
	"Bologna",
	"Bolzano",
	"Brescia",
	"Brindisi",
	"Cagliari",
	"Caltanissetta",
	"Campobasso",
	"Caserta",
	"Catania",
	"Catanzaro",
	"Chieti",
	"Como",
	"Cosenza",
	"Cremona",
	"Crotone",
	"Cuneo",
	"Enna",
	"Fermo",
	"Ferrara",
	"Firenze",
	"Foggia",
	"Forlì-Cesena",
	"Frosinone",
	"Gallura Nord-Est Sardegna",
	"Genova",
	"Gorizia",
	"Grosseto",
	"Imperia",
	"Isernia",
	"L'Aquila",
	"La Spezia",
	"Latina",
	"Lecce",
	"Lecco",
	"Livorno",
	"Lodi",
	"Lucca",
	"Macerata",
	"Mantova",
	"Massa-Carrara",
	"Matera",
	"Medio Campidano",
	"Messina",
	"Milano",
	"Modena",
	"Monza e della Brianza",
	"Napoli",
	"Novara",
	"Nuoro",
	"Ogliastra",
	"Oristano",
	"Padova",
	"Palermo",
	"Parma",
	"Pavia",
	"Perugia",
	"Pesaro e Urbino",
	"Pescara",
	"Piacenza",
	"Pisa",
	"Pistoia",
	"Pordenone",
	"Potenza",
	"Prato",
	"Ragusa",
	"Ravenna",
	"Reggio Calabria",
	"Reggio nell'Emilia",
	"Rieti",
	"Rimini",
	"Roma",
	"Rovigo",
	"Salerno",
	"Sassari",
	"Savona",
	"Siena",
	"Siracusa",
	"Sondrio",
	"Sulcis Iglesiente",
	"Taranto",
	"Teramo",
	"Terni",
	"Torino",
	"Trapani",
	"Trento",
	"Treviso",
	"Trieste",
	"Udine",
	"Varese",
	"Venezia",
	"Verbano-Cusio-Ossola",
	"Vercelli",
	"Verona",
	"Vibo Valentia",
	"Vicenza",
	"Viterbo",
];

const region = (label: string, code: string) =>
	italianPlaceForms(label, { country: "IT", kind: "region", code });
const province = (label: string) =>
	italianPlaceForms(label, { country: "IT", kind: "department", code: "000" });
const commune = (label: string) =>
	italianPlaceForms(label, { country: "IT", kind: "commune", code: "000000" });

describe("an Italian region's forms", () => {
	it.each([
		["Toscana", "09", "in Toscana", "della Toscana"],
		["Lombardia", "03", "in Lombardia", "della Lombardia"],
		["Marche", "11", "nelle Marche", "delle Marche"],
		["Lazio", "12", "nel Lazio", "del Lazio"],
		["Valle d'Aosta", "02", "in Valle d'Aosta", "della Valle d'Aosta"],
		["Friuli-Venezia Giulia", "06", "in Friuli-Venezia Giulia", "del Friuli-Venezia Giulia"],
		["Emilia-Romagna", "08", "in Emilia-Romagna", "dell’Emilia-Romagna"],
		["Abruzzo", "13", "in Abruzzo", "dell’Abruzzo"],
		["Piemonte", "01", "in Piemonte", "del Piemonte"],
	])("%s: %s, %s", (label, code, at, of) => {
		expect(region(label, code)).toEqual({ at, of });
	});

	it("has the forms of every region", () => {
		expect(Object.keys(IT_REGION_FORMS).sort()).toEqual(Object.keys(IT_REGIONS).sort());
	});
});

describe("an Italian province's or town's forms", () => {
	it.each([
		// A province named after its chief town reads as the town.
		["Roma", "a Roma", "di Roma"],
		["Aosta", "ad Aosta", "di Aosta"],
		["Ancona", "ad Ancona", "di Ancona"],
		["Empoli", "a Empoli", "di Empoli"],
		["L'Aquila", "all’Aquila", "dell’Aquila"],
		["La Spezia", "alla Spezia", "della Spezia"],
		["Verbano-Cusio-Ossola", "nel Verbano-Cusio-Ossola", "del Verbano-Cusio-Ossola"],
		["Medio Campidano", "nel Medio Campidano", "del Medio Campidano"],
		["Ogliastra", "in Ogliastra", "dell’Ogliastra"],
		[
			"Monza e della Brianza",
			"nella provincia di Monza e della Brianza",
			"della provincia di Monza e della Brianza",
		],
	])("%s: %s, %s", (label, at, of) => {
		expect(province(label)).toEqual({ at, of });
	});

	it("contracts the article of a town as of its province", () => {
		expect(commune("La Spezia")).toEqual({ at: "alla Spezia", of: "della Spezia" });
		expect(commune("Bari")).toEqual({ at: "a Bari", of: "di Bari" });
		expect(italianPlaceForms("Aosta")).toEqual({ at: "ad Aosta", of: "di Aosta" });
	});

	it("names provinces the directory lists, and leaves every other one to its town", () => {
		const unknown = Object.keys(IT_PROVINCE_FORMS).filter((name) => !IT_PROVINCES.includes(name));
		expect(unknown).toEqual([]);
		const towns = Object.keys(IT_ARTICLE_TOWNS).filter((name) => !name.includes("’"));
		expect(towns.filter((name) => !IT_PROVINCES.includes(name))).toEqual([]);
	});
});

describe("a Swiss canton's and district's Italian forms", () => {
	const canton = (code: string) =>
		italianPlaceForms(CH_CANTON_NAMES[code]?.it ?? "", { country: "CH", kind: "region", code });

	it.each([
		["TI", "nel Cantone Ticino", "del Cantone Ticino"],
		["GR", "nel Cantone dei Grigioni", "del Cantone dei Grigioni"],
		["VS", "nel Cantone del Vallese", "del Cantone del Vallese"],
		["JU", "nel Cantone del Giura", "del Cantone del Giura"],
		["ZH", "nel Cantone di Zurigo", "del Cantone di Zurigo"],
		["BL", "nel Cantone di Basilea Campagna", "del Cantone di Basilea Campagna"],
	])("%s: %s, %s", (code, at, of) => {
		expect(canton(code)).toEqual({ at, of });
	});

	it("has the article of every canton", () => {
		expect(Object.keys(CH_CANTON_FORMS).sort()).toEqual(Object.keys(CH_CANTONS).sort());
	});

	it.each([
		["Distretto di Lugano", "nel distretto di Lugano", "del distretto di Lugano"],
		["Bezirk Zürich", "nel Bezirk Zürich", "del Bezirk Zürich"],
		["Region Albula", "nella Region Albula", "della Region Albula"],
		[
			"Arrondissement administratif Jura bernois",
			"nell’Arrondissement administratif Jura bernois",
			"dell’Arrondissement administratif Jura bernois",
		],
	])("%s: %s, %s", (label, at, of) => {
		expect(italianPlaceForms(label, { country: "CH", kind: "department", code: "2105" })).toEqual({
			at,
			of,
		});
	});

	it("reads a Swiss commune as a town", () => {
		expect(italianPlaceForms("Aarau", { country: "CH", kind: "commune", code: "4001" })).toEqual({
			at: "ad Aarau",
			of: "di Aarau",
		});
	});
});

describe("a market's Italian forms", () => {
	it.each([
		["Italia", "IT", "in Italia", "dell’Italia"],
		["Svizzera", "CH", "in Svizzera", "della Svizzera"],
		["Francia", "FR", "in Francia", "della Francia"],
	])("%s: %s, %s", (label, code, at, of) => {
		expect(italianPlaceForms(label, { country: code, kind: "country", code })).toEqual({ at, of });
	});
});
