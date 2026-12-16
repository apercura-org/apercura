import { randomUUID } from "node:crypto";
import { otpChallenges } from "@apercura/db/schema";
import { and, asc, eq, gt, isNull, type SQL, sql } from "drizzle-orm";
import type { Executor, Transaction } from "~/server/db-executor";
import { newOtp, otpMatches, sealOtpCode } from "~/server/phi";
import { BOOKING_LIMITS } from "./config";
import { BookingError } from "./errors";

/*
 * The one-time codes that prove an email address: of a hold (`booking_email`) and of an entry of
 * the waiting list (`waitlist_email`). One set of rules for both: 30 minutes, 5 attempts over
 * every live code, 3 emails at least a minute apart.
 */

/** What a code proves the address of. */
type CodeSubject = { appointmentId: string } | { waitlistEntryId: string };

function ofSubject(subject: CodeSubject): SQL {
	return "appointmentId" in subject
		? eq(otpChallenges.appointmentId, subject.appointmentId)
		: eq(otpChallenges.waitlistEntryId, subject.waitlistEntryId);
}

/**
 * Creates a code challenge in the caller's transaction and returns its id; the caller enqueues
 * the email that carries it. The organization's data key must exist.
 */
export async function createCode(
	tx: Transaction,
	options: { organizationId: string; subject: CodeSubject; emailBidx: string; nowMs: number },
): Promise<string> {
	const id = randomUUID();
	const otp = newOtp();
	await tx.insert(otpChallenges).values({
		id,
		organizationId: options.organizationId,
		purpose: "appointmentId" in options.subject ? "booking_email" : "waitlist_email",
		...options.subject,
		targetBidx: options.emailBidx,
		codeHash: otp.hash,
		salt: otp.salt,
		codeEnc: await sealOtpCode(tx, options.organizationId, id, otp.code),
		expiresAt: new Date(options.nowMs + BOOKING_LIMITS.codeValidityMs),
		createdAt: new Date(options.nowMs),
	});
	return id;
}

/**
 * Whether `code` is one of the subject's live codes. Throws `CODE_EXPIRED` when none is left and
 * `TOO_MANY_ATTEMPTS` once the attempts are spent.
 */
export async function matchesCode(
	db: Executor,
	subject: CodeSubject,
	code: string,
	now: Date,
): Promise<boolean> {
	const challenges = await db
		.select()
		.from(otpChallenges)
		.where(
			and(ofSubject(subject), isNull(otpChallenges.consumedAt), gt(otpChallenges.expiresAt, now)),
		)
		.orderBy(asc(otpChallenges.createdAt));
	if (challenges.length === 0) {
		throw new BookingError("CODE_EXPIRED");
	}
	const attempts = Math.max(...challenges.map((challenge) => challenge.attempts));
	if (attempts >= BOOKING_LIMITS.codeAttempts) {
		throw new BookingError("TOO_MANY_ATTEMPTS");
	}
	return challenges.some((challenge) =>
		otpMatches(code.trim(), challenge.salt, challenge.codeHash),
	);
}

/** Counts a wrong code against every live code of the subject; returns the attempts left. */
export async function countWrongCode(
	db: Executor,
	subject: CodeSubject,
	now: Date,
): Promise<number> {
	const rows = await db
		.update(otpChallenges)
		.set({ attempts: sql`${otpChallenges.attempts} + 1` })
		.where(
			and(ofSubject(subject), isNull(otpChallenges.consumedAt), gt(otpChallenges.expiresAt, now)),
		)
		.returning({ attempts: otpChallenges.attempts });
	const attempts = Math.max(0, ...rows.map((row) => row.attempts));
	return Math.max(0, BOOKING_LIMITS.codeAttempts - attempts);
}

/** No code of the subject can be used again, and their encrypted copies are erased. */
export async function consumeCodes(tx: Transaction, subject: CodeSubject, now: Date) {
	await tx
		.update(otpChallenges)
		.set({ consumedAt: now, codeEnc: null })
		.where(and(ofSubject(subject), isNull(otpChallenges.consumedAt)));
}

/** Checks that one more code may be sent; returns how many remain after it. */
export async function assertMaySendCode(
	tx: Transaction,
	subject: CodeSubject,
	nowMs: number,
): Promise<number> {
	const sent = await tx
		.select({ createdAt: otpChallenges.createdAt, consumedAt: otpChallenges.consumedAt })
		.from(otpChallenges)
		.where(ofSubject(subject))
		.orderBy(asc(otpChallenges.createdAt));
	if (sent.some((challenge) => challenge.consumedAt !== null)) {
		throw new BookingError("TOO_MANY_ATTEMPTS");
	}
	if (sent.length >= BOOKING_LIMITS.codeSends) {
		throw new BookingError("RESEND_LIMIT");
	}
	const last = sent.at(-1);
	if (last && nowMs - last.createdAt.getTime() < BOOKING_LIMITS.resendIntervalMs) {
		throw new BookingError("RESEND_TOO_SOON");
	}
	return BOOKING_LIMITS.codeSends - sent.length - 1;
}
