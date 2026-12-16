import { randomUUID } from "node:crypto";
import {
	type DayHalf,
	nextKnownFree,
	type WaitlistCriteria,
	waitlistStart,
	weekdaysUntil,
} from "@apercura/core/booking";
import { instantToLocalDate, parseLocalDate } from "@apercura/core/time";
import { waitlistEntries } from "@apercura/db/schema";
import { and, count, eq, ne, sql } from "drizzle-orm";
import type { Locale } from "~/i18n/locales";
import type { Transaction } from "~/server/db-executor";
import {
	ensureOrganizationKey,
	hashOpaqueToken,
	newOpaqueToken,
	normalizePatientEmail,
	patientIndexes,
	sealWaitlistEmail,
} from "~/server/phi";
import { type CalendarRow, findCalendar, findType } from "../availability";
import { assertMaySendCode, consumeCodes, countWrongCode, createCode, matchesCode } from "../codes";
import { BOOKING_LIMITS, waitlistEnabled } from "../config";
import { BookingError } from "../errors";
import { enqueueWaitlistMail } from "../outbox";
import { drainLater } from "../outbox-worker";
import { verifyProof } from "../proof";
import { type BookingRuntime, limit } from "../runtime";
import { bookableStarts } from "./openings";

type EntryRow = typeof waitlistEntries.$inferSelect;

interface JoinInput extends WaitlistCriteria {
	calendarId: string;
	typeId: string;
	email: string;
	locale: Locale;
	/** Solved ALTCHA challenge (base64 JSON). */
	proof: string;
}

/** Refuses dates and days no slot could ever match; returns them deduplicated and sorted. */
function checkCriteria(input: WaitlistCriteria, calendar: CalendarRow, nowMs: number) {
	const today = instantToLocalDate(nowMs, calendar.timeZone);
	let last: ReturnType<typeof parseLocalDate>;
	try {
		last = parseLocalDate(input.lastDate);
	} catch {
		throw new BookingError("INVALID_INPUT");
	}
	const weekdays = [...new Set(input.weekdays)].sort();
	const dayHalves = (["morning", "afternoon"] satisfies DayHalf[]).filter((half) =>
		input.dayHalves.includes(half),
	);
	const possible: ReadonlySet<number> = weekdaysUntil(today, input.lastDate);
	if (
		last.compare(today) < 0 ||
		last.compare(today.add({ days: BOOKING_LIMITS.waitlistMaxDays })) > 0 ||
		dayHalves.length === 0 ||
		!weekdays.some((weekday) => possible.has(weekday))
	) {
		throw new BookingError("INVALID_INPUT");
	}
	return { lastDate: last.toString(), weekdays, dayHalves };
}

async function sendCode(
	tx: Transaction,
	entry: Pick<EntryRow, "id" | "organizationId" | "emailBidx">,
	nowMs: number,
) {
	const otpChallengeId = await createCode(tx, {
		organizationId: entry.organizationId,
		subject: { waitlistEntryId: entry.id },
		emailBidx: entry.emailBidx,
		nowMs,
	});
	return enqueueWaitlistMail(tx, [
		{
			organizationId: entry.organizationId,
			kind: "waitlist_code",
			entryId: entry.id,
			otpChallengeId,
			dedupeKey: `waitlist_code:${otpChallengeId}`,
		},
	]);
}

/**
 * `booking.waitlist.join`: the same proof of work and limits as a hold, then an unconfirmed entry
 * and a code by email. The answer never tells whether the address already waits: a second
 * registration goes through the same steps and updates the first one once confirmed.
 */
