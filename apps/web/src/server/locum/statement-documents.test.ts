import { type StatementDay, type StatementTerms, settleStatement } from "@apercura/core/locum";
import { describe, expect, it } from "vitest";
import { pdfText } from "~/test/pdf-text";
import type { IssuedDocument } from "./issued-documents";
import type { CreditNote, FeeNote } from "./statement-billing";
import { billingCsv, statementsCsv } from "./statement-csv";
import { creditNotePdf, feeNotePdf, statementPdf } from "./statement-documents";
import type { AcceptedStatement } from "./statement-year";
import type { Statement } from "./statements";

/** What the documents print, word for word: they must read the same when downloaded again. */

const days: StatementDay[] = [
	{ date: "2026-11-02", part: "full", feesCents: 123_450, travelCents: 1_250 },
	{ date: "2026-11-03", part: "morning", feesCents: 10_000, travelCents: 0 },
];

function statementOf(
	terms: StatementTerms,
	over: Partial<Statement> = {},
	worked: StatementDay[] = days,
): Statement {
	return {
		id: "11111111-2222-4333-8444-555555555555",
		side: "locum",
		writer: false,
		status: "accepted",
		revision: 4,
		startsOn: "2026-11-02",
		endsOn: "2026-11-03",
		periodOver: true,
		today: "2026-11-10",
		terms,
		agreed: {
			locumShareBps: 7_500,
			travelShareBps: null,
			dailyMinimumCents: null,
			fromContract: false,
		},
		note: "Remise de chèques du 4 novembre.",
		contestReason: null,
		sentAt: new Date("2026-11-04T09:00:00Z"),
		acceptedAt: new Date("2026-11-05T23:30:00Z"),
		worked,
		days: worked.map((day) => ({ date: day.date, part: day.part, amounts: day })),
		settlement: settleStatement(worked, terms),
		settleable: true,
		engagement: {
			id: "66666666-2222-4333-8444-555555555555",
			status: "completed",
			locumName: "Zoé Exemple",
			replacedName: "Camille Modèle",
			organizationName: "Cabinet Modèle",
			addressLine: "1 rue de l’Exemple",
			postcode: "75011",
			town: "Paris",
			timeZone: "Europe/Paris",
		},
		corrects: null,
		correctedBy: null,
		feeNote: {
			mine: true,
			issued: null,
			credits: false,
			credit: null,
			step: "note",
			toCredit: null,
			covering: null,
			others: [],
		},
		...over,
	};
}

const PRACTICE_COLLECTS: StatementTerms = {
	collectedBy: "practice",
	locumShareBps: 7_250,
	travelShareBps: 10_000,
	dailyMinimumCents: 40_000,
};

const noteOf = (statement: Statement, over: Partial<FeeNote["note"]> = {}): FeeNote => ({
	statement,
	replaces: null,
	note: {
		id: "77777777-2222-4333-8444-555555555555",
		statementId: statement.id,
		billingDetailsId: null,
		number: 12,
		replacesId: null,
		creditsId: null,
		issuedOn: "2026-11-06",
		issuerName: "Zoé Exemple",
		issuerSoleTrader: true,
		issuerAddressLine: "2 place du Modèle",
		issuerPostcode: "69001",
		issuerTown: "Lyon",
		issuerSiren: "732829320",
		clientName: "Camille Modèle",
		clientAddressLine: "1 rue de l’Exemple",
		clientPostcode: "75011",
		clientTown: "Paris",
		vat: "care",
		dueOn: "2026-11-30",
		createdAt: new Date("2026-11-06T09:00:00Z"),
		...over,
	},
});

const printed = async (file: Promise<Buffer | null>) => {
	const bytes = await file;
	if (!bytes) throw new Error("No document");
	// Breaks inside amounts and before units are no-break spaces.
	return pdfText(bytes).replaceAll("\u00a0", " ").split("\n");
};

