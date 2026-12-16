import "server-only";
import { randomUUID } from "node:crypto";
import {
	type AnswerStatus,
	answerContactsVisible,
	answerRefusal,
	type OpeningKind,
	type StoredOpeningStatus,
} from "@apercura/core/openings";
import type { Database } from "@apercura/db";
import { locumOpeningAnswers, locumOpenings } from "@apercura/db/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import { isUniqueViolation } from "~/server/booking/errors";
import { pageStanding, requireReplacedPractitioner } from "~/server/locum/eligibility";
import { LocumError } from "~/server/locum/errors";
import { openAnswer, sealAnswer } from "./answer-text";
import { OPENING_LIMITS } from "./config";
import { OpeningError, type OpeningErrorCode } from "./errors";
import { tellPerson, tellPractice } from "./notices";
import type { MomentCursor } from "./openings";
import { isOffered, requireReader } from "./search";

/*
 * Answers to an opening. Always locked in the same order, the opening then the answer, so that a
 * practice that ends its opening and one that decides on an answer never wait for each other.
 */

const REFUSALS = {
	own_practice: "OWN_PRACTICE",
	profession: "WRONG_PROFESSION",
} as const satisfies Record<string, OpeningErrorCode>;

/** Answers an opening, once and for all: withdrawing it does not give a second try. */
export async function answerOpening(
	db: Database,
	input: { userId: string; openingId: string; message: string; nowMs: number },
) {
	try {
		return await db.transaction(async (tx) => {
			// Shared: a practice ending the opening waits, the other people who answer do not.
			const [opening] = await tx
				.select()
				.from(locumOpenings)
				.where(eq(locumOpenings.id, input.openingId))
				.for("share");
			if (!opening || opening.status === "draft") throw new OpeningError("NOT_FOUND");
			const reader = await requireReader(tx, input.userId);
			const refusal = answerRefusal(reader, {
				kind: opening.kind as OpeningKind,
				professionCode: opening.professionCode,
				organizationId: opening.organizationId,
			});
			if (refusal) throw new OpeningError(REFUSALS[refusal]);
			if (!(await isOffered(tx, opening.id, input.nowMs))) {
				throw new OpeningError("OPENING_CLOSED");
			}
			const id = randomUUID();
			await tx.insert(locumOpeningAnswers).values({
				id,
				openingId: opening.id,
				userId: input.userId,
				practitionerId: reader.practitionerId,
				messageEnc: sealAnswer(input.message, id),
			});
			await tellPractice(tx, opening.organizationId, "read", {
				kind: "opening_answer_received",
				openingId: opening.id,
				dedupeKey: `opening-answer:${id}:received`,
			});
			return { id };
		});
	} catch (error) {
		if (isUniqueViolation(error, "opening_answers_person_uq")) {
			throw new OpeningError("ALREADY_ANSWERED");
		}
		throw error;
	}
}

/**
 * Takes an answer back, also once accepted: its text is erased and neither side reads the other's
 * address any more.
 */
export async function withdrawAnswer(
	db: Database,
	input: { userId: string; answerId: string; nowMs: number },
) {
	const updated = await db
		.update(locumOpeningAnswers)
		.set({ status: "withdrawn", messageEnc: null, decidedAt: new Date(input.nowMs) })
		.where(
			and(
				eq(locumOpeningAnswers.id, input.answerId),
				eq(locumOpeningAnswers.userId, input.userId),
				inArray(locumOpeningAnswers.status, ["pending", "accepted", "declined", "closed"]),
			),
		)
		.returning({ id: locumOpeningAnswers.id });
	if (updated.length === 0) throw new OpeningError("ANSWER_CLOSED");
}

/**
 * The practice accepts the contact, or declines. Accepting shows each side the other's e-mail
 * address and promises nothing else: the opening stays as it is, and others may be accepted too.
 */
