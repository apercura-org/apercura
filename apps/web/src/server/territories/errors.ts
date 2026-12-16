import { TRPCError } from "@trpc/server";

/** Refusals of the territories; the router passes the code on as the error's message. */
const TRPC_CODES = {
	NOT_FOUND: "NOT_FOUND",
	/** Another territory has this address. */
	SLUG_TAKEN: "CONFLICT",
	/** A published page keeps its address: links and search engines know it. */
	SLUG_LOCKED: "CONFLICT",
	/** A page covers at least one place before it is published. */
	NO_PLACES: "CONFLICT",
	TOO_MANY_PLACES: "BAD_REQUEST",
	/** Codes no current place of France bears: they follow the code. */
	UNKNOWN_PLACES: "BAD_REQUEST",
	/** No verified account with this e-mail address. */
	UNKNOWN_ACCOUNT: "NOT_FOUND",
	/** Someone changed the text meanwhile. */
	STALE_REVISION: "CONFLICT",
	/** Nothing written, or nothing that waits for an answer. */
	NOTHING_TO_REVIEW: "CONFLICT",
	TRANSITION_REFUSED: "CONFLICT",
} as const satisfies Record<string, TRPCError["code"]>;
export type TerritoryErrorCode = keyof typeof TRPC_CODES;

export class TerritoryError extends Error {
	constructor(
		readonly code: TerritoryErrorCode,
		/** What the administrator typed and has to correct: official codes of places, never a name. */
		readonly detail: readonly string[] = [],
	) {
		super(code);
		this.name = "TerritoryError";
	}
}

/**
 * Runs a service call and turns its refusal into a TRPCError whose message is the code, followed by
 * the codes of places to correct when there are some (`UNKNOWN_PLACES:29999,2A999`).
 */
export async function territoryTrpc<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if (error instanceof TerritoryError) {
			throw new TRPCError({
				code: TRPC_CODES[error.code],
				message: [error.code, ...(error.detail.length > 0 ? [error.detail.join(",")] : [])].join(
					":",
				),
				cause: error,
			});
		}
		throw error;
	}
}