describe("statementPdf", () => {
	it("prints the parties, the calculation and the days", async () => {
		expect(await printed(statementPdf(statementOf(PRACTICE_COLLECTS)))).toEqual([
			"Relevé de rétrocession",
			"Remplaçant",
			"Zoé Exemple",
			"Praticien remplacé",
			"Camille Modèle",
			"Lieu du remplacement",
			"1 rue de l’Exemple, 75011 Paris",
			"Période",
			"Du 2 novembre 2026 au 3 novembre 2026",
			"Honoraires encaissés par",
			"Camille Modèle",
			"Envoyé le",
			"4 novembre 2026",
			"Accepté le",
			"6 novembre 2026",
			"État",
			"Accepté par les deux parties",
			"Camille Modèle doit 1 107,51 € à Zoé Exemple.",
			"Calcul",
			"Ligne",
			"Montant",
			"Honoraires encaissés",
			"1 334,50 €",
			"Part du remplaçant sur les honoraires : 72,5 %",
			"967,51 €",
			"Indemnités de déplacement encaissées",
			"12,50 €",
			"Part du remplaçant sur les indemnités : 100 %",
			"12,50 €",
			"Complément au minimum garanti de 400,00 € par journée",
			"127,50 €",
			"Total revenant au remplaçant",
			"1 107,51 €",
			"Total revenant au praticien remplacé",
			"239,49 €",
			"Ces conditions diffèrent de celles du remplacement sur Apercura (part des honoraires : 75 % ;",
			"minimum par journée : aucun).",
			"Jours travaillés",
			"Jour",
			"Présence",
			"Honoraires",
			"Déplacements",
			"lundi 2 novembre 2026",
			"Journée",
			"1 234,50 €",
			"12,50 €",
			"mardi 3 novembre 2026",
			"Matin",
			"100,00 €",
			"0,00 €",
			"Total",
			"1 334,50 €",
			"12,50 €",
			"Note comptable",
			"Remise de chèques du 4 novembre.",
			"Sommes totales par jour, déclarées par Camille Modèle. Apercura ne les vérifie pas. Ce document ne",
			"contient aucune donnée de patient.",
			"Relevé 11111111-2222-4333-8444-555555555555",
			"Page 1 sur 1",
		]);
	});

	it("has nothing to print for a draft", async () => {
		expect(
			await statementPdf(statementOf(PRACTICE_COLLECTS, { status: "draft", sentAt: null })),
		).toBeNull();
	});
});

describe("feeNotePdf", () => {
	it("prints the locum's note, with the exemption of care", async () => {
		expect(await printed(feeNotePdf(noteOf(statementOf(PRACTICE_COLLECTS))))).toEqual([
			"Note d’honoraires RET-0012",
			"Numéro",
			"RET-0012",
			"Date d’émission",
			"6 novembre 2026",
			"Période du remplacement",
			"Du 2 novembre 2026 au 3 novembre 2026",
			"À régler au plus tard le",
			"30 novembre 2026",
			"Émetteur",
			"Nom",
			"Zoé Exemple, EI",
			"Adresse",
			"2 place du Modèle, 69001 Lyon",
			"SIREN",
			"732 829 320",
			"Destinataire",
			"Nom",
			"Camille Modèle",
			"Adresse",
			"1 rue de l’Exemple, 75011 Paris",
			"Détail",
			"Honoraires du remplacement de Camille Modèle par Zoé Exemple.",
			"Désignation",
			"Montant",
			"Total des honoraires encaissés",
			"1 334,50 €",
			"Part revenant à l’émetteur : 72,5 %",
			"967,51 €",
			"Total des indemnités de déplacement encaissées",
			"12,50 €",
			"Part revenant à l’émetteur : 100 %",
			"12,50 €",
			"Complément au titre du minimum garanti par journée",
			"127,50 €",
			"Somme due",
			"1 107,51 €",
			"Exonéré de TVA : article 261, 4, 1° du code général des impôts.",
			"Ce document ne contient aucune donnée de patient.",
			"Note d’honoraires RET-0012",
			"Page 1 sur 1",
		]);
	});

	it("prints the practice's note on its own share", async () => {
		const collected = statementOf(
			{
				collectedBy: "locum",
				locumShareBps: 8_000,
				travelShareBps: null,
				dailyMinimumCents: null,
			},
			{},
			days.map((day) => ({ ...day, travelCents: 0 })),
		);
		const text = await printed(
			feeNotePdf(noteOf(collected, { vat: "occasional", issuerSoleTrader: false, dueOn: null })),
		);
		expect(text).toContain("Part revenant à l’émetteur : 20 %");
		expect(text).toContain("266,90 €");
		expect(text.join(" ")).toContain(
			"Non soumis à la TVA : remplacement occasionnel, déclaré comme tel par l’émetteur",
		);
		expect(text.join(" ")).not.toContain("À régler");
		expect(text.join(" ")).not.toContain(", EI");
	});
});

