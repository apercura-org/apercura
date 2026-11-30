import { describe, expect, it } from "vitest";
import {
	allowedEdits,
	editDistance,
	letterMask,
	TypoIndex,
	TypoStartIndex,
} from "./typo-tolerance";

describe("editDistance", () => {
	it("counts insertions, deletions, substitutions and swaps of neighbours", () => {
		expect(editDistance("spittal", "spital", 2)).toBe(1);
		expect(editDistance("farmcia", "farmacia", 2)).toBe(1);
		expect(editDistance("kardiologue", "cardiologue", 2)).toBe(1);
		expect(editDistance("kinderartz", "kinderarzt", 2)).toBe(1);
		expect(editDistance("dermatolog", "dermatologue", 2)).toBe(2);
		expect(editDistance("same", "same", 0)).toBe(0);
	});

	it("never lets the letter sets reject a pair within the edits allowed", () => {
		const differing = (a: string, b: string) =>
			(letterMask(a) ^ letterMask(b)).toString(2).replaceAll("0", "").length;
		// A substitution changes at most two letters of the set, a swap none.
		expect(differing("medina", "medica")).toBeLessThanOrEqual(2);
		expect(differing("kinderartz", "kinderarzt")).toBe(0);
		expect(differing("kardiologue", "cardiologue")).toBe(2);
	});

	it("stops past the edits allowed", () => {
		expect(editDistance("cardiologue", "pharmacie", 2)).toBe(3);
		expect(editDistance("abc", "abcdefgh", 1)).toBe(2);
	});
});

describe("allowedEdits", () => {
	it("tolerates nothing in short words, one edit from 7 letters, two from 8 and 9", () => {
		// "Artz" / "Arzt", "Medina" / "médica": names, not typos.
		expect(allowedEdits(4, 4)).toBe(0);
		expect(allowedEdits(6, 6)).toBe(0);
		expect(allowedEdits(4, 7)).toBe(0);
		expect(allowedEdits(7, 6)).toBe(1);
		expect(allowedEdits(7, 8)).toBe(1);
		expect(allowedEdits(8, 8)).toBe(1);
		expect(allowedEdits(8, 9)).toBe(2);
		expect(allowedEdits(11, 10)).toBe(2);
	});
});

describe("TypoIndex", () => {
	const index = new TypoIndex<string>([
		["cardiologue", "cardio"],
		["dermatologue", "derma"],
		["medecin generaliste", "gp"],
		["pharmacie", "pharmacy"],
		["pharmacien", "pharmacist"],
	]);

	it("reads a near spelling, word by word, or the start of a long last word", () => {
		expect(index.closest(["cardilogue"])).toEqual(["cardio"]);
		expect(index.closest(["medecin generalist"])).toEqual(["gp"]);
		expect(index.closest(["medcin generaliste"])).toEqual(["gp"]);
		expect(index.closest(["dermatolo"])).toEqual(["derma"]);
	});

	it("keeps every target of a tie, and none when nothing is close enough", () => {
		// "pharmacei" is one swap from "pharmacie", two edits from "pharmacien": the closest wins.
		expect(index.closest(["pharmacei"])).toEqual(["pharmacy"]);
		// "pharmaciex" is one edit from both.
		expect(index.closest(["pharmaciex"])).toEqual(["pharmacy", "pharmacist"]);
		expect(index.closest(["dupont"])).toEqual([]);
		expect(index.closest(["generaliste"])).toEqual([]);
	});
});

describe("TypoStartIndex", () => {
	const index = new TypoStartIndex<string>([
		["cardiologue", "cardio"],
		["chirurgien dentiste", "dentist"],
	]);

	it("reads the words being typed as starts of a key's words, a typo or two away", () => {
		expect(index.closest(["cardilo"])).toEqual(["cardio"]);
		expect(index.closest(["dentsite"])).toEqual(["dentist"]);
		expect(index.closest(["chir", "dentsit"])).toEqual(["dentist"]);
	});

	it("never reads a short word with a typo", () => {
		expect(index.closest(["cardo"])).toEqual([]);
		expect(index.closest(["xyz"])).toEqual([]);
	});
});
