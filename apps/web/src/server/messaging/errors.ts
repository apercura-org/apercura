import { TRPCError } from "@trpc/server";

/** Refusals of the messages; the router passes the code on as the error's message. */
const TRPC_CODES = {
	/** Nothing by that id that this person may see. */
	NOT_FOUND: "NOT_FOUND",
	/** The person has no verified, published page of their own. */
	NOT_ELIGIBLE: "FORBIDDEN",
	/** No page, nobody behind it, or they take no first message: one answer, which tells nothing. */
	UNAVAILABLE: "NOT_FOUND",
	/** Their first message still waits for an answer. */
	ALREADY_ASKED: "CONFLICT",
	/** A side blocked the other, or is gone. */
	CONVERSATION_CLOSED: "CONFLICT",
	/** Nothing to decline: the conversation is already open. */
	ALREADY_OPEN: "CONFLICT",
} as const satisfies Record<string, TRPCError["code"]>;
export type MessagingErrorCode = keyof typeof TRPC_CODES;

export class MessagingError extends Error {
	constructor(readonly code: MessagingErrorCode) {
		super(code);
		this.name = "MessagingError";
	}
}

/** Runs a service call and turns its refusal into a TRPCError whose message is the code. */
export async function messagingTrpc<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if (error instanceof MessagingError) {
			throw new TRPCError({ code: TRPC_CODES[error.code], message: error.code, cause: error });
		}
		throw error;
	}
}
