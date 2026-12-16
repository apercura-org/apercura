import { describe, expect, it } from "vitest";
import { csvText } from "./csv";

describe("csvText", () => {
	it.each([
		["=1+1", "'=1+1"],
		["+33 1", "'+33 1"],
		["-2", "'-2"],
		["@SUM(A1)", "'@SUM(A1)"],
		["\t=1+1", "'=1+1"],
		["\r\n=1+1", "'=1+1"],
		["a;b", '"a;b"'],
		['dit "Zoé"', '"dit ""Zoé"""'],
		["Zoé\nExemple", "Zoé Exemple"],
		["O’Exemple", "O’Exemple"],
	])("writes %j as a text cell", (typed, cell) => {
		expect(csvText(typed)).toBe(cell);
	});
});
