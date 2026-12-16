import "server-only";
import { createHash } from "node:crypto";
import {
	type ContractContent,
	type ContractDocument,
	type ContractSide,
	contractDocument,
	frenchDate,
	isStudent,
	typeset,
} from "@apercura/core/locum/contract";
import { type PdfWriter, renderPdf } from "~/server/pdf/document";

/*
 * The replacement contract as a PDF, always in French as its text is. The same content, reference
 * and date give the same bytes: the hash a person signs can be computed again.
 */

/** One electronic signature, as the last page lists it. */
export interface PrintedSignature {
	side: ContractSide;
	name: string;
	at: Date;
	mfaVerifiedAt: Date;
}

/** What identifies a stored contract; the public generator's has none. */
interface Identity {
	reference: string;
	version: number;
}

const PARTY: Record<ContractSide, string> = {
	practice: "Le Titulaire",
	locum: "Le Remplaçant",
};

export const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** "2 novembre 2026 à 14:05:09 (UTC)". */
function frenchInstant(at: Date): string {
	const [date = "", time = ""] = at.toISOString().split("T");
	return `${frenchDate(date)} à ${time.slice(0, 8)} (UTC)`;
}

function writeContract(pdf: PdfWriter, contract: ContractDocument, identity: Identity | null) {
	pdf.heading(contract.title, 1);
	if (identity) {
		pdf.facts([
			{ label: "Référence", value: identity.reference },
			{ label: "Version", value: String(identity.version) },
		]);
	}
	for (const block of contract.blocks) {
		if (block.kind === "heading") pdf.heading(block.text, 2);
		else if (block.kind === "list") pdf.list(block.items);
		else if (block.kind === "facts") pdf.facts(block.facts);
		else {
			// "Optional clause" stays on the page of the clause.
			if (block.tone === "strong") pdf.reserve(60);
			pdf.paragraph(block.text, {
				strong: block.tone === "strong",
				muted: block.tone === "muted",
			});
		}
	}
}

function writePaperSignatures(pdf: PdfWriter) {
	pdf.reserve(200);
	pdf.heading("Signatures", 2);
	pdf.paragraph(
		typeset(
			"Pour signer sur papier : imprimez ce document en deux exemplaires. Chaque partie indique le lieu et la date, puis signe.",
		),
		{ muted: true },
	);
	for (const side of ["practice", "locum"] as const) {
		pdf.facts([
			{
				label: PARTY[side],
				value: "Fait à ........................................ le ....................",
			},
			{ label: "Signature", value: "........................................" },
		]);
	}
}

function writeSignaturePage(
	pdf: PdfWriter,
	contract: ContractDocument,
	identity: Identity,
	signed: { documentSha256: string; signatures: readonly PrintedSignature[] },
	student: boolean,
) {
	pdf.pageBreak();
	pdf.heading("Page de signature", 2);
	pdf.paragraph(
		typeset(
			"Les deux parties ont signé ce document par une signature électronique simple, au sens de l’article 25 du règlement (UE) n° 910/2014 (eIDAS). Ce n’est pas une signature électronique qualifiée : elle n’est pas présumée fiable, et les éléments ci-dessous servent à établir qui a signé, quoi et quand.",
		),
	);
	pdf.heading("Document signé", 3);
	pdf.facts([
		{ label: "Référence", value: `${identity.reference}, version ${identity.version}` },
		{ label: "Modèle de texte", value: contract.templateVersion },
		{ label: "Empreinte SHA-256 du document présenté aux parties", value: signed.documentSha256 },
	]);
	for (const signature of signed.signatures) {
		pdf.reserve(130);
		pdf.heading(PARTY[signature.side], 3);
		pdf.facts([
			{ label: "Nom saisi", value: signature.name },
			{ label: "Date et heure du serveur", value: frenchInstant(signature.at) },
			{
				label: "Identification",
				value: typeset(
					`${student && signature.side === "locum" ? "compte dont la licence de remplacement a été contrôlée" : "compte titulaire de la page professionnelle vérifiée"} ; second facteur contrôlé le ${frenchInstant(signature.mfaVerifiedAt)}`,
				),
			},
			{ label: "Consentement", value: "a déclaré avoir lu le document et accepter de le signer" },
		]);
	}
}

/**
 * The document to read and sign, or the same one with its signature page. `date` is the one
 * written in the file: the proposal's, then the last signature's.
 */
export async function contractPdf(
	content: ContractContent,
	options: {
		date: Date;
		identity: Identity | null;
		signed?: { documentSha256: string; signatures: readonly PrintedSignature[] };
	},
): Promise<{ bytes: Buffer<ArrayBuffer>; templateVersion: string }> {
	const contract = contractDocument(content);
	const { identity, signed, date } = options;
	const bytes = await renderPdf(
		{
			title: contract.title,
			lang: "fr-FR",
			date,
			reference: [
				...(identity ? [identity.reference, `version ${identity.version}`] : []),
				`modèle ${contract.templateVersion}`,
			].join(" · "),
			pageLabel: (page, pages) => `Page ${page} sur ${pages}`,
		},
		(pdf) => {
			writeContract(pdf, contract, identity);
			if (identity && signed) {
				writeSignaturePage(pdf, contract, identity, signed, isStudent(content.locum));
			} else writePaperSignatures(pdf);
		},
	);
	return { bytes, templateVersion: contract.templateVersion };
}
