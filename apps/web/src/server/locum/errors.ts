import { TRPCError } from "@trpc/server";

/** Refusals of the replacement services; the router passes the code on as the error's message. */
export type LocumErrorCode =
	/** Nothing by that id that this person or practice may see. */
	| "NOT_FOUND"
	/** The person has no verified, published page in one of the five professions. */
	| "NOT_ELIGIBLE"
	/** The practice's page is no longer one a replacement may be offered for. */
	| "PRACTICE_NOT_ELIGIBLE"
	/** The locum can no longer take replacements (page lost, account frozen, profile switched off). */
	| "LOCUM_NOT_ELIGIBLE"
	| "PROFILE_REQUIRED"
	| "UNKNOWN_PLACE"
	/** Not a visible place of the replaced practitioner. */
	| "UNKNOWN_SITE"
	/** The site's department gives no time zone. */
	| "SITE_NOT_LOCATED"
	| "PAST_DAYS"
	| "INVALID_DAYS"
	/** Someone changed the mission meanwhile. */
	| "STALE_REVISION"
	| "MISSION_NOT_OPEN"
	| "MISSION_EXPIRED"
	| "TRANSITION_REFUSED"
	| "OWN_PRACTICE"
	| "WRONG_PROFESSION"
	| "WRONG_SPECIALTY"
	| "ALREADY_APPLIED"
	| "DECLINED"
	| "APPLICATION_CLOSED"
	/** The days, the rate or the place changed since the locum applied. */
	| "TERMS_CHANGED"
	/** Answered, closed, or its time is over. */
	| "PROPOSAL_CLOSED"
	/** The practice has proposed enough for one day. */
	| "PROPOSAL_LIMIT"
	| "FAVOURITES_FULL";

const TRPC_CODES: Record<LocumErrorCode, TRPCError["code"]> = {
	NOT_FOUND: "NOT_FOUND",
	NOT_ELIGIBLE: "FORBIDDEN",
	PRACTICE_NOT_ELIGIBLE: "PRECONDITION_FAILED",
	LOCUM_NOT_ELIGIBLE: "PRECONDITION_FAILED",
	PROFILE_REQUIRED: "PRECONDITION_FAILED",
	UNKNOWN_PLACE: "BAD_REQUEST",
	UNKNOWN_SITE: "BAD_REQUEST",
	SITE_NOT_LOCATED: "PRECONDITION_FAILED",
	PAST_DAYS: "BAD_REQUEST",
	INVALID_DAYS: "BAD_REQUEST",
	STALE_REVISION: "CONFLICT",
	MISSION_NOT_OPEN: "CONFLICT",
	MISSION_EXPIRED: "CONFLICT",
	TRANSITION_REFUSED: "CONFLICT",
	OWN_PRACTICE: "FORBIDDEN",
	WRONG_PROFESSION: "FORBIDDEN",
	WRONG_SPECIALTY: "FORBIDDEN",
	ALREADY_APPLIED: "CONFLICT",
	DECLINED: "CONFLICT",
	APPLICATION_CLOSED: "CONFLICT",
	TERMS_CHANGED: "CONFLICT",
	PROPOSAL_CLOSED: "CONFLICT",
	PROPOSAL_LIMIT: "TOO_MANY_REQUESTS",
	FAVOURITES_FULL: "CONFLICT",
};

export class LocumError extends Error {
	constructor(readonly code: LocumErrorCode) {
		super(code);
		this.name = "LocumError";
	}
}

/** Runs a service call and turns its LocumError into a TRPCError whose message is the code. */
export async function locumTrpc<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if (error instanceof LocumError) {
			throw new TRPCError({ code: TRPC_CODES[error.code], message: error.code, cause: error });
		}
		throw error;
	}
}
