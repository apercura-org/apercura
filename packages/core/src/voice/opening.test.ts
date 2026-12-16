import { describe, expect, it } from "vitest";
import { disclosesAssistant } from "./opening";

describe("the opening sentence", () => {
	it("says in its first words that an automated assistant speaks", () => {
		expect(
			disclosesAssistant("Bonjour, un assistant automatique vous répond pour le cabinet.", "fr"),
		).toBe(true);
		expect(disclosesAssistant("Bonjour, cabinet du docteur Exemple, j’écoute.", "fr")).toBe(false);
	});

	it("refuses a disclosure that comes too late", () => {
		const late =
			"Bonjour et bienvenue au cabinet médical du centre de la ville d’Exemple, un assistant automatique vous répond.";
		expect(disclosesAssistant(late, "fr")).toBe(false);
	});

	it("asks for it in the language of the call", () => {
		expect(disclosesAssistant("Hello, an automated assistant is speaking.", "fr")).toBe(false);
		expect(disclosesAssistant("Hello, an automated assistant is speaking.", "en")).toBe(true);
	});
});
