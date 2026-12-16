import { TRPCError } from "@trpc/server";
import { asTrpc } from "../errors";

/** What can go wrong with an external calendar, as the interface words it and the link keeps it. */
export const SYNC_ERROR_CODES = [
	/** Not an https address, or one that leads to a private network. */
	"SYNC_ADDRESS_REFUSED",
	/** No answer, an invalid certificate, or an error of the server. */
	"SYNC_UNREACHABLE",
	"SYNC_AUTH_FAILED",
	/** An answer that is not a calendar, or an account without one. */
	"SYNC_NOT_A_CALENDAR",
	"SYNC_TOO_LARGE",
	/** The access given on a Google or Microsoft account is over: only the person can renew it. */
	"SYNC_RECONNECT",
] as const;
export type SyncErrorCode = (typeof SYNC_ERROR_CODES)[number];

/** Carries a code only: the address and the server's own words never reach a log or a row. */
export class CalendarSyncError extends Error {
	constructor(
		readonly code: SyncErrorCode,
		/** Delay the server asked for before any other request. */
		readonly retryAfterMs: number = 0,
	) {
		super(code);
		this.name = "CalendarSyncError";
	}
}

/** The account's calendars live on another server, which the practitioner has to name themselves. */
export class OtherAddressError extends Error {
	constructor(readonly address: string) {
		super("SYNC_OTHER_ADDRESS");
		this.name = "OtherAddressError";
	}
}

/** `asTrpc` of the booking services, for the errors above too. */
export function asSyncTrpc<T>(run: () => Promise<T>): Promise<T> {
	return asTrpc(async () => {
		try {
			return await run();
		} catch (error) {
			if (error instanceof CalendarSyncError) {
				throw new TRPCError({ code: "BAD_REQUEST", message: error.code, cause: error });
			}
			if (error instanceof OtherAddressError) {
				// Moved since it was linked: to be linked again.
				throw new TRPCError({ code: "BAD_REQUEST", message: "SYNC_UNREACHABLE" });
			}
			throw error;
		}
	});
}
