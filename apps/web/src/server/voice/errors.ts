import { TRPCError } from "@trpc/server";

/** Refusals of the assistant's services, for the worker's API and the practitioner space. */
export type VoiceErrorCode =
	/** No such line, call or message, or the practice switched its assistant off. */
	| "NOT_FOUND"
	/** No model is configured on this server. */
	| "NOT_CONFIGURED"
	/** The practice has no subscription for the assistant, or its spending cap is reached. */
	| "NOT_ALLOWED"
	| "TOO_MANY_CALLS"
	/** The call is over: nothing more is said in it. */
	| "CALL_ENDED"
	/** The same turn is being answered: ask again in a moment. */
	| "TURN_RUNNING"
	/** Neither the last turn nor the next one. */
	| "TURN_OUT_OF_ORDER"
	| "INVALID_PHONE";

const STATUS: Record<VoiceErrorCode, { http: number; trpc: TRPCError["code"] }> = {
	NOT_FOUND: { http: 404, trpc: "NOT_FOUND" },
	NOT_CONFIGURED: { http: 503, trpc: "PRECONDITION_FAILED" },
	NOT_ALLOWED: { http: 403, trpc: "FORBIDDEN" },
	TOO_MANY_CALLS: { http: 429, trpc: "TOO_MANY_REQUESTS" },
	CALL_ENDED: { http: 409, trpc: "CONFLICT" },
	TURN_RUNNING: { http: 409, trpc: "CONFLICT" },
	TURN_OUT_OF_ORDER: { http: 409, trpc: "CONFLICT" },
	INVALID_PHONE: { http: 400, trpc: "BAD_REQUEST" },
};

export class VoiceError extends Error {
	constructor(readonly code: VoiceErrorCode) {
		super(code);
		this.name = "VoiceError";
	}
}

export const httpStatusOf = (error: VoiceError) => STATUS[error.code].http;

/** Runs a service call and turns its VoiceError into a TRPCError whose message is the code. */
export async function asVoiceTrpc<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if (error instanceof VoiceError) {
			throw new TRPCError({ code: STATUS[error.code].trpc, message: error.code, cause: error });
		}
		throw error;
	}
}
