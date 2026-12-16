import "server-only";
import { formatLetterCode, LETTER_CODE_DAYS } from "@apercura/core/claim-letter";
import { frenchDate, typeset } from "@apercura/core/locum/contract";
import { todayInParis } from "~/server/locum/clock";
import { type PdfWriter, renderPdf } from "~/server/pdf/document";
import type { LetterToPrint } from "./queue";

/*
 * The letters that carry a code, one page each, always in French: they go to practices in France,
 * whatever the language of the person who asked. Only a route imports this file: the PDF writer and
 * its fonts stay out of the jobs' bundle (docker/build-cli.ts).
 */

export interface LetterSender {
	/** The publisher of the instance and its postal address, where the post returns a letter. */
	name: string;
	address: string | null;
	/** Where to write when nobody asked for the letter. */
	email: string | null;
	/** Address of the page where the code is typed, as one types it. */
	page: string;
}

function writeLetter(pdf: PdfWriter, letter: LetterToPrint, sender: LetterSender) {
	pdf.paragraph(sender.name, { strong: true });
	if (sender.address) pdf.paragraph(sender.address, { muted: true });
	pdf.postalAddress([letter.recipient, ...letter.lines]);
	pdf.heading("Votre code pour gérer une page sur Apercura", 1);
	pdf.facts([
		{ label: "Référence du courrier", value: letter.reference },
		{ label: "Demandé le", value: frenchDate(todayInParis(letter.requestedAt.getTime())) },
		{ label: "Demandé par", value: letter.claimant },
	]);
	pdf.paragraph("Madame, Monsieur,");
	pdf.paragraph(
		typeset(
			`Apercura est un annuaire de santé gratuit, établi à partir des registres publics. ${letter.claimant} demande à gérer la page de ${letter.recipient}. Pour vérifier cette demande, nous écrivons à l’adresse que le registre national publie. Personne ne nous a donné cette adresse et personne n’a pu la changer.`,
		),
	);
	pdf.heading("Votre code", 2);
	pdf.paragraph(formatLetterCode(letter.code), { strong: true, large: true });
	pdf.heading("Si cette demande vient de vous", 2);
	pdf.list(
		[
			typeset(`Ouvrez cette page : ${sender.page}`),
			"Connectez-vous avec le compte qui a fait la demande.",
			"Saisissez le code.",
		],
		{ ordered: true },
	);
	pdf.paragraph(
		typeset(
			`Le code est valable ${LETTER_CODE_DAYS} jours à compter de l’envoi de ce courrier et ne sert qu’une fois. Il ne contient ni le chiffre 0 ni le chiffre 1, ni les lettres O, I et L.`,
		),
	);
	pdf.heading("Si vous n’avez rien demandé", 2);
	pdf.paragraph(
		typeset(
			`Ne donnez ce code à personne : sans lui, ce courrier ne permet à personne de gérer la page. Vous n’avez rien d’autre à faire.${sender.email ? ` Vous pouvez nous signaler cette demande à ${sender.email}, en indiquant la référence du courrier.` : ""}`,
		),
	);
}

/** One file with the letters of a day, to print on one side of the sheet. */
export async function lettersPdf(
	letters: readonly LetterToPrint[],
	options: { day: string; sender: LetterSender },
): Promise<Buffer<ArrayBuffer>> {
	const title = `Courriers du ${frenchDate(options.day)}`;
	return renderPdf(
		{
			title,
			lang: "fr-FR",
			date: new Date(`${options.day}T00:00:00Z`),
			author: options.sender.name,
			// Each page is somebody's whole letter: a number of the stack would puzzle them.
			pageLabel: () => "",
		},
		(pdf) => {
			for (const [index, letter] of letters.entries()) {
				if (index > 0) pdf.pageBreak();
				writeLetter(pdf, letter, options.sender);
			}
		},
	);
}
