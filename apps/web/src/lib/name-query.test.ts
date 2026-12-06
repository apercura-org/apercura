import { describe, expect, it } from "vitest";
import { nameQueriesOf, nameQueryOf } from "./name-query";

describe("nameQueryOf", () => {
	it("keeps every word of a person's name", () => {
		expect(nameQueryOf("Durand-Gerbal", "FR")).toEqual({
			full: "Durand-Gerbal",
			words: ["Durand", "Gerbal"],
			facility: false,
		});
		// Little words are part of a person's name.
		expect(nameQueryOf("De la Fontaine", "FR").words).toEqual(["De", "la", "Fontaine"]);
		expect(nameQueryOf("kine", "FR").words).toEqual(["kine"]);
	});

	it("requires only an establishment's own words, per market language", () => {
		expect(nameQueryOf("Hôpital Lariboisière", "FR")).toEqual({
			full: "Hôpital Lariboisière",
			words: ["Lariboisière"],
			facility: true,
		});
		expect(nameQueryOf("Hospital Comarcal de Jarrio", "ES").words).toEqual(["Jarrio"]);
		expect(nameQueryOf("Centro de Salud Benasque", "ES").words).toEqual(["Benasque"]);
		expect(nameQueryOf("Ospedale di Cles", "IT").words).toEqual(["Cles"]);
		expect(nameQueryOf("Hospital Universitario La Paz", "ES").words).toEqual(["Paz"]);
		expect(nameQueryOf("Universitätsspital Basel", "CH").words).toEqual(["Basel"]);
		expect(nameQueryOf("Kantonsspital Aarau", "CH").words).toEqual(["Aarau"]);
		expect(nameQueryOf("Farmacia San Martino", "IT").words).toEqual(["San", "Martino"]);
	});

	it("keeps the words of a text naming a kind only", () => {
		expect(nameQueryOf("Centre hospitalier", "FR")).toEqual({
			full: "Centre hospitalier",
			words: ["Centre", "hospitalier"],
			facility: true,
		});
	});
});

describe("nameQueriesOf", () => {
	it("adds an institution's name to its proper name", () => {
		expect(nameQueriesOf("CHUV", "CH").map((query) => query.full)).toEqual([
			"CHUV",
			"Centre hospitalier universitaire vaudois",
		]);
		expect(nameQueriesOf("hug", "CH").map((query) => query.words)).toEqual([["hug"], ["Genève"]]);
		// A proper name of one market only.
		expect(nameQueriesOf("CHUV", "FR")).toHaveLength(1);
	});

	it("also finds an institution whose record carries its acronym, without expanding partial names", () => {
		const query = nameQueriesOf("Hôpitaux universitaires de Genève", "CH");
		expect(query).toHaveLength(2);
		expect(query[1]).toMatchObject({ full: "HUG", wholeWords: true });
		expect(nameQueriesOf("Hôpitaux universitaires", "CH")).toHaveLength(1);
		expect(nameQueriesOf("Hôpitaux universitaires de Genève", "FR")).toHaveLength(1);
	});

	it("adds the name of the institution a kind's word also names (#288)", () => {
		expect(nameQueriesOf("Regionaalhaigla", "EE").map((query) => query.full)).toEqual([
			"Regionaalhaigla",
			"Põhja-Eesti Regionaalhaigla",
		]);
		expect(nameQueriesOf("Diagnostyka", "PL").map((query) => query.full)).toEqual([
			"Diagnostyka",
			"Medyczne Laboratorium Diagnostyka",
		]);
	});

	it("adds the words an abbreviation of a name spells out (#352)", () => {
		expect(nameQueriesOf("UZ Gent", "BE").map((query) => query.full)).toEqual([
			"UZ Gent",
			"Universitair Ziekenhuis Gent",
		]);
		expect(nameQueriesOf("uz leuven", "BE").map((query) => query.words)).toEqual([
			["leuven"],
			["leuven"],
		]);
		// The abbreviation alone is the hospitals' listing, not a name; another market's is a name.
		expect(nameQueriesOf("UZ", "BE")).toHaveLength(1);
		expect(nameQueriesOf("UZ Gent", "NL")).toHaveLength(1);
	});
});

describe("a Slovenian health centre (#288)", () => {
	it("is named by its abbreviation as by its kind", () => {
		for (const text of ["ZD Ljubljana", "Zdravstveni dom Ljubljana", "ZP Bovec"]) {
			expect(nameQueryOf(text, "SI").facility, text).toBe(true);
		}
		expect(nameQueryOf("ZD Ljubljana", "SI").words).toEqual(["Ljubljana"]);
		expect(nameQueryOf("Zdravstveni dom Tolmin", "SI").words).toEqual(["Tolmin"]);
	});
});