export async function decideAnswer(
	db: Database,
	input: {
		organizationId: string;
		answerId: string;
		decision: "accepted" | "declined";
		nowMs: number;
	},
) {
	await db.transaction(async (tx) => {
		const [opening] = await tx.execute<{ id: string }>(sql`
			select m.id from locum.openings m
			where m.organization_id = ${input.organizationId} and m.id = (
				select opening_id from locum.opening_answers where id = ${input.answerId}::uuid
			)
			for share of m
		`);
		if (!opening) throw new OpeningError("NOT_FOUND");
		const [decided] = await tx
			.update(locumOpeningAnswers)
			.set({ status: input.decision, decidedAt: new Date(input.nowMs) })
			.where(
				and(eq(locumOpeningAnswers.id, input.answerId), eq(locumOpeningAnswers.status, "pending")),
			)
			.returning({ userId: locumOpeningAnswers.userId });
		if (!decided) throw new OpeningError("ANSWER_CLOSED");
		if (input.decision === "accepted") {
			// Two names are about to be trusted: both pages still have to be theirs.
			await requireReplacedPractitioner(tx, input.organizationId);
			if (!(await pageStanding(tx, decided.userId))) throw new LocumError("LOCUM_NOT_ELIGIBLE");
		}
		await tellPerson(tx, [decided.userId], {
			kind: `opening_answer_${input.decision}`,
			openingId: opening.id,
			dedupeKey: `opening-answer:${input.answerId}:${input.decision}`,
		});
	});
}

/**
 * The answers one of the practice's openings received: the person's name, page and message, and
 * their e-mail address once accepted. Nothing of those who took theirs back but the fact.
 */
export async function openingAnswers(
	db: Database,
	input: { organizationId: string; openingId: string; nowMs: number },
) {
	const rows = await db.execute<{
		id: string;
		status: AnswerStatus;
		message_enc: string | null;
		name: string;
		slug: string;
		listing_slug: string | null;
		email: string;
		opening_status: StoredOpeningStatus;
		confirmed_ms: number | null;
		ended_ms: number | null;
	}>(sql`
		select a.id, a.status, a.message_enc, p.first_name || ' ' || p.last_name as name, p.slug,
			p.listing_slug, u.email, m.status as opening_status,
			extract(epoch from m.confirmed_at)::float8 * 1000 as confirmed_ms,
			extract(epoch from m.ended_at)::float8 * 1000 as ended_ms
		from locum.opening_answers a
		join locum.openings m on m.id = a.opening_id
		join directory.practitioners p on p.id = a.practitioner_id
		join directory."user" u on u.id = a.user_id
		where m.id = ${input.openingId}::uuid and m.organization_id = ${input.organizationId}
			and a.status <> 'withdrawn'
		order by (a.status = 'accepted') desc, (a.status = 'pending') desc, a.created_at, a.id
	`);
	return [...rows].map((row) => ({
		id: row.id,
		status: row.status,
		message: row.message_enc === null ? null : openAnswer(row.message_enc, row.id),
		name: row.name,
		slug: row.slug,
		listingSlug: row.listing_slug,
		email: answerContactsVisible(
			row,
			{ status: row.opening_status, confirmedAt: row.confirmed_ms, endedAt: row.ended_ms },
			input.nowMs,
		)
			? row.email
			: null,
	}));
}

/** The caller's own answers, latest first. The facts printed never tell whose opening it is. */
export async function myAnswers(
	db: Database,
	input: { userId: string; cursor: MomentCursor | null },
) {
	const rows = await db.execute<{
		id: string;
		opening_id: string;
		status: AnswerStatus;
		kind: OpeningKind;
		listing_slug: string;
		town: string | null;
		created_at: string;
		created_ms: number;
	}>(sql`
		select a.id, a.opening_id, a.status, m.kind, m.listing_slug,
			coalesce(pl.name, s.commune_label) as town, a.created_at::text,
			extract(epoch from a.created_at)::float8 * 1000 as created_ms
		from locum.opening_answers a
		join locum.openings m on m.id = a.opening_id
		left join directory.sites s on s.id = m.site_id
		left join directory.places pl on pl.id = s.place_id
		where a.user_id = ${input.userId}
			${input.cursor ? sql`and (a.created_at, a.id) < (${input.cursor.at}::timestamptz, ${input.cursor.id}::uuid)` : sql``}
		order by a.created_at desc, a.id desc
		limit ${OPENING_LIMITS.pageSize + 1}
	`);
	const page = [...rows].slice(0, OPENING_LIMITS.pageSize);
	const last = page.at(-1);
	return {
		items: page.map((row) => ({
			id: row.id,
			openingId: row.opening_id,
			status: row.status,
			kind: row.kind,
			listingSlug: row.listing_slug,
			town: row.town,
			answeredAt: new Date(row.created_ms),
		})),
		nextCursor: rows.length > page.length && last ? { at: last.created_at, id: last.id } : null,
	};
}
