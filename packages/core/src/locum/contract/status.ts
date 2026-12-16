/*
 * Life of a contract. Every version proposed is a new document to sign; a signed one never
 * changes: an amendment is another contract linked to it.
 */

export const CONTRACT_STATUSES = [
	"draft",
	"proposed",
	"partly_signed",
	"signed",
	"signed_on_paper",
	"void",
] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

/**
 * `reopen` is a change asked by either side, which voids the signatures given; `complete` is the
 * locum filling in their own details, a new version too.
 */
export type ContractEvent = "propose" | "complete" | "sign" | "reopen" | "paper" | "void";

const AFTER: Record<ContractEvent, Partial<Record<ContractStatus, ContractStatus>>> = {
	propose: { draft: "proposed" },
	complete: { proposed: "proposed", partly_signed: "proposed" },
	sign: { proposed: "partly_signed", partly_signed: "signed" },
	reopen: { proposed: "draft", partly_signed: "draft", signed_on_paper: "draft" },
	paper: { proposed: "signed_on_paper", partly_signed: "signed_on_paper" },
	void: { draft: "void", proposed: "void", partly_signed: "void" },
};

/** The status an event leads to, or null when the contract does not allow it. */
export function contractAfter(status: ContractStatus, event: ContractEvent): ContractStatus | null {
	return AFTER[event][status] ?? null;
}

/** Agreed by both sides, on screen or on paper. */
export function isConcluded(status: ContractStatus): boolean {
	return status === "signed" || status === "signed_on_paper";
}

/** Letters only, without accents or case, in any order: "Élodie MARTIN" is "Martin Elodie". */
const nameKey = (name: string) =>
	name
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.split(/[^\p{L}]+/u)
		.filter(Boolean)
		.sort()
		.join(" ");

/** Whether the name typed under a contract is the one printed in it. */
export function isSameName(typed: string, printed: string): boolean {
	return nameKey(typed) !== "" && nameKey(typed) === nameKey(printed);
}
