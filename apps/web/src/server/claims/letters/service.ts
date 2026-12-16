import "server-only";
import { randomUUID } from "node:crypto";
import { claimPolicyOfPage } from "@apercura/core";
import {
	LETTER_CODE_ATTEMPTS,
	LETTER_CODE_DAYS,
	LETTER_LIMIT_DAYS,
	LETTERS_PER_ACCOUNT,
	LETTERS_PER_PAGE,
	parseLetterCode,
} from "@apercura/core/claim-letter";
import type { Database } from "@apercura/db";
import { claimLetters, practitioners, user } from "@apercura/db/schema";
import { and, desc, eq, gt, inArray, isNotNull, or, sql } from "drizzle-orm";
import type { Executor } from "~/server/db-executor";
import {
	type ApprovalResult,
	assertNotFrozen,
	assertOpen,
	ClaimError,
	evaluateClaim,
	ownClaim,
	upsertCheck,
} from "../service";
import { addressStillHeld, letterAddress } from "./address";
import { hashLetterCode, letterCodeMatches, newLetterCode, sealLetterCode } from "./code";
import { endLetter, LIVE_LETTERS, liveLetter } from "./lifecycle";
import { type LetterProvider, letterProvider } from "./provider";

/*
 * The claimant's side of a claim proved by post: asking for the letter, following it, giving it up,
 * typing its code (docs/claim-by-post.md). The administrators' side is in ./queue.ts.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
export const codeExpiry = (fromMs: number) => new Date(fromMs + LETTER_CODE_DAYS * DAY_MS);

const pageColumns = {
	id: practitioners.id,
	country: practitioners.country,
	idScheme: practitioners.idScheme,
	firstName: practitioners.firstName,
	lastName: practitioners.lastName,
};

async function pageOf(db: Executor, practitionerId: number) {
	const [page] = await db
		.select(pageColumns)
		.from(practitioners)
		.where(eq(practitioners.id, practitionerId));
	if (!page) throw new ClaimError("NOT_FOUND");
	return page;
}

/**
 * Whether one more letter would be too many, for the page or for the account, over a year. Only the
 * letters that left or wait to leave count: one given up before it was posted cost nothing.
 */
async function limitReached(
	db: Executor,
	target: { practitionerId: number; userId: string },
	nowMs: number,
): Promise<boolean> {
	const counted = and(
		gt(claimLetters.requestedAt, new Date(nowMs - LETTER_LIMIT_DAYS * DAY_MS)),
		or(isNotNull(claimLetters.sentAt), eq(claimLetters.status, "requested")),
	);
	const [row] = await db
		.select({
			page: sql<number>`count(*) filter (where ${claimLetters.practitionerId} = ${target.practitionerId})::integer`,
			account: sql<number>`count(*) filter (where ${claimLetters.userId} = ${target.userId})::integer`,
		})
		.from(claimLetters)
		.where(
			and(
				counted,
				or(
					eq(claimLetters.practitionerId, target.practitionerId),
					eq(claimLetters.userId, target.userId),
				),
			),
		);
	return (row?.page ?? 0) >= LETTERS_PER_PAGE || (row?.account ?? 0) >= LETTERS_PER_ACCOUNT;
}

/** The latest letter of a claim, whatever became of it. */
async function latestLetter(db: Executor, claimId: string) {
	const [letter] = await db
		.select()
		.from(claimLetters)
		.where(eq(claimLetters.claimId, claimId))
		.orderBy(desc(claimLetters.requestedAt), desc(claimLetters.id))
		.limit(1);
	return letter ?? null;
}

/** Past its last instant, whether or not the job has written it down. */
const isOver = (letter: { expiresAt: Date | null }, nowMs: number) =>
	letter.expiresAt !== null && letter.expiresAt.getTime() <= nowMs;

/**
 * The caller's claim whose code is awaited, the last letter asked for first: where the address
 * printed on the letter leads.
 */
export async function claimAwaitingCode(db: Database, userId: string): Promise<string | null> {
	const [letter] = await db
		.select({ claimId: claimLetters.claimId })
		.from(claimLetters)
		.where(and(eq(claimLetters.userId, userId), liveLetter))
		.orderBy(desc(claimLetters.requestedAt))
		.limit(1);
	return letter?.claimId ?? null;
}

