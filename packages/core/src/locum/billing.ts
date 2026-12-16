import { type LocumParty, otherParty } from "./statement";

/*
 * The notes of one period of a replacement, seen by the side that issues them. A note already
 * issued is never changed: when a correction says something else, a credit note cancels it whole,
 * then a new note says what is still due. Once nothing is left to do, the notes less the credit
 * notes are what the last accepted statement says is due.
 */

/** What a side has to issue next: a credit note on its former note, a note, or nothing. */
export type BillingStep = "credit" | "note" | "none";

/** What the statement says this side is owed, 0 when it is owed nothing or owes the other. */
export function owedTo(
	side: LocumParty,
	due: { dueCents: number | null; dueFrom: string | null },
): number {
	return due.dueFrom === otherParty(side) ? (due.dueCents ?? 0) : 0;
}

/**
 * The next document of a side that is owed `owedCents`, whose notes `standing` (their amounts)
 * nothing has cancelled yet. A note of the same amount stands: a correction that moves fees from
 * one day to another changes nothing to the debt.
 */
export function billingStep(owedCents: number, standing: readonly number[]): BillingStep {
	if (standing.length === 0) return owedCents > 0 ? "note" : "none";
	return standing.length === 1 && standing[0] === owedCents ? "none" : "credit";
}
