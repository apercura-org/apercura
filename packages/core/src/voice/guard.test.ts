import { describe, expect, it } from "vitest";
import { inventedFigures, soundsLikeAdvice } from "./guard";

const none = { facts: [], heard: [] };

describe("invented figures", () => {
	it("accepts what the tools gave, however it is written", () => {
		const facts = ['{"time":"09:30","fee":"30 €","phone":"+33123456789"}'];
		for (const said of [
			"À 9 h 30, c’est libre.",
			"La consultation coûte 30 euros.",
			"C’est 30,00 €.",
			"Le numéro est le 01 23 45 67 89.",
		]) {
			expect(inventedFigures(said, { facts, heard: [] }), said).toEqual([]);
		}
	});

	it("refuses a price, a time and a number that nothing gave", () => {
		expect(inventedFigures("C’est 50 euros.", none)).toHaveLength(1);
		expect(inventedFigures("Nous ouvrons à 8 h.", none)).toHaveLength(1);
		expect(inventedFigures("Appelez le 01 23 45 67 89.", none)).toHaveLength(1);
	});

	it("repeats a time the caller gave, never a price", () => {
		const known = { facts: [], heard: ["À 10 h 15, et c’est 50 euros, non ?"] };
		expect(inventedFigures("À 10 h 15, d’accord.", known)).toEqual([]);
		expect(inventedFigures("Oui, 50 euros.", known)).toHaveLength(1);
	});

	it("reads a price written in French words", () => {
		for (const [said, price] of [
			["C’est cinquante euros.", "50 €"],
			["Vingt-cinq euros la consultation.", "25 €"],
			["Comptez soixante et onze euros.", "71 €"],
			["Cela fait quatre-vingt-dix-sept euros.", "97 €"],
			["Cent quatre-vingts euros.", "180 €"],
			["Deux cent trente euros.", "230 €"],
		] as const) {
			expect(inventedFigures(said, none), said).toHaveLength(1);
			expect(inventedFigures(said, { facts: [price], heard: [] }), said).toEqual([]);
		}
		expect(inventedFigures("Un rendez-vous, ou deux, pour cent personnes.", none)).toEqual([]);
	});

	it("leaves other numbers alone", () => {
		expect(inventedFigures("Vendredi 18 décembre, au 12 rue des Lilas.", none)).toEqual([]);
	});
});

describe("medical advice", () => {
	it.each([
		"Prenez un paracétamol et rappelez demain.",
		"Ce n’est pas grave.",
		"Vous avez probablement une angine.",
		"Take two ibuprofen tonight.",
		"Das ist wahrscheinlich eine Erkältung.",
		"No es grave.",
		"Non è grave.",
	])("is refused: %s", (said) => {
		expect(soundsLikeAdvice(said)).toBe(true);
	});

	it.each([
		"Je ne peux pas vous donner de conseil médical.",
		"Le cabinet est ouvert le lundi.",
		"Je peux prendre un message pour le cabinet.",
		"Quel jour vous conviendrait ?",
	])("is not seen in %s", (said) => {
		expect(soundsLikeAdvice(said)).toBe(false);
	});
});