/** What the claim's page says about the letter: the address it would go to, and where one stands. */
export async function letterForClaimant(
	db: Database,
	claimId: string,
	userId: string,
	nowMs: number,
) {
	const claim = await ownClaim(db, claimId, userId);
	const page = await pageOf(db, claim.practitionerId);
	const address = claimPolicyOfPage(page).methods.includes("letter")
		? await letterAddress(db, page)
		: null;
	const letter = await latestLetter(db, claimId);
	const live = letter !== null && LIVE_LETTERS.includes(letter.status);
	const over = letter !== null && live && isOver(letter, nowMs);
	return {
		address: address && { recipient: address.recipient, lines: address.lines },
		letter: letter && {
			status: (over ? "expired" : letter.status) as
				| "requested"
				| "sent"
				| "used"
				| "returned"
				| "cancelled"
				| "expired"
				| "failed",
			cancelReason: letter.cancelReason as
				| "claimant"
				| "admin"
				| "address_changed"
				| "claim_closed"
				| null,
			recipient: letter.recipient,
			lines: letter.addressLines,
			requestedAt: letter.requestedAt,
			sentAt: letter.sentAt,
			expiresAt: letter.expiresAt,
			/** The code may have reached someone: it left, or at least it is on paper. */
			canType: live && !over && letter.printedAt !== null,
			attemptsLeft: LETTER_CODE_ATTEMPTS - letter.attempts,
		},
		limitReached:
			(!live || over) &&
			(await limitReached(db, { practitionerId: claim.practitionerId, userId }, nowMs)),
	};
}

/**
 * Asks for a letter to the address the register holds. One at a time per page and account, and a few
 * a year: each costs a stamp and somebody's time. The code exists from now on, hashed, and
 * encrypted for the print.
 */
export async function requestLetter(
	db: Database,
	input: { claimId: string; userId: string; nowMs: number },
	provider: LetterProvider = letterProvider(),
): Promise<{ id: string }> {
	const { claimId, userId, nowMs } = input;
	await assertNotFrozen(db, userId);
	const id = await db.transaction(async (tx) => {
		const claim = await ownClaim(tx, claimId, userId);
		assertOpen(claim);
		// The limits count rows: two requests for one page, or of one account, wait for each other. The
		// page first, as an approval does.
		const [page] = await tx
			.select(pageColumns)
			.from(practitioners)
			.where(and(eq(practitioners.id, claim.practitionerId), eq(practitioners.status, "active")))
			.for("no key update");
		if (!page) throw new ClaimError("NOT_FOUND");
		await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("no key update");
		if (!claimPolicyOfPage(page).methods.includes("letter")) {
			throw new ClaimError("METHOD_UNAVAILABLE");
		}
		const address = await letterAddress(tx, page);
		if (!address) throw new ClaimError("METHOD_UNAVAILABLE");
		const [live] = await tx
			.select({ id: claimLetters.id, expiresAt: claimLetters.expiresAt })
			.from(claimLetters)
			.where(
				and(eq(claimLetters.practitionerId, page.id), eq(claimLetters.userId, userId), liveLetter),
			);
		if (live) {
			if (!isOver(live, nowMs)) throw new ClaimError("LETTER_PENDING");
			await endLetter(tx, live.id, { status: "expired" }, new Date(nowMs));
		}
		if (await limitReached(tx, { practitionerId: page.id, userId }, nowMs)) {
			throw new ClaimError("LETTER_LIMIT");
		}
		const letterId = randomUUID();
		const code = newLetterCode();
		await tx.insert(claimLetters).values({
			id: letterId,
			claimId,
			practitionerId: page.id,
			userId,
			recipient: address.recipient,
			addressLines: address.lines,
			addressKey: address.key,
			codeHash: hashLetterCode(code, letterId),
			codeEnc: sealLetterCode(code, letterId),
			requestedAt: new Date(nowMs),
		});
		await upsertCheck(tx, claimId, "letter", { status: "pending", passedAt: null });
		return letterId;
	});
	if ((await provider.submit(id)) === "sent") {
		await db
			.update(claimLetters)
			.set(departure(nowMs))
			.where(and(eq(claimLetters.id, id), eq(claimLetters.status, "requested")));
	}
	return { id };
}

