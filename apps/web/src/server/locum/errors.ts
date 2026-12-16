import { TRPCError } from "@trpc/server";

/** Refusals of the replacement services; the router passes the code on as the error's message. */
export type LocumErrorCode =
	/** Nothing by that id that this person or practice may see. */
	| "NOT_FOUND"
	/** The person has neither a verified, published page in one of the five professions nor a licence. */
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
	/** A licence request of this person already waits for an answer. */
	| "LICENCE_PENDING"
	/** The licence's last day is over. */
	| "LICENCE_OVER"
	/** A council, a specialty or a last day that cannot be. */
	| "LICENCE_INVALID"
	/** The document is empty, too large, or neither a PDF nor an image. */
	| "BAD_DOCUMENT"
	/** A page they have claimed lets them replace: no licence is needed. */
	| "PAGE_HELD"
	/** An administrator does not decide on their own licence. */
	| "OWN_LICENCE"
	/** The practice takes registered practitioners only for this mission. */
	| "STUDENTS_REFUSED"
	/** Some days come after the last day of the student's licence, which the error's detail names. */
	| "LICENCE_ENDS"
	| "ALREADY_APPLIED"
	| "DECLINED"
	| "APPLICATION_CLOSED"
	/** The days, the rate or the place changed since the locum applied. */
	| "TERMS_CHANGED"
	/** Answered, closed, or its time is over. */
	| "PROPOSAL_CLOSED"
	/** The practice has proposed enough for one day. */
	| "PROPOSAL_LIMIT"
	| "FAVOURITES_FULL"
	/** Statements: nobody said who collects the fees of this engagement yet. */
	| "COLLECTOR_REQUIRED"
	/** The other side collects the fees: the statement is theirs to write. */
	| "NOT_COLLECTOR"
	/** A statement is being written or answered: who collects cannot change meanwhile. */
	| "COLLECTOR_LOCKED"
	/** A statement already covers these days. */
	| "PERIOD_TAKEN"
	| "PERIOD_NOT_STARTED"
	| "PERIOD_NOT_OVER"
	/** Not a day of the engagement within the statement's period. */
	| "UNKNOWN_DAY"
	| "FUTURE_DAY"
	| "NO_DAYS"
	/** No share of the fees nor daily amount, or travel allowances without their share. */
	| "TERMS_REQUIRED"
	/** Nothing more is settled nor signed on a cancelled replacement. */
	| "ENGAGEMENT_CANCELLED"
	/** Cancelled after it began: both sides first agree on the days that were worked. */
	| "WORKED_DAYS_REQUIRED"
	/** An accepted statement settles this day: a list of worked days cannot leave it out. */
	| "DAY_SETTLED"
	/** The other side's account or practice is gone: nobody could answer. */
	| "OTHER_SIDE_LEFT"
	/** No billing details yet to issue a fee note from. */
	| "BILLING_REQUIRED"
	/** A fee note needs an accepted statement under which the issuer is owed something. */
	| "NOTHING_DUE"
	/** The issuer's former note is for another amount: a credit note cancels it first. */
	| "CREDIT_NOTE_FIRST"
	/** No note of the issuer to cancel: none, cancelled already, or still what is due. */
	| "NOTHING_TO_CREDIT"
	/** A side closed the conversation, or has left. */
	| "CONVERSATION_CLOSED"
	/** A party has not given its address and its council yet. */
	| "CONTRACT_INCOMPLETE"
	/** The wording changed since the contract was proposed: it must be proposed again. */
	| "CONTRACT_OUTDATED"
	/** Only the practitioner named in the contract signs it. */
	| "NOT_THE_SIGNER"
	/** The name typed is not the one printed. */
	| "SIGNER_NAME"
	/** The second factor was not checked recently enough. */
	| "MFA_STALE"
	/** Handing over (./handover): the locum did not agree to their name being printed. */
	| "CONSENT_REQUIRED"
	/** Only half-days, or no day to come, to print as an absence. */
	| "NO_WHOLE_DAY"
	/** An absence covers some of the days of the replacement only. */
	| "ABSENCE_OVERLAP"
	/** An absence is already printed with another replacement. */
	| "ABSENCE_TAKEN"
	| "ABSENCE_LIMIT"
	/** Online booking is switched off, or the practice has no agenda. */
	| "AGENDA_OFF"
	/** The locum is in the practice's team: their own access stands. */
	| "ALREADY_MEMBER";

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
	LICENCE_PENDING: "CONFLICT",
	LICENCE_OVER: "CONFLICT",
	LICENCE_INVALID: "BAD_REQUEST",
	BAD_DOCUMENT: "BAD_REQUEST",
	PAGE_HELD: "CONFLICT",
	OWN_LICENCE: "FORBIDDEN",
	STUDENTS_REFUSED: "FORBIDDEN",
	LICENCE_ENDS: "CONFLICT",
	ALREADY_APPLIED: "CONFLICT",
	DECLINED: "CONFLICT",
	APPLICATION_CLOSED: "CONFLICT",
	TERMS_CHANGED: "CONFLICT",
	PROPOSAL_CLOSED: "CONFLICT",
	PROPOSAL_LIMIT: "TOO_MANY_REQUESTS",
	FAVOURITES_FULL: "CONFLICT",
	COLLECTOR_REQUIRED: "PRECONDITION_FAILED",
	NOT_COLLECTOR: "FORBIDDEN",
	COLLECTOR_LOCKED: "CONFLICT",
	PERIOD_TAKEN: "CONFLICT",
	PERIOD_NOT_STARTED: "PRECONDITION_FAILED",
	PERIOD_NOT_OVER: "PRECONDITION_FAILED",
	UNKNOWN_DAY: "BAD_REQUEST",
	FUTURE_DAY: "BAD_REQUEST",
	NO_DAYS: "BAD_REQUEST",
	TERMS_REQUIRED: "BAD_REQUEST",
	ENGAGEMENT_CANCELLED: "CONFLICT",
	WORKED_DAYS_REQUIRED: "PRECONDITION_FAILED",
	DAY_SETTLED: "CONFLICT",
	OTHER_SIDE_LEFT: "CONFLICT",
	BILLING_REQUIRED: "PRECONDITION_FAILED",
	NOTHING_DUE: "CONFLICT",
	CREDIT_NOTE_FIRST: "CONFLICT",
	NOTHING_TO_CREDIT: "CONFLICT",
	CONVERSATION_CLOSED: "CONFLICT",
	CONTRACT_INCOMPLETE: "PRECONDITION_FAILED",
	CONTRACT_OUTDATED: "CONFLICT",
	NOT_THE_SIGNER: "FORBIDDEN",
	SIGNER_NAME: "BAD_REQUEST",
	MFA_STALE: "FORBIDDEN",
	CONSENT_REQUIRED: "PRECONDITION_FAILED",
	NO_WHOLE_DAY: "PRECONDITION_FAILED",
	ABSENCE_OVERLAP: "CONFLICT",
	ABSENCE_TAKEN: "CONFLICT",
	ABSENCE_LIMIT: "CONFLICT",
	AGENDA_OFF: "PRECONDITION_FAILED",
	ALREADY_MEMBER: "CONFLICT",
};

export class LocumError extends Error {
	/** `detail` is a fact the refusal names, never a sentence: it follows the code in the message. */
	constructor(
		readonly code: LocumErrorCode,
		detail?: string,
	) {
		super(detail ? `${code}:${detail}` : code);
		this.name = "LocumError";
	}
}

/** Runs a service call and turns its LocumError into a TRPCError whose message is the code and its detail. */
export async function locumTrpc<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if (error instanceof LocumError) {
			throw new TRPCError({ code: TRPC_CODES[error.code], message: error.message, cause: error });
		}
		throw error;
	}
}
