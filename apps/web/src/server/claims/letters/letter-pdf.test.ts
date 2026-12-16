import { describe, expect, it } from "vitest";
import { pdfText } from "~/test/pdf-text";
import { type LetterSender, lettersPdf } from "./letter-pdf";
import type { LetterToPrint } from "./queue";

const SENDER: LetterSender = {
	name: "Association Exemple",
	address: "3 rue de l’Essai, 99999 Exempleville",
	email: "contact@apercura.example",
	page: "apercura.example/fr/pro/courrier",
};

const LETTER: LetterToPrint = {
	reference: "0B6F6F5E",
	recipient: "Zoë Martin",
	lines: ["Cabinet Exemple", "1 rue de l’Exemple", "99999 Exempleville"],
	code: "ACDEFGHJ",
	claimant: "Camille Essai",
	requestedAt: new Date("2026-11-05T09:00:00Z"),
};

/** The text on one line: a paragraph is drawn over several, and French spaces do not break. */
async function read(letters: LetterToPrint[], sender = SENDER) {
	const file = await lettersPdf(letters, { day: "2026-11-05", sender });
	return {
		text: pdfText(file).replace(/\s+/g, " "),
		source: file.toString("latin1"),
		pages: file.toString("latin1").match(/\/Type \/Page\n/g)?.length ?? 0,
	};
}

describe("lettersPdf", () => {
	it("says who asked, for which page, the code and where to type it", async () => {
		const { text, pages } = await read([LETTER]);
		expect(pages).toBe(1);
		for (const part of [
			"Association Exemple",
			"3 rue de l’Essai, 99999 Exempleville",
			"Zoë Martin Cabinet Exemple 1 rue de l’Exemple 99999 Exempleville",
			"0B6F6F5E",
			"5 novembre 2026",
			"Camille Essai demande à gérer la page de Zoë Martin.",
			"ACDE-FGHJ",
			"apercura.example/fr/pro/courrier",
			"valable 30 jours",
			"Si vous n’avez rien demandé",
			"contact@apercura.example",
		]) {
			expect(text).toContain(part);
		}
	});

	it("gives each letter its own page, and its own code only", async () => {
		const { text, pages } = await read([
			LETTER,
			{ ...LETTER, reference: "F9C702D1", recipient: "Igor Essai", code: "TWXY3467" },
		]);
		expect(pages).toBe(2);
		const second = text.slice(text.lastIndexOf("Association Exemple"));
		expect(second).toContain("TWXY-3467");
		expect(second).toContain("F9C702D1");
		expect(second).not.toContain("ACDE-FGHJ");
	});

	it("stays on one page with the longest names and addresses", async () => {
		const long =
			"Maison de santé pluriprofessionnelle de la vallée de l’Exemple et de ses environs";
		const { pages } = await read([
			{
				...LETTER,
				recipient: long,
				claimant: "Maximilienne-Alexandrine ".repeat(4).slice(0, 80),
				lines: [
					long,
					"Bâtiment C, escalier 12, deuxième étage, porte de gauche",
					"128 bis avenue du Général de la Démonstration",
					"BP 90012",
					"99999 Saint-Exemple-sur-l’Essai-les-Bains",
				],
			},
		]);
		expect(pages).toBe(1);
	});

	it("carries nothing that follows its reader: no link, and no code in an address", async () => {
		const { text, source } = await read([LETTER]);
		expect(source).not.toContain("/URI");
		expect(text).not.toMatch(/[?&]\w+=/);
		expect(text.match(/ACDE-?FGHJ/g)).toHaveLength(1);
	});

	it("leaves out the contact and the address an instance did not give", async () => {
		const { text } = await read([LETTER], { ...SENDER, address: null, email: null });
		expect(text).not.toContain("signaler");
		expect(text).not.toContain("null");
	});
});