/** What a letter that leaves becomes: its code now lives on paper only, for 30 days. */
export const departure = (nowMs: number) => ({
	status: "sent",
	printedAt: sql`coalesce(${claimLetters.printedAt}, ${new Date(nowMs).toISOString()}::timestamptz)`,
	sentAt: new Date(nowMs),
	expiresAt: codeExpiry(nowMs),
	codeEnc: null,
});

/** The claimant gives the letter up: another proof, or a mistake. */
export async function giveUpLetter(
	db: Database,
	input: { claimId: string; userId: string; nowMs: number },
) {
	await db.transaction(async (tx) => {
		await ownClaim(tx, input.claimId, input.userId);
		const letter = await latestLetter(tx, input.claimId);
		const end = { status: "cancelled", cancelReason: "claimant" } as const;
		if (!letter || !(await endLetter(tx, letter.id, end, new Date(input.nowMs)))) {
			throw new ClaimError("METHOD_UNAVAILABLE");
		}
	});
}

/**
 * Types the code of the letter. The right one proves the claim, then the claim is decided as after
 * the registry email: verified, or sent to the administrators when the page has an owner. A
 * structure's claim still waits for its document and their decision. Returns the approval, or null.
 */
export async function redeemLetter(
	db: Database,
	input: { claimId: string; userId: string; code: string; nowMs: number },
): Promise<ApprovalResult | null> {
	// Every refusal is returned, then thrown: thrown inside, it would undo the count of the attempts.
	const refusal = await db.transaction(async (tx) => {
		const claim = await ownClaim(tx, input.claimId, input.userId);
		assertOpen(claim);
		const [letter] = await tx
			.select()
			.from(claimLetters)
			.where(and(eq(claimLetters.claimId, claim.id), liveLetter))
			.for("update");
		const at = new Date(input.nowMs);
		if (!letter?.codeHash) {
			const last = await latestLetter(tx, claim.id);
			return last?.status === "expired" ? "EXPIRED" : "METHOD_UNAVAILABLE";
		}
		// Not on paper yet: nobody can have read it.
		if (!letter.printedAt) return "METHOD_UNAVAILABLE";
		if (isOver(letter, input.nowMs)) {
			await endLetter(tx, letter.id, { status: "expired" }, at);
			return "EXPIRED";
		}
		const page = await pageOf(tx, claim.practitionerId);
		if (!(await addressStillHeld(tx, page, letter.addressKey))) {
			await endLetter(tx, letter.id, { status: "cancelled", cancelReason: "address_changed" }, at);
			return "ADDRESS_CHANGED";
		}
		const code = parseLetterCode(input.code);
		if (code && letterCodeMatches(code, letter.codeHash, letter.id)) {
			await endLetter(tx, letter.id, { status: "used" }, at);
			return null;
		}
		const attempts = letter.attempts + 1;
		await tx.update(claimLetters).set({ attempts }).where(eq(claimLetters.id, letter.id));
		if (attempts < LETTER_CODE_ATTEMPTS) return "INVALID_CODE";
		await endLetter(tx, letter.id, { status: "failed" }, at);
		return "TOO_MANY_ATTEMPTS";
	});
	if (refusal) throw new ClaimError(refusal);
	try {
		return await evaluateClaim(db, input.claimId);
	} catch (error) {
		// Another claimant of the same page was verified between the two steps of the decision: read
		// again, the claim is a contest, for the administrators.
		if (error instanceof ClaimError && error.code === "NOT_APPROVABLE") {
			return evaluateClaim(db, input.claimId);
		}
		throw error;
	}
}

/** For the account's data export: what was asked for and what became of it, never a code. */
export async function exportLetters(db: Executor, claimIds: string[]) {
	if (claimIds.length === 0) return [];
	return db
		.select({
			claimId: claimLetters.claimId,
			status: claimLetters.status,
			cancelReason: claimLetters.cancelReason,
			recipient: claimLetters.recipient,
			addressLines: claimLetters.addressLines,
			wrongCodes: claimLetters.attempts,
			requestedAt: claimLetters.requestedAt,
			sentAt: claimLetters.sentAt,
			expiresAt: claimLetters.expiresAt,
			closedAt: claimLetters.closedAt,
		})
		.from(claimLetters)
		.where(inArray(claimLetters.claimId, claimIds));
}