describe("creditNotePdf", () => {
	const credit = (over: Partial<CreditNote> = {}): CreditNote => ({
		statement: statementOf(PRACTICE_COLLECTS, { status: "superseded" }),
		note: {
			...noteOf(statementOf(PRACTICE_COLLECTS)).note,
			number: 13,
			creditsId: "88888888-2222-4333-8444-555555555555",
			issuedOn: "2026-12-01",
			dueOn: null,
		},
		credits: { number: 12, issuedOn: "2026-11-06" },
		// The first of December in Paris.
		correctedAt: new Date("2026-11-30T23:30:00Z"),
		...over,
	});

	it("names the note it cancels, and takes back its whole amount", async () => {
		const lines = await printed(creditNotePdf(credit()));
		expect(lines.slice(0, 7)).toEqual([
			"Avoir RET-0013",
			"Numéro",
			"RET-0013",
			"Date d’émission",
			"1 décembre 2026",
			"Période du remplacement",
			"Du 2 novembre 2026 au 3 novembre 2026",
		]);
		const text = lines.join(" ");
		expect(text).toContain(
			"Cet avoir annule en totalité la note d’honoraires RET-0012 du 6 novembre 2026.",
		);
		expect(text).toContain(
			"Motif : relevé corrigé, accepté par les deux parties le 1 décembre 2026.",
		);
		expect(text).toContain("Nom Zoé Exemple, EI");
		expect(text).toContain("732 829 320");
		expect(text).toContain("Nom Camille Modèle");
		expect(text).toMatch(/Montant de l’avoir [-−]1 107,51 €/);
		expect(text).toContain("Exonéré de TVA : article 261, 4, 1° du code général des impôts.");
		expect(text).not.toContain("À régler");
	});

	it("says nothing of a reason it does not know", async () => {
		const text = (await printed(creditNotePdf(credit({ correctedAt: null })))).join(" ");
		expect(text).not.toContain("Motif");
	});
});

describe("billingCsv", () => {
	const row = (over: Partial<IssuedDocument>): IssuedDocument => ({
		id: "99999999-2222-4333-8444-555555555555",
		number: 12,
		issuedOn: "2026-11-06",
		billingDetailsId: null,
		issuerName: "Zoé Exemple",
		clientName: "=1+1",
		statementId: "11111111-2222-4333-8444-555555555555",
		engagementId: "66666666-2222-4333-8444-555555555555",
		month: null,
		startsOn: "2026-11-02",
		endsOn: "2026-11-03",
		aboutNumber: null,
		cancelled: true,
		kind: "note",
		side: "locum",
		cents: 110_751,
		netCents: 110_751,
		...over,
	});

	it("takes the credit notes back, so that the last column adds up", () => {
		const [header, ...lines] = billingCsv([
			row({}),
			row({ number: 13, kind: "credit", aboutNumber: 12, netCents: -110_751 }),
			row({ number: 14, cents: 90_000, netCents: 90_000, cancelled: false }),
		]).split("\r\n");
		expect(header?.split(";")).toHaveLength(10);
		expect(lines).toEqual([
			"RET-0012;Note d’honoraires;06/11/2026;Zoé Exemple;'=1+1;02/11/2026;03/11/2026;;1107,51;1107,51",
			"RET-0013;Avoir;06/11/2026;Zoé Exemple;'=1+1;02/11/2026;03/11/2026;RET-0012;-1107,51;-1107,51",
			"RET-0014;Note d’honoraires;06/11/2026;Zoé Exemple;'=1+1;02/11/2026;03/11/2026;;900,00;900,00",
			"",
		]);
	});
});

describe("statementsCsv", () => {
	const row: AcceptedStatement = {
		id: "11111111-2222-4333-8444-555555555555",
		startsOn: "2026-11-02",
		endsOn: "2026-11-03",
		countedOn: "2026-11-05",
		collectedBy: "practice",
		dueCents: 123_456,
		dueFrom: "practice",
		feesCents: 150_000,
		travelCents: 0,
		locumName: '=HYPERLINK("https://example.test";"Zoé")',
		replacedName: "Camille Modèle",
		locumCents: 160_000,
		practiceCents: -10_000,
		otherKey: "x",
		otherName: "x",
		noteNumber: 12,
	};

	it("writes what a French spreadsheet opens: BOM, semicolons, decimal commas", () => {
		const [header, line, end] = statementsCsv([row]).split("\r\n");
		expect(header?.charCodeAt(0)).toBe(0xfeff);
		expect(header?.split(";")).toHaveLength(13);
		expect(line).toBe(
			`05/11/2026;02/11/2026;03/11/2026;"'=HYPERLINK(""https://example.test"";""Zoé"")";Camille Modèle;Praticien remplacé;1500,00;0,00;1600,00;-100,00;1234,56;Praticien remplacé;RET-0012`,
		);
		expect(end).toBe("");
	});
});
