import { feeNoteNumber } from "~/lib/locum-statement-schema";
import { csvFile, csvText } from "~/server/csv";
import type { IssuedDocument } from "./issued-documents";
import { DOCUMENT, decimalComma, PARTY, shortDate } from "./statement-text";
import type { AcceptedStatement } from "./statement-year";

const COLUMNS: readonly [string, (row: AcceptedStatement) => string][] = [
	["Accepté le", (row) => shortDate(row.countedOn)],
	["Premier jour", (row) => shortDate(row.startsOn)],
	["Dernier jour", (row) => shortDate(row.endsOn)],
	["Remplaçant", (row) => csvText(row.locumName)],
	["Praticien remplacé", (row) => csvText(row.replacedName)],
	["Honoraires encaissés par", (row) => PARTY[row.collectedBy]],
	["Honoraires", (row) => decimalComma(row.feesCents)],
	["Indemnités de déplacement", (row) => decimalComma(row.travelCents)],
	["Revient au remplaçant", (row) => decimalComma(row.locumCents)],
	["Revient au praticien remplacé", (row) => decimalComma(row.practiceCents)],
	["Somme due", (row) => decimalComma(row.dueCents)],
	["Due par", (row) => (row.dueFrom ? PARTY[row.dueFrom] : "")],
	["Note d’honoraires", (row) => (row.noteNumber ? feeNoteNumber(row.noteNumber) : "")],
];

/** The accepted statements of a year for an accountant: UTF-8, semicolons, decimal commas. */
export function statementsCsv(rows: readonly AcceptedStatement[]): string {
	return csvFile([
		COLUMNS.map(([header]) => header),
		...rows.map((row) => COLUMNS.map(([, cell]) => cell(row))),
	]);
}

const BILLING_COLUMNS: readonly [string, (row: IssuedDocument) => string][] = [
	["Numéro", (row) => feeNoteNumber(row.number)],
	["Nature", (row) => DOCUMENT[row.kind]],
	["Établi le", (row) => shortDate(row.issuedOn)],
	["Émetteur", (row) => csvText(row.issuerName)],
	["Destinataire", (row) => csvText(row.clientName)],
	["Premier jour", (row) => shortDate(row.startsOn)],
	["Dernier jour", (row) => shortDate(row.endsOn)],
	["Annule", (row) => (row.aboutNumber ? feeNoteNumber(row.aboutNumber) : "")],
	["Montant", (row) => decimalComma(row.kind === "credit" ? -row.cents : row.cents)],
	["Montant net de ce qu’il annule", (row) => decimalComma(row.netCents)],
];

/**
 * The fee notes and the credit notes of a year, on which the last column adds up to the sum
 * billed: an older note that replaces another at once is printed in full and counts the difference.
 */
export function billingCsv(rows: readonly IssuedDocument[]): string {
	return csvFile([
		BILLING_COLUMNS.map(([header]) => header),
		...rows.map((row) => BILLING_COLUMNS.map(([, cell]) => cell(row))),
	]);
}
