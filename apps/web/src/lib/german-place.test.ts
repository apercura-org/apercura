import { AT_STATES, CH_CANTON_NAMES, DE_STATES } from "@apercura/core/country";
import { describe, expect, it } from "vitest";
import { AT_STATE_ARTICLES, DE_STATE_ARTICLES, germanPlaceForms } from "./german-place";

const kreis = (label: string) =>
	germanPlaceForms(label, { country: "DE", kind: "department", code: "09184" });

/**
 * The Kreise the directory lists whose label names no "Landkreis" or "Kreis" first
 * (`/de/verzeichnis`, 2026): each takes its article.
 */
const DE_NAMED_KREISE: readonly string[] = [
	"Alb-Donau-Kreis",
	"Bodenseekreis",
	"Burgenlandkreis",
	"Donnersbergkreis",
	"Ennepe-Ruhr-Kreis",
	"Enzkreis",
	"Erzgebirgskreis",
	"Heidekreis",
	"Hochsauerlandkreis",
	"Hochtaunuskreis",
	"Hohenlohekreis",
	"Ilm-Kreis",
	"Kyffhäuserkreis",
	"Lahn-Dill-Kreis",
	"Main-Kinzig-Kreis",
	"Main-Tauber-Kreis",
	"Main-Taunus-Kreis",
	"Märkischer Kreis",
	"Neckar-Odenwald-Kreis",
	"Oberbergischer Kreis",
	"Odenwaldkreis",
	"Ortenaukreis",
	"Ostalbkreis",
	"Region Hannover",
	"Regionalverband Saarbrücken",
	"Rems-Murr-Kreis",
	"Rhein-Erft-Kreis",
	"Rhein-Hunsrück-Kreis",
	"Rhein-Lahn-Kreis",
	"Rhein-Neckar-Kreis",
	"Rhein-Pfalz-Kreis",
	"Rhein-Sieg-Kreis",
	"Rheingau-Taunus-Kreis",
	"Rheinisch-Bergischer Kreis",
	"Saale-Holzland-Kreis",
	"Saale-Orla-Kreis",
	"Saalekreis",
	"Saarpfalz-Kreis",
	"Salzlandkreis",
	"Schwalm-Eder-Kreis",
	"Schwarzwald-Baar-Kreis",
	"Städteregion Aachen",
	"Unstrut-Hainich-Kreis",
	"Vogelsbergkreis",
	"Vogtlandkreis",
	"Wartburgkreis",
	"Werra-Meißner-Kreis",
	"Westerwaldkreis",
	"Wetteraukreis",
	"Zollernalbkreis",
];

