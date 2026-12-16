import { describe, expect, it } from "vitest";
import {
	formatLetterCode,
	LETTER_CODE_ALPHABET,
	type PostalPlace,
	parseLetterCode,
	postalKey,
	postalLines,
} from "./claim-letter";

const place: PostalPlace = {
	name: "Cabinet Exemple",
	complement: "Bâtiment B",
	street: "1 rue de l’Exemple",
	distribution: null,
	postcode: "99999",
	town: "Exempleville",
};

describe("the code of a letter", () => {
	it("uses no character mistaken for another", () => {
		for (const pair of ["0O", "1I", "1L", "2Z", "5S", "8B", "UV"]) {
			expect(
				[...pair].every((char) => LETTER_CODE_ALPHABET.includes(char)),
				pair,
			).toBe(false);
		}
		expect(new Set(LETTER_CODE_ALPHABET).size).toBe(LETTER_CODE_ALPHABET.length);
	});

	it("is read back as printed, or typed any way", () => {
		expect(formatLetterCode("ACDE3467")).toBe("ACDE-3467");
		for (const typed of ["ACDE-3467", "acde 3467", " acde3467 ", "ACDE–3467"]) {
			expect(parseLetterCode(typed)).toBe("ACDE3467");
		}
		for (const typed of ["", "ACDE346", "ACDE34677", "ACDE346O"]) {
			expect(parseLetterCode(typed)).toBeNull();
		}
	});
});

describe("the address of a letter", () => {
	it("prints what the register holds, once each", () => {
		expect(postalLines(place)).toEqual([
			"Cabinet Exemple",
			"Bâtiment B",
			"1 rue de l’Exemple",
			"99999 Exempleville",
		]);
		expect(postalLines({ ...place, complement: "CABINET  EXEMPLE" })).toEqual([
			"Cabinet Exemple",
			"1 rue de l’Exemple",
			"99999 Exempleville",
		]);
		expect(postalLines({ ...place, street: null, distribution: "BP 12" })).toContain("BP 12");
	});

	it("is none when the post could not deliver it", () => {
		for (const missing of [
			{ street: " " },
			{ postcode: null },
			{ postcode: "999" },
			{ town: "" },
		]) {
			expect(postalLines({ ...place, ...missing }), JSON.stringify(missing)).toBeNull();
		}
	});

	it("stays the same however it is spelled, and changes with the place", () => {
		const key = postalKey(place);
		expect(postalKey({ ...place, street: "1 RUE DE L'EXEMPLE", name: "Autre nom" })).toBe(key);
		expect(postalKey({ ...place, street: "2 rue de l’Exemple" })).not.toBe(key);
		expect(postalKey({ ...place, postcode: "99998" })).not.toBe(key);
	});
});
