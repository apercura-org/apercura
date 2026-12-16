import { TRPCError } from "@trpc/server";
import { locumTrpc } from "~/server/locum/errors";

/**
 * Refusals of the openings; the router passes the code on as the error's message. Who may take
 * part is decided by the replacements' own functions, whose LocumError codes come through too
 * (NOT_ELIGIBLE, PRACTICE_NOT_ELIGIBLE, UNKNOWN_SITE).
 */
const TRPC_CODES = {
	/** Nothing by that id that this person or practice may see. */
	NOT_FOUND: "NOT_FOUND",
	/** Someone changed the opening meanwhile. */
	STALE_REVISION: "CONFLICT",
	TRANSITION_REFUSED: "CONFLICT",
	/** Published, an opening keeps its kind: people answered for that one. */
	KIND_LOCKED: "CONFLICT",
	/** The practice's profession has no such contract. */
	KIND_NOT_OFFERED: "BAD_REQUEST",
	PAST_START: "BAD_REQUEST",
	/** The practitioner's name is to be left out, and the text holds it. */
	TEXT_NAMES_YOU: "BAD_REQUEST",
	/** The same, with an e-mail address, a link or a phone number. */
	TEXT_HAS_CONTACT: "BAD_REQUEST",
	/** The practice has as many openings on show as it may. */
	TOO_MANY_LIVE: "CONFLICT",
	OPENING_CLOSED: "CONFLICT",
	OWN_PRACTICE: "FORBIDDEN",
	WRONG_PROFESSION: "FORBIDDEN",
	ALREADY_ANSWERED: "CONFLICT",
	/** Already decided, withdrawn, or closed with the opening. */
	ANSWER_CLOSED: "CONFLICT",
} as const satisfies Record<string, TRPCError["code"]>;
export type OpeningErrorCode = keyof typeof TRPC_CODES;

export class OpeningError extends Error {
	constructor(readonly code: OpeningErrorCode) {
		super(code);
		this.name = "OpeningError";
	}
}

/** Runs a service call and turns its refusal into a TRPCError whose message is the code. */
export async function openingTrpc<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await locumTrpc(run);
	} catch (error) {
		if (error instanceof OpeningError) {
			throw new TRPCError({ code: TRPC_CODES[error.code], message: error.code, cause: error });
		}
		throw error;
	}
}
