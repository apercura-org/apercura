import { claimChecks, claimLetters } from "@apercura/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import type { Transaction } from "~/server/db-executor";

/*
 * How a letter ends. Its code goes with it, hash and ciphertext: nothing can be typed nor printed
 * any more. Imported by the claims' service: it imports nothing of theirs.
 */

export const LIVE_LETTERS = ["requested", "sent"];
export const liveLetter = inArray(claimLetters.status, LIVE_LETTERS);

export type LetterEnd =
	| { status: "used" | "returned" | "expired" | "failed" }
	| {
			status: "cancelled";
			cancelReason: "claimant" | "admin" | "address_changed" | "claim_closed";
	  };

const ended = (end: LetterEnd, at: Date) => ({
	status: end.status,
	cancelReason: end.status === "cancelled" ? end.cancelReason : null,
	closedAt: at,
	codeHash: null,
	codeEnc: null,
});

/**
 * Ends one letter that is waiting or under way, and says on the claim what it proved: the right
 * code passes, the claimant who gives it up goes back to the start, anything else failed. False
 * when it had ended meanwhile.
 */
export async function endLetter(
	tx: Transaction,
	letterId: string,
	end: LetterEnd,
	at: Date,
	adminId?: string,
): Promise<boolean> {
	const [letter] = await tx
		.update(claimLetters)
		.set({ ...ended(end, at), ...(adminId ? { handledBy: adminId } : {}) })
		.where(and(eq(claimLetters.id, letterId), liveLetter))
		.returning({ claimId: claimLetters.claimId });
	if (!letter) return false;
	const check = and(eq(claimChecks.claimId, letter.claimId), eq(claimChecks.method, "letter"));
	if (end.status === "cancelled" && end.cancelReason === "claimant") {
		await tx.delete(claimChecks).where(check);
	} else if (end.status === "used") {
		await tx.update(claimChecks).set({ status: "passed", passedAt: at }).where(check);
	} else {
		await tx.update(claimChecks).set({ status: "failed" }).where(check);
	}
	return true;
}

/** The claim is decided or withdrawn: its letter is of no use, printed or not. */
export async function endLettersOfClaim(tx: Transaction, claimId: string, at: Date) {
	const closed = await tx
		.update(claimLetters)
		.set(ended({ status: "cancelled", cancelReason: "claim_closed" }, at))
		.where(and(eq(claimLetters.claimId, claimId), liveLetter))
		.returning({ id: claimLetters.id });
	if (closed.length === 0) return;
	await tx
		.delete(claimChecks)
		.where(
			and(
				eq(claimChecks.claimId, claimId),
				eq(claimChecks.method, "letter"),
				eq(claimChecks.status, "pending"),
			),
		);
}
