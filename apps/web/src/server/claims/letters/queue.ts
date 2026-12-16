import "server-only";
import type { Database } from "@apercura/db";
import { claimLetters, practitioners, user } from "@apercura/db/schema";
import { and, asc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { recordAudit } from "~/server/audit";
import type { Transaction } from "~/server/db-executor";
import { ClaimError } from "../service";
import { addressStillHeld } from "./address";
import { openLetterCode } from "./code";
import { endLetter, liveLetter } from "./lifecycle";
import { codeExpiry, departure } from "./service";

/*
 * The administrators' side: the letters to print, post and follow. Nobody handles a letter of their
 * own claim, whose code they would read: for them it is not there.
 */

/** The day a letter was asked for, in Paris: the administrators print one file per day. */
const requestDay = sql<string>`to_char(${claimLetters.requestedAt} at time zone 'Europe/Paris', 'YYYY-MM-DD')`;

/** What a letter and its row in the queue both print, to tell one envelope from another. */
export const letterReference = (id: string) => id.slice(0, 8).toUpperCase();

export async function letterQueue(db: Database, adminId: string) {
	const rows = await db
		.select({
			id: claimLetters.id,
			claimId: claimLetters.claimId,
			status: claimLetters.status,
			recipient: claimLetters.recipient,
			lines: claimLetters.addressLines,
			claimant: user.name,
			userId: claimLetters.userId,
			day: requestDay,
			requestedAt: claimLetters.requestedAt,
			printedAt: claimLetters.printedAt,
			sentAt: claimLetters.sentAt,
			expiresAt: claimLetters.expiresAt,
		})
		.from(claimLetters)
		.innerJoin(user, eq(user.id, claimLetters.userId))
		.where(liveLetter)
		.orderBy(asc(claimLetters.requestedAt), asc(claimLetters.id))
		.limit(500);
	const letters = rows.map(({ userId, ...letter }) => ({
		...letter,
		reference: letterReference(letter.id),
		/** Asked for by this administrator: somebody else's to handle. */
		own: userId === adminId,
	}));
	const days: { day: string; letters: typeof letters }[] = [];
	for (const letter of letters) {
		if (letter.status !== "requested") continue;
		const last = days.at(-1);
		if (last?.day === letter.day) last.letters.push(letter);
		else days.push({ day: letter.day, letters: [letter] });
	}
	return {
		days,
		sent: letters.filter((letter) => letter.status === "sent"),
	};
}

/** Whom to write to about a letter. */
export interface LetterConcern {
	claimId: string;
	userId: string;
	recipient: string;
	expiresAt: Date | null;
}

const concern = {
	claimId: claimLetters.claimId,
	userId: claimLetters.userId,
	recipient: claimLetters.recipient,
	expiresAt: claimLetters.expiresAt,
};

/** Ends a letter whose address the register no longer holds. True when it did. */
export async function endIfMoved(
	tx: Transaction,
	letter: { id: string; practitionerId: number; addressKey: string },
	at: Date,
): Promise<boolean> {
	const [page] = await tx
		.select({
			id: practitioners.id,
			country: practitioners.country,
			idScheme: practitioners.idScheme,
		})
		.from(practitioners)
		.where(eq(practitioners.id, letter.practitionerId));
	if (page && (await addressStillHeld(tx, page, letter.addressKey))) return false;
	return endLetter(tx, letter.id, { status: "cancelled", cancelReason: "address_changed" }, at);
}

export interface LetterToPrint {
	reference: string;
	recipient: string;
	lines: string[];
	code: string;
	/** Name of the account that asked. */
	claimant: string;
	requestedAt: Date;
}

/**
 * The letters of one day with their codes, for the file an administrator prints. Printing again
 * gives the same letters: a code changes only with its letter. From the first print on, the code
 * can be typed, and its 30 days run. Each letter read is written to the audit log; one whose address
 * changed since is ended instead, and returned apart to tell the claimant.
 */
export async function printLetters(
	db: Database,
	input: { day: string; adminId: string; nowMs: number; headers?: Headers },
): Promise<{ letters: LetterToPrint[]; moved: LetterConcern[] }> {
	return db.transaction(async (tx) => {
		const at = new Date(input.nowMs);
		const rows = await tx
			.select()
			.from(claimLetters)
			.where(
				and(
					eq(claimLetters.status, "requested"),
					ne(claimLetters.userId, input.adminId),
					sql`${requestDay} = ${input.day}`,
				),
			)
			.orderBy(asc(claimLetters.requestedAt), asc(claimLetters.id))
			.for("update");
		// Read apart: joined, the accounts would be locked with the letters.
		const accounts = await tx
			.select({ id: user.id, name: user.name })
			.from(user)
			.where(inArray(user.id, [...new Set(rows.map((letter) => letter.userId))]));
		const names = new Map(accounts.map(({ id, name }) => [id, name]));
		const letters: LetterToPrint[] = [];
		const moved: LetterConcern[] = [];
		for (const letter of rows) {
			if (!letter.codeEnc) continue;
			if (await endIfMoved(tx, letter, at)) {
				moved.push(letter);
				continue;
			}
			if (!letter.printedAt) {
				await tx
					.update(claimLetters)
					.set({ printedAt: at, expiresAt: codeExpiry(input.nowMs), handledBy: input.adminId })
					.where(eq(claimLetters.id, letter.id));
			}
			await recordAudit(tx, {
				actor: input.adminId,
				action: "claim_letter.print",
				subjectType: "claim_letter",
				subjectId: letter.id,
				headers: input.headers,
			});
			letters.push({
				reference: letterReference(letter.id),
				recipient: letter.recipient,
				lines: letter.addressLines,
				code: openLetterCode(letter.codeEnc, letter.id),
				// Typed by whoever asked: a name, not room for a message.
				claimant: (names.get(letter.userId) ?? "").slice(0, 80),
				requestedAt: letter.requestedAt,
			});
		}
		return { letters, moved };
	});
}

/**
 * Says that printed letters have left. The code's 30 days start again: the post takes some. Returns
 * those that changed; one already sent, given up meanwhile or never printed is left as it is.
 */
export async function markLettersSent(
	db: Database,
	input: { ids: string[]; adminId: string; nowMs: number; headers?: Headers },
): Promise<LetterConcern[]> {
	return db.transaction(async (tx) => {
		const sent = await tx
			.update(claimLetters)
			.set({ ...departure(input.nowMs), handledBy: input.adminId })
			.where(
				and(
					inArray(claimLetters.id, input.ids),
					eq(claimLetters.status, "requested"),
					isNotNull(claimLetters.printedAt),
					ne(claimLetters.userId, input.adminId),
				),
			)
			.returning({ id: claimLetters.id, ...concern });
		for (const letter of sent) {
			await recordAudit(tx, {
				actor: input.adminId,
				action: "claim_letter.sent",
				subjectType: "claim_letter",
				subjectId: letter.id,
				headers: input.headers,
			});
		}
		return sent;
	});
}

/** The post brought a letter back, or an administrator will not send it. */
export async function stopLetter(
	db: Database,
	input: {
		id: string;
		outcome: "returned" | "cancelled";
		adminId: string;
		nowMs: number;
		headers?: Headers;
	},
): Promise<LetterConcern> {
	return db.transaction(async (tx) => {
		const [letter] = await tx
			.select({ status: claimLetters.status, ...concern })
			.from(claimLetters)
			.where(and(eq(claimLetters.id, input.id), ne(claimLetters.userId, input.adminId), liveLetter))
			.for("update");
		if (!letter) throw new ClaimError("NOT_FOUND");
		const returned = input.outcome === "returned";
		// Only what left can come back.
		if (returned && letter.status !== "sent") throw new ClaimError("METHOD_UNAVAILABLE");
		await endLetter(
			tx,
			input.id,
			returned ? { status: "returned" } : { status: "cancelled", cancelReason: "admin" },
			new Date(input.nowMs),
			input.adminId,
		);
		await recordAudit(tx, {
			actor: input.adminId,
			action: returned ? "claim_letter.returned" : "claim_letter.cancel",
			subjectType: "claim_letter",
			subjectId: input.id,
			headers: input.headers,
		});
		return letter;
	});
}