export async function joinWaitlist(rt: BookingRuntime, input: JoinInput) {
	if (!waitlistEnabled()) {
		throw new BookingError("NOT_FOUND");
	}
	await limit(rt, rt.clientKey("waitlist-join"), BOOKING_LIMITS.waitlistJoinsPerIp);
	if (!(await verifyProof(rt, input.proof))) {
		throw new BookingError("PROOF_REQUIRED");
	}
	const nowMs = rt.nowMs();
	const calendar = await findCalendar(rt.db, input.calendarId, { openOnly: true });
	if (!calendar.waitlistEnabled) {
		throw new BookingError("NOT_FOUND");
	}
	const type = await findType(rt.db, calendar.id, input.typeId);
	const email = normalizePatientEmail(input.email);
	const criteria = checkCriteria(input, calendar, nowMs);
	const { emailBidx } = patientIndexes(calendar.organizationId, { email });
	if (!email || !emailBidx) {
		throw new BookingError("INVALID_INPUT");
	}
	await limit(
		rt,
		`waitlist-join-email:${calendar.organizationId}:${emailBidx}`,
		BOOKING_LIMITS.waitlistJoinsPerEmail,
	);
	const [waiting] = await rt.db
		.select({ n: count() })
		.from(waitlistEntries)
		.where(and(eq(waitlistEntries.calendarId, calendar.id), eq(waitlistEntries.status, "active")));
	if ((waiting?.n ?? 0) >= BOOKING_LIMITS.waitlistPerCalendar) {
		throw new BookingError("WAITLIST_FULL");
	}

	// What the person could already book when they asked: read now, not once the code is entered,
	// so a slot that comes free in between is still news.
	const starts = await bookableStarts(rt.db, calendar, type, criteria.lastDate, nowMs);
	const knownFreeMs = nextKnownFree(
		{ ...criteria, knownFreeMs: nowMs },
		starts.map((ms) => waitlistStart(ms, calendar.timeZone)),
	);
	const id = randomUUID();
	const token = newOpaqueToken();
	await ensureOrganizationKey(rt.db, calendar.organizationId);
	const outboxIds = await rt.db.transaction(async (tx) => {
		await tx.insert(waitlistEntries).values({
			id,
			organizationId: calendar.organizationId,
			calendarId: calendar.id,
			appointmentTypeId: type.id,
			emailEnc: await sealWaitlistEmail(tx, calendar.organizationId, id, email),
			emailBidx,
			locale: input.locale,
			...criteria,
			accessTokenHash: hashOpaqueToken(token),
			knownFreeAt: knownFreeMs === null ? null : new Date(knownFreeMs),
			createdAt: new Date(nowMs),
			updatedAt: new Date(nowMs),
		});
		return sendCode(tx, { id, organizationId: calendar.organizationId, emailBidx }, nowMs);
	});
	drainLater(rt, outboxIds);
	return { token, codeExpiresAt: new Date(nowMs + BOOKING_LIMITS.codeValidityMs) };
}

async function findByToken(rt: BookingRuntime, token: string): Promise<EntryRow> {
	if (!waitlistEnabled()) {
		throw new BookingError("NOT_FOUND");
	}
	await limit(rt, rt.clientKey("waitlist-verify"), BOOKING_LIMITS.verifiesPerIp);
	const [entry] = await rt.db
		.select()
		.from(waitlistEntries)
		.where(eq(waitlistEntries.accessTokenHash, hashOpaqueToken(token)))
		.limit(1);
	if (!entry) {
		throw new BookingError("NOT_FOUND");
	}
	return entry;
}

/**
 * `booking.waitlist.verify`: the code proves the address and the entry becomes active, behind
 * everyone already waiting. An address that already waits for the same reason keeps its place,
 * with its new dates and days, and the six hours since its last alert.
 */
