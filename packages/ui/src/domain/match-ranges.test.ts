import { describe, expect, it } from "vitest";
import { matchRanges } from "./match-ranges";

const marked = (text: string, query: string) =>
	matchRanges(text, query).map(([start, end]) => text.slice(start, end));

describe("matchRanges", () => {
	it("finds the words typed at the start of the text's words, whatever the case and accents", () => {
		expect(marked("Médecin généraliste", "gene")).toEqual(["géné"]);
		expect(marked("Masseur-kinésithérapeute", "kine")).toEqual(["kiné"]);
		expect(marked("Jean-Pierre Fictif", "FICT")).toEqual(["Fict"]);
	});

	it("marks every word typed, in the text's order, merged when they overlap", () => {
		expect(marked("Dr Jean-Pierre Fictif", "fict jean")).toEqual(["Jean", "Fict"]);
		expect(marked("Hôpital Fictif de Test", "hopital hop")).toEqual(["Hôpital"]);
	});

	it("never marks the inside of a word", () => {
		expect(marked("Lyon", "yon")).toEqual([]);
		expect(matchRanges("Marianne Anne", "anne")).toEqual([[9, 13]]);
		expect(matchRanges("Paris", "")).toEqual([]);
	});

	it("keeps the text's own indexes when a letter folds to several", () => {
		expect(marked("Œil Straße", "stra")).toEqual(["Stra"]);
	});
});