/** The kreisfreie Städte the directory lists (`/de/verzeichnis`, 2026): each reads as a town. */
const DE_CITIES: readonly string[] = [
	"Amberg",
	"Ansbach",
	"Aschaffenburg",
	"Augsburg",
	"Baden-Baden",
	"Bamberg",
	"Bayreuth",
	"Berlin",
	"Bielefeld",
	"Bochum",
	"Bonn",
	"Bottrop",
	"Brandenburg an der Havel",
	"Braunschweig",
	"Bremen",
	"Bremerhaven",
	"Chemnitz",
	"Coburg",
	"Cottbus",
	"Darmstadt",
	"Delmenhorst",
	"Dessau-Roßlau",
	"Dortmund",
	"Dresden",
	"Duisburg",
	"Düsseldorf",
	"Emden",
	"Erfurt",
	"Erlangen",
	"Essen",
	"Flensburg",
	"Frankenthal (Pfalz)",
	"Frankfurt (Oder)",
	"Frankfurt am Main",
	"Freiburg im Breisgau",
	"Fürth",
	"Gelsenkirchen",
	"Gera",
	"Hagen",
	"Halle (Saale)",
	"Hamburg",
	"Hamm",
	"Heidelberg",
	"Heilbronn",
	"Herne",
	"Hof",
	"Ingolstadt",
	"Jena",
	"Kaiserslautern",
	"Karlsruhe",
	"Kassel",
	"Kaufbeuren",
	"Kempten (Allgäu)",
	"Kiel",
	"Koblenz",
	"Köln",
	"Krefeld",
	"Landau in der Pfalz",
	"Landshut",
	"Leipzig",
	"Leverkusen",
	"Lübeck",
	"Ludwigshafen am Rhein",
	"Magdeburg",
	"Mainz",
	"Mannheim",
	"Memmingen",
	"Mönchengladbach",
	"Mülheim an der Ruhr",
	"München",
	"Münster",
	"Neumünster",
	"Neustadt an der Weinstraße",
	"Nürnberg",
	"Oberhausen",
	"Offenbach am Main",
	"Oldenburg (Oldb)",
	"Osnabrück",
	"Passau",
	"Pforzheim",
	"Pirmasens",
	"Potsdam",
	"Regensburg",
	"Remscheid",
	"Rosenheim",
	"Rostock",
	"Salzgitter",
	"Schwabach",
	"Schweinfurt",
	"Schwerin",
	"Solingen",
	"Speyer",
	"Straubing",
	"Stuttgart",
	"Suhl",
	"Trier",
	"Ulm",
	"Weiden i.d.OPf.",
	"Weimar",
	"Wiesbaden",
	"Wilhelmshaven",
	"Wolfsburg",
	"Worms",
	"Wuppertal",
	"Würzburg",
	"Zweibrücken",
];

describe("a German Kreis's forms", () => {
	it.each([
		["Landkreis München", "im Landkreis München", "vom Landkreis München"],
		["Kreis Unna", "im Kreis Unna", "vom Kreis Unna"],
		["Kreis Herzogtum Lauenburg", "im Kreis Herzogtum Lauenburg", "vom Kreis Herzogtum Lauenburg"],
		["Rhein-Sieg-Kreis", "im Rhein-Sieg-Kreis", "vom Rhein-Sieg-Kreis"],
		["Hochsauerlandkreis", "im Hochsauerlandkreis", "vom Hochsauerlandkreis"],
		["Eifelkreis Bitburg-Prüm", "im Eifelkreis Bitburg-Prüm", "vom Eifelkreis Bitburg-Prüm"],
		["Märkischer Kreis", "im Märkischen Kreis", "vom Märkischen Kreis"],
		[
			"Rheinisch-Bergischer Kreis",
			"im Rheinisch-Bergischen Kreis",
			"vom Rheinisch-Bergischen Kreis",
		],
		["Region Hannover", "in der Region Hannover", "von der Region Hannover"],
		["Städteregion Aachen", "in der Städteregion Aachen", "von der Städteregion Aachen"],
		[
			"Regionalverband Saarbrücken",
			"im Regionalverband Saarbrücken",
			"vom Regionalverband Saarbrücken",
		],
		// A kreisfreie Stadt is a town.
		["München", "in München", "von München"],
		["Landau in der Pfalz", "in Landau in der Pfalz", "von Landau in der Pfalz"],
		["Frankfurt (Oder)", "in Frankfurt (Oder)", "von Frankfurt (Oder)"],
	])("%s: %s, %s", (label, at, of) => {
		expect(kreis(label)).toEqual({ at, of });
	});

	it("gives every Kreis the directory names its article, and none of its cities", () => {
		expect(DE_NAMED_KREISE.filter((label) => !/^(?:im|in der) /.test(kreis(label).at))).toEqual([]);
		expect(DE_CITIES.filter((label) => kreis(label).at !== `in ${label}`)).toEqual([]);
	});
});

