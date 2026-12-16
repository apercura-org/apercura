import "server-only";
import { FULL_SHARE_BPS } from "@apercura/core/retrocession";
import { feeNoteNumber, type VatGround } from "~/lib/locum-statement-schema";
import { type PdfFact, type PdfWriter, renderPdf } from "~/server/pdf/document";
import type { CreditNote, FeeNote } from "./statement-billing";
import {
	DOCUMENT,
	euros,
	frenchDate,
	frenchDay,
	frenchPeriod,
	NO_PATIENT_DATA,
	PART,
	PARTY,
	pageLabel,
	percent,
	STATUS,
	VAT,
} from "./statement-text";
import type { Statement } from "./statements";

/* The printed statement and fee note: `renderPdf` with the words of `statement-text.ts`. */

const LANG = "fr-FR";
const AMOUNT = { header: "Montant", width: 1, align: "right" } as const;

const instantDay = (instant: Date, timeZone: string) =>
	frenchDate(new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short" }).format(instant));

/** How the fees were shared, one line per step, as both documents print it. */
function shareRows(statement: Statement): [string, string][] {
	const { settlement, terms } = statement;
	if (!settlement) return [];
	const { fees, travel, topUpCents, total } = settlement;
	return [
		["Honoraires encaissés", euros(fees.totalCents)],
		...(terms.locumShareBps === null
			? []
			: ([
					[
						`Part du remplaçant sur les honoraires : ${percent(terms.locumShareBps)}`,
						euros(fees.locumCents),
					],
				] as [string, string][])),
		...(travel
			? ([
					["Indemnités de déplacement encaissées", euros(travel.totalCents)],
					[
						`Part du remplaçant sur les indemnités : ${percent(terms.travelShareBps ?? 0)}`,
						euros(travel.locumCents),
					],
				] as [string, string][])
			: []),
		...(terms.dailyMinimumCents === null
			? []
			: ([
					[
						`Complément au minimum garanti de ${euros(terms.dailyMinimumCents)} par journée`,
						euros(topUpCents),
					],
				] as [string, string][])),
		["Total revenant au remplaçant", euros(total.locumCents)],
		["Total revenant au praticien remplacé", euros(total.ownerCents)],
	];
}

/** A sent statement as a document. A draft is nobody else's business yet: it has none. */
export async function statementPdf(statement: Statement) {
	const { status, sentAt } = statement;
	if (status === "draft" || !sentAt) return null;
	const { engagement, settlement, terms, agreed } = statement;
	const names = { locum: engagement.locumName, practice: engagement.replacedName };
	const town = [engagement.postcode, engagement.town].filter(Boolean).join(" ");
	const address = [engagement.addressLine, town].filter(Boolean).join(", ");
	const facts: PdfFact[] = [
		{ label: PARTY.locum, value: names.locum },
		{ label: PARTY.practice, value: names.practice },
		...(address ? [{ label: "Lieu du remplacement", value: address }] : []),
		{ label: "Période", value: frenchPeriod(statement.startsOn, statement.endsOn) },
		{ label: "Honoraires encaissés par", value: names[terms.collectedBy] },
		{ label: "Envoyé le", value: instantDay(sentAt, engagement.timeZone) },
		...(statement.acceptedAt
			? [{ label: "Accepté le", value: instantDay(statement.acceptedAt, engagement.timeZone) }]
			: []),
		{ label: "État", value: STATUS[status] },
	];
	const travels = statement.worked.some((day) => day.travelCents > 0);
	const changed = [
		terms.locumShareBps !== agreed.locumShareBps
			? `part des honoraires : ${agreed.locumShareBps === null ? "aucune" : percent(agreed.locumShareBps)}`
			: null,
		terms.dailyMinimumCents !== agreed.dailyMinimumCents
			? `minimum par journée : ${agreed.dailyMinimumCents === null ? "aucun" : euros(agreed.dailyMinimumCents)}`
			: null,
	].filter((line) => line !== null);

	return renderPdf(
		{
			title: "Relevé de rétrocession",
			lang: LANG,
			date: statement.acceptedAt ?? sentAt,
			reference: `Relevé ${statement.id}`,
			pageLabel,
		},
		(pdf) => {
			pdf.heading("Relevé de rétrocession");
			pdf.facts(facts);
			if (statement.corrects?.acceptedAt) {
				pdf.paragraph(
					`Ce relevé corrige et, une fois accepté, remplace celui accepté le ${instantDay(statement.corrects.acceptedAt, engagement.timeZone)}.`,
				);
			}
			if (settlement) {
				pdf.paragraph(
					settlement.due
						? `${names[settlement.due.from]} doit ${euros(settlement.due.cents)} à ${names[settlement.due.to]}.`
						: "Aucune somme n’est due entre les parties.",
					{ strong: true },
				);
			}
			pdf.heading("Calcul", 2);
			pdf.table({
				summary: "Partage des sommes encaissées",
				columns: [{ header: "Ligne", width: 3 }, AMOUNT],
				rows: shareRows(statement),
			});
			if (changed.length > 0) {
				pdf.paragraph(
					`Ces conditions diffèrent de celles du remplacement sur Apercura (${changed.join(" ; ")}).`,
				);
			}
			pdf.heading("Jours travaillés", 2);
			if (statement.worked.length === 0) {
				pdf.paragraph("Aucun jour travaillé sur la période.");
			} else {
				pdf.table({
					summary: "Sommes encaissées par jour",
					columns: [
						{ header: "Jour", width: 2.4 },
						{ header: "Présence", width: 1 },
						{ header: "Honoraires", width: 1.1, align: "right" },
						...(travels ? [{ header: "Déplacements", width: 1.1, align: "right" } as const] : []),
					],
					rows: statement.worked.map((day) => [
						frenchDay(day.date),
						PART[day.part],
						euros(day.feesCents),
						...(travels ? [euros(day.travelCents)] : []),
					]),
					total: [
						"Total",
						"",
						euros(settlement?.fees.totalCents ?? 0),
						...(travels ? [euros(settlement?.travel?.totalCents ?? 0)] : []),
					],
				});
			}
			if (statement.note) {
				pdf.heading("Note comptable", 2);
				pdf.paragraph(statement.note);
			}
			pdf.paragraph(
				`Sommes totales par jour, déclarées par ${names[terms.collectedBy]}. Apercura ne les vérifie pas. ${NO_PATIENT_DATA}`,
				{ muted: true },
			);
		},
	);
}

/** How the sum due to the issuer of a note was worked out, and what it is for. */
function dueOf(statement: Statement) {
	const { settlement, terms, engagement } = statement;
	const due = settlement?.due;
	if (!due) return null;
	const share =
		due.to === "locum" ? terms.locumShareBps : FULL_SHARE_BPS - (terms.locumShareBps ?? 0);
	const travelShare =
		due.to === "locum" ? terms.travelShareBps : FULL_SHARE_BPS - (terms.travelShareBps ?? 0);
	const own = due.to === "locum" ? ("locumCents" as const) : ("ownerCents" as const);
	// The issuer holds the money when the guarantee exceeds it: only the balance is billed.
	const collected = terms.collectedBy === due.to;
	const { fees, travel, topUpCents, total } = settlement;
	const sign = due.to === "locum" ? 1 : -1;
	const rows: [string, string][] = [
		["Total des honoraires encaissés", euros(fees.totalCents)],
		...(share === null
			? []
			: ([[`Part revenant à l’émetteur : ${percent(share)}`, euros(fees[own])]] as [
					string,
					string,
				][])),
		...(travel
			? ([
					["Total des indemnités de déplacement encaissées", euros(travel.totalCents)],
					[`Part revenant à l’émetteur : ${percent(travelShare ?? 0)}`, euros(travel[own])],
				] as [string, string][])
			: []),
		...(topUpCents > 0
			? ([
					[
						`${due.to === "locum" ? "Complément" : "Déduction"} au titre du minimum garanti par journée`,
						euros(sign * topUpCents),
					],
				] as [string, string][])
			: []),
		...(collected
			? ([
					["Total revenant à l’émetteur", euros(total[own])],
					["Sommes déjà encaissées par l’émetteur", euros(-total.totalCents)],
				] as [string, string][])
			: []),
	];
	return {
		rows,
		cents: due.cents,
		what:
			due.to === "locum"
				? `Honoraires du remplacement de ${engagement.replacedName} par ${engagement.locumName}.`
				: `Part des honoraires conservée par le praticien remplacé, pour le remplacement de ${engagement.replacedName} par ${engagement.locumName}.`,
	};
}

const address = (line: string, postcode: string, town: string) => `${line}, ${postcode} ${town}`;

/** Who a document is from and to, as copied the day it was issued. */
function printParties(pdf: PdfWriter, note: FeeNote["note"]) {
	pdf.heading("Émetteur", 2);
	pdf.facts([
		{ label: "Nom", value: note.issuerSoleTrader ? `${note.issuerName}, EI` : note.issuerName },
		{
			label: "Adresse",
			value: address(note.issuerAddressLine, note.issuerPostcode, note.issuerTown),
		},
		{ label: "SIREN", value: note.issuerSiren.replace(/(\d{3})(?=\d)/g, "$1 ") },
	]);
	pdf.heading("Destinataire", 2);
	pdf.facts([
		{ label: "Nom", value: note.clientName },
		{
			label: "Adresse",
			value: address(note.clientAddressLine, note.clientPostcode, note.clientTown),
		},
	]);
}

/** The fee note, from the copy made the day it was issued. */
export async function feeNotePdf({ statement, note, replaces }: FeeNote) {
	const due = dueOf(statement);
	if (!due) return null;
	const number = feeNoteNumber(note.number);
	return renderPdf(
		{
			title: `Note d’honoraires ${number}`,
			lang: LANG,
			date: new Date(`${note.issuedOn}T00:00:00Z`),
			author: note.issuerName,
			reference: `Note d’honoraires ${number}`,
			pageLabel,
		},
		(pdf) => {
			pdf.heading(`Note d’honoraires ${number}`);
			pdf.facts([
				{ label: "Numéro", value: number },
				{ label: "Date d’émission", value: frenchDate(note.issuedOn) },
				{
					label: "Période du remplacement",
					value: frenchPeriod(statement.startsOn, statement.endsOn),
				},
				...(note.dueOn
					? [{ label: "À régler au plus tard le", value: frenchDate(note.dueOn) }]
					: []),
			]);
			if (replaces?.number) {
				pdf.paragraph(
					`Cette note annule et remplace la note ${feeNoteNumber(replaces.number)} du ${frenchDate(replaces.issuedOn)}.`,
					{ strong: true },
				);
			}
			printParties(pdf, note);
			pdf.heading("Détail", 2);
			pdf.paragraph(due.what);
			pdf.table({
				summary: "Détail de la somme due",
				columns: [{ header: "Désignation", width: 3 }, AMOUNT],
				rows: due.rows,
				total: ["Somme due", euros(due.cents)],
			});
			pdf.paragraph(VAT[note.vat as VatGround]);
			pdf.paragraph(NO_PATIENT_DATA, { muted: true });
		},
	);
}

/**
 * The credit note that cancels a fee note, whole: it names that note by its number and its date,
 * and repeats what it was for (BOI-TVA-DECLA-30-20-20-20, § 220).
 */
export async function creditNotePdf({ statement, note, credits, correctedAt }: CreditNote) {
	const due = dueOf(statement);
	if (!due) return null;
	const number = feeNoteNumber(note.number);
	const credited = `la note d’honoraires ${feeNoteNumber(credits.number)} du ${frenchDate(credits.issuedOn)}`;
	const title = `${DOCUMENT.credit} ${number}`;
	return renderPdf(
		{
			title,
			lang: LANG,
			date: new Date(`${note.issuedOn}T00:00:00Z`),
			author: note.issuerName,
			reference: title,
			pageLabel,
		},
		(pdf) => {
			pdf.heading(title);
			pdf.facts([
				{ label: "Numéro", value: number },
				{ label: "Date d’émission", value: frenchDate(note.issuedOn) },
				{
					label: "Période du remplacement",
					value: frenchPeriod(statement.startsOn, statement.endsOn),
				},
			]);
			pdf.paragraph(`Cet avoir annule en totalité ${credited}.`, { strong: true });
			if (correctedAt) {
				pdf.paragraph(
					`Motif : relevé corrigé, accepté par les deux parties le ${instantDay(correctedAt, statement.engagement.timeZone)}.`,
				);
			}
			printParties(pdf, note);
			pdf.heading("Détail", 2);
			pdf.paragraph(due.what);
			pdf.table({
				summary: "Somme annulée",
				columns: [{ header: "Désignation", width: 3 }, AMOUNT],
				rows: [[`Annulation de ${credited}`, euros(-due.cents)]],
				total: ["Montant de l’avoir", euros(-due.cents)],
			});
			pdf.paragraph(VAT[note.vat as VatGround]);
			pdf.paragraph(NO_PATIENT_DATA, { muted: true });
		},
	);
}