export async function verifyWaitlist(
	rt: BookingRuntime,
	input: { token: string; code: string },
): Promise<{ status: "active" } | { status: "invalid_code"; attemptsLeft: number }> {
	const found = await findByToken(rt, input.token);
	if (found.status === "active") {
		// Already confirmed (double submit): same answer.
		return { status: "active" };
	}
	const nowMs = rt.nowMs();
	const now = new Date(nowMs);
	const subject = { waitlistEntryId: found.id };
	if (!(await matchesCode(rt.db, subject, input.code, now))) {
		const attemptsLeft = await countWrongCode(rt.db, subject, now);
		if (attemptsLeft === 0) {
			await rt.db
				.delete(waitlistEntries)
				.where(and(eq(waitlistEntries.id, found.id), ne(waitlistEntries.status, "active")));
		}
		return { status: "invalid_code", attemptsLeft };
	}

	const outboxIds = await rt.db.transaction(async (tx) => {
		// The calendar's row orders registrations, the switch of the waiting list and the job.
		const [calendar] = await tx.execute<{ waitlist_enabled: boolean }>(sql`
			select waitlist_enabled from care.calendars where id = ${found.calendarId}
			for no key update
		`);
		const [entry] = await tx
			.select()
			.from(waitlistEntries)
			.where(eq(waitlistEntries.id, found.id))
			.for("update")
			.limit(1);
		if (!calendar?.waitlist_enabled || !entry) {
			throw new BookingError("NOT_FOUND");
		}
		if (entry.status === "active") {
			return [];
		}
		const [earlier] = await tx
			.select({ id: waitlistEntries.id })
			.from(waitlistEntries)
			.where(
				and(
					eq(waitlistEntries.calendarId, entry.calendarId),
					eq(waitlistEntries.appointmentTypeId, entry.appointmentTypeId),
					eq(waitlistEntries.emailBidx, entry.emailBidx),
					eq(waitlistEntries.status, "active"),
				),
			)
			.for("update")
			.limit(1);
		let activeId = entry.id;
		if (earlier) {
			activeId = earlier.id;
			await tx.delete(waitlistEntries).where(eq(waitlistEntries.id, entry.id));
			await tx
				.update(waitlistEntries)
				.set({
					locale: entry.locale,
					lastDate: entry.lastDate,
					weekdays: entry.weekdays,
					dayHalves: entry.dayHalves,
					accessTokenHash: entry.accessTokenHash,
					knownFreeAt: entry.knownFreeAt,
					alertsSent: 0,
					updatedAt: now,
				})
				.where(eq(waitlistEntries.id, earlier.id));
		} else {
			await consumeCodes(tx, subject, now);
			await tx
				.update(waitlistEntries)
				.set({ status: "active", confirmedAt: now, updatedAt: now })
				.where(eq(waitlistEntries.id, entry.id));
		}
		return enqueueWaitlistMail(tx, [
			{
				organizationId: entry.organizationId,
				kind: "waitlist_joined",
				entryId: activeId,
				dedupeKey: `waitlist_joined:${entry.id}`,
			},
		]);
	});
	drainLater(rt, outboxIds);
	return { status: "active" };
}

/** `booking.waitlist.resendCode`: a new code, under the limits of a booking's codes. */
export async function resendWaitlistCode(rt: BookingRuntime, token: string) {
	const found = await findByToken(rt, token);
	const nowMs = rt.nowMs();
	await ensureOrganizationKey(rt.db, found.organizationId);
	const result = await rt.db.transaction(async (tx) => {
		const [entry] = await tx
			.select()
			.from(waitlistEntries)
			.where(and(eq(waitlistEntries.id, found.id), eq(waitlistEntries.status, "unconfirmed")))
			.for("update")
			.limit(1);
		if (!entry) {
			throw new BookingError("NOT_FOUND");
		}
		const sendsLeft = await assertMaySendCode(tx, { waitlistEntryId: entry.id }, nowMs);
		return { sendsLeft, outboxIds: await sendCode(tx, entry, nowMs) };
	});
	drainLater(rt, result.outboxIds);
	return {
		codeExpiresAt: new Date(nowMs + BOOKING_LIMITS.codeValidityMs),
		sendsLeft: result.sendsLeft,
	};
}
