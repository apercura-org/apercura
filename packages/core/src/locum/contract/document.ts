import { daysSpan } from "../days";
import { frenchDate, typeset } from "./format";
import type { ContractBlock, ContractContent, ContractDocument } from "./types";
import { contractBlocks, professionName, templateVersion } from "./wording";

const typesetBlock = (block: ContractBlock): ContractBlock => {
	if (block.kind === "list") return { ...block, items: block.items.map(typeset) };
	if (block.kind !== "facts") return { ...block, text: typeset(block.text) };
	return {
		...block,
		facts: block.facts.map(({ label, value }) => ({
			label: typeset(label),
			value: typeset(value),
		})),
	};
};

/** The contract as printed: the same content always gives the same text. */
export function contractDocument(content: ContractContent): ContractDocument {
	const name = professionName(content.profession);
	return {
		title: content.amends
			? `Avenant au contrat de remplacement (${name})`
			: `Contrat de remplacement (${name})`,
		templateVersion: templateVersion(content.profession),
		blocks: contractBlocks(content).map(typesetBlock),
	};
}

export interface CouncilMessage {
	subject: string;
	body: string;
}

/**
 * The message a party sends to their council of the Ordre from their own mailbox, in French as the
 * contract is. A `mailto:` link carries no attachment: the interface says to attach the PDF.
 */
export function councilMessage(
	content: Pick<ContractContent, "profession" | "replaced" | "locum" | "days" | "place">,
	sender: "practice" | "locum",
): CouncilMessage {
	const { startsOn, endsOn } = daysSpan(content.days);
	const dates =
		startsOn === endsOn
			? `le ${frenchDate(startsOn)}`
			: `du ${frenchDate(startsOn)} au ${frenchDate(endsOn)}`;
	const name = professionName(content.profession);
	const self = sender === "practice" ? content.replaced : content.locum;
	return {
		subject: typeset(`Contrat de remplacement (${name}), ${dates}`),
		body: [
			"Madame, Monsieur,",
			`Je vous communique le contrat du remplacement suivant, joint à ce message au format PDF.`,
			[
				`Praticien remplacé : ${content.replaced.name}, RPPS ${content.replaced.rpps}`,
				`Remplaçant : ${content.locum.name}, RPPS ${content.locum.rpps}`,
				`Dates : ${dates}`,
				`Lieu : ${content.place}`,
			].join("\n"),
			"Je vous remercie de m’en confirmer la réception.",
			`${self.name}\n${self.address}`,
		]
			.map(typeset)
			.join("\n\n"),
	};
}
