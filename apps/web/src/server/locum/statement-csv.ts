import { feeNoteNumber } from "~/lib/locum-statement-schema";
import { csvFile, csvText } from "~/server/csv";
import { decimalComma, PARTY, shortDate } from "./statement-text";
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
