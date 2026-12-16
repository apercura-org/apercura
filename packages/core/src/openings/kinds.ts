import type { LocumProfession } from "../locum/professions";

/*
 * What a practice may look for in the long term, and who may answer. The people are those of the
 * replacements: the five French professions whose Ordre frames them.
 */

export const OPENING_KINDS = [
	/** Contrat de collaboration libérale. */
	"collaboration",
	/** Contrat d'assistant libéral: physiotherapists only, see `openingKinds`. */
	"assistant",
	/** A partner joins the practice. */
	"association",
	/** The practitioner leaves and looks for a successor. */
	"succession",
	/** A room or premises to share or let within the practice. */
	"premises",
] as const;
export type OpeningKind = (typeof OPENING_KINDS)[number];

/**
 * The kinds a profession may publish. "Assistant libéral" is a status of the physiotherapists'
 * code (article R. 4321-131 of the Code de la santé publique), with its own model contract. The
 * Ordre of dentists publishes none: do not add a profession without its Ordre's own page.
 */
export function openingKinds(professionCode: string): OpeningKind[] {
	return OPENING_KINDS.filter(
		(kind) => kind !== "assistant" || professionCode === ("70" satisfies LocumProfession),
	);
}

/**
 * Whether a practice may state what it asks for. Never for a succession: an amount there would
 * read as the price of a list of patients, which the app neither prints nor comments on.
 */
export function statesCosts(kind: OpeningKind): boolean {
	return kind !== "succession";
}

/** Kinds open to the other professions too: the rest is work of the practitioner's own one. */
const ANY_PROFESSION: readonly OpeningKind[] = ["association", "premises"];

export type AnswerRefusal = "own_practice" | "profession";

/** Why this person cannot answer this opening, or null when they can. */
export function answerRefusal(
	person: { professionCode: string; organizationIds: readonly string[] },
	opening: { kind: OpeningKind; professionCode: string; organizationId: string },
): AnswerRefusal | null {
	if (person.organizationIds.includes(opening.organizationId)) return "own_practice";
	if (person.professionCode !== opening.professionCode && !ANY_PROFESSION.includes(opening.kind)) {
		return "profession";
	}
	return null;
}