describe("a Land's and a Bundesland's forms", () => {
	const land = (code: string) =>
		germanPlaceForms(DE_STATES[code] ?? "", { country: "DE", kind: "region", code });
	const bundesland = (code: string) =>
		germanPlaceForms(AT_STATES[code] ?? "", { country: "AT", kind: "department", code });

	it("takes the Saarland's article, and none for every other Land", () => {
		expect(land("10")).toEqual({ at: "im Saarland", of: "vom Saarland" });
		expect(land("09")).toEqual({ at: "in Bayern", of: "von Bayern" });
		expect(land("16")).toEqual({ at: "in Thüringen", of: "von Thüringen" });
		expect(Object.keys(DE_STATE_ARTICLES).filter((code) => !DE_STATES[code])).toEqual([]);
	});

	it("takes the Steiermark's article, and none for every other Bundesland", () => {
		expect(bundesland("6")).toEqual({ at: "in der Steiermark", of: "von der Steiermark" });
		expect(bundesland("7")).toEqual({ at: "in Tirol", of: "von Tirol" });
		expect(bundesland("9")).toEqual({ at: "in Wien", of: "von Wien" });
		expect(bundesland("2")).toEqual({ at: "in Kärnten", of: "von Kärnten" });
		expect(Object.keys(AT_STATE_ARTICLES).filter((code) => !AT_STATES[code])).toEqual([]);
	});
});

describe("a Swiss canton's and district's German forms", () => {
	it("names a canton with Kanton", () => {
		const canton = (code: string) =>
			germanPlaceForms(CH_CANTON_NAMES[code]?.de ?? "", { country: "CH", kind: "region", code });
		expect(canton("ZH")).toEqual({ at: "im Kanton Zürich", of: "vom Kanton Zürich" });
		expect(canton("BL")).toEqual({
			at: "im Kanton Basel-Landschaft",
			of: "vom Kanton Basel-Landschaft",
		});
	});

	it.each([
		["Bezirk Zürich", "im Bezirk Zürich"],
		["Wahlkreis St. Gallen", "im Wahlkreis St. Gallen"],
		["Verwaltungskreis Thun", "im Verwaltungskreis Thun"],
		["Kanton Zug", "im Kanton Zug"],
		["District de Lausanne", "im District de Lausanne"],
		["Region Albula", "in der Region Albula"],
		["Arrondissement administratif Jura bernois", "im Arrondissement administratif Jura bernois"],
	])("%s: %s", (label, at) => {
		expect(germanPlaceForms(label, { country: "CH", kind: "department", code: "112" }).at).toBe(at);
	});

	it("reads a Swiss commune as a town", () => {
		expect(germanPlaceForms("Zürich", { country: "CH", kind: "commune", code: "261" }).at).toBe(
			"in Zürich",
		);
	});
});

describe("a market's and a French department's German forms", () => {
	it.each([
		["Schweiz", "CH", "in der Schweiz", "von der Schweiz"],
		["Deutschland", "DE", "in Deutschland", "von Deutschland"],
		["Österreich", "AT", "in Österreich", "von Österreich"],
		["Frankreich", "FR", "in Frankreich", "von Frankreich"],
	])("%s: %s, %s", (label, code, at, of) => {
		expect(germanPlaceForms(label, { country: code, kind: "country", code })).toEqual({ at, of });
	});

	it("names a French department with Département, and Paris as a town", () => {
		const department = (label: string, code: string) =>
			germanPlaceForms(label, { country: "FR", kind: "department", code });
		expect(department("Puy-de-Dôme (63)", "63").at).toBe("im Département Puy-de-Dôme (63)");
		expect(department("Corse-du-Sud (2A)", "2a").at).toBe("im Département Corse-du-Sud (2A)");
		expect(department("Paris (75)", "75").at).toBe("in Paris (75)");
		expect(department("Nouvelle-Calédonie (988)", "988").at).toBe("in Nouvelle-Calédonie (988)");
		expect(
			germanPlaceForms("Lyon (69)", { country: "FR", kind: "commune", code: "69123" }).at,
		).toBe("in Lyon (69)");
	});
});
