import "server-only";
import {
	type EngagementStatus,
	engagementStatusOn,
	isLocumProfession,
	type LocumDay,
	type LocumParty,
	otherParty,
	type Settlement,
	type StatementDay,
	type StatementEvent,
	type StatementStatus,
	type StatementTerms,
	settleStatement,
	statementAfter,
	statementPeriods,
	USUAL_COLLECTOR,
} from "@apercura/core/locum";
import { FULL_SHARE_BPS } from "@apercura/core/retrocession";
import type { Database } from "@apercura/db";
import {
	locumEngagementDays,
	locumEngagements,
	locumFeeNotes,
	locumStatementDays,
	locumStatements,
} from "@apercura/db/schema";
import { and, asc, desc, eq, gte, inArray, lte, ne, or, type SQL, sql } from "drizzle-orm";
import type { StatementData } from "~/lib/locum-statement-schema";
import { isExclusionViolation } from "~/server/booking/errors";
import type { Executor, Transaction } from "~/server/db-executor";
import { markPathRead } from "~/server/notifications/inbox";
import { todayIn } from "./clock";
import { contentOf, latestConcluded } from "./contracts";
import { LocumError } from "./errors";
import { dropStatementNotices, statementPath, tellOfStatement } from "./notices";
import { ownProfileId } from "./profile";

/*
 * Statements of an engagement: the side that collected the fees writes one total per worked day,
 * the other accepts or contests. Every change locks the engagement first, then the statement, and
 * names the revision it was decided on. An accepted statement is final (the database refuses to
 * touch it): a correction is another statement, which replaces it once accepted in turn.
 */

/** Which side of an engagement the caller is, as the procedure established it. */
export type StatementParty =
	| { side: "practice"; organizationId: string }
	| { side: "locum"; userId: string };

type EngagementRow = typeof locumEngagements.$inferSelect;
export type StatementRow = typeof locumStatements.$inferSelect;

/** Statements somebody still has to finish or answer. */
const OPEN = ["draft", "sent", "contested"];

/** Condition on `locum.engagements`: the caller's own, on their side. */
export async function ofParty(db: Executor, party: StatementParty): Promise<SQL> {
	return party.side === "practice"
		? eq(locumEngagements.organizationId, party.organizationId)
		: eq(locumEngagements.profileId, await ownProfileId(db, party.userId));
}

/** What the other side may not see: a draft is its writer's own until it is sent. */
export function visibleTo(side: LocumParty) {
	return or(eq(locumStatements.collectedBy, side), ne(locumStatements.status, "draft"));
}

async function lockEngagement(
	tx: Transaction,
	party: StatementParty,
	engagementId: string,
): Promise<EngagementRow> {
	const [row] = await tx
		.select()
		.from(locumEngagements)
		.where(and(eq(locumEngagements.id, engagementId), await ofParty(tx, party)))
		.for("update");
	if (!row) throw new LocumError("NOT_FOUND");
	return row;
}

/** The statement and its engagement, locked, as the caller may see them. */
export async function lockStatement(tx: Transaction, party: StatementParty, statementId: string) {
	const [found] = await tx
		.select({ engagementId: locumStatements.engagementId })
		.from(locumStatements)
		.where(eq(locumStatements.id, statementId));
	if (!found) throw new LocumError("NOT_FOUND");
	const engagement = await lockEngagement(tx, party, found.engagementId);
	const [statement] = await tx
		.select()
		.from(locumStatements)
		.where(and(eq(locumStatements.id, statementId), visibleTo(party.side)))
		.for("update");
	if (!statement) throw new LocumError("NOT_FOUND");
	return { engagement, statement };
}

/** The agreed days, or those of one period, in order. */
async function engagementDays(
	db: Executor,
	engagementId: string,
	period?: { startsOn: string; endsOn: string },
): Promise<LocumDay[]> {
	const rows = await db
		.select({ date: locumEngagementDays.date, part: locumEngagementDays.part })
		.from(locumEngagementDays)
		.where(
			and(
				eq(locumEngagementDays.engagementId, engagementId),
				period ? gte(locumEngagementDays.date, period.startsOn) : undefined,
				period ? lte(locumEngagementDays.date, period.endsOn) : undefined,
			),
		)
		.orderBy(asc(locumEngagementDays.date));
	return rows as LocumDay[];
}

/** The worked days of a statement, with the part of the day the engagement gives them. */
async function statementDays(db: Executor, statementId: string): Promise<StatementDay[]> {
	const rows = await db
		.select({
			date: locumStatementDays.date,
			part: locumEngagementDays.part,
			feesCents: locumStatementDays.feesCents,
			travelCents: locumStatementDays.travelCents,
		})
		.from(locumStatementDays)
		.innerJoin(
			locumEngagementDays,
			and(
				eq(locumEngagementDays.engagementId, locumStatementDays.engagementId),
				eq(locumEngagementDays.date, locumStatementDays.date),
			),
		)
		.where(eq(locumStatementDays.statementId, statementId))
		.orderBy(asc(locumStatementDays.date));
	return rows as StatementDay[];
}

const termsOf = (row: StatementRow): StatementTerms => ({
	collectedBy: row.collectedBy as LocumParty,
	locumShareBps: row.locumShareBps,
	travelShareBps: row.travelShareBps,
	dailyMinimumCents: row.dailyMinimumCents,
});

/** Whether the terms say how to split what was collected. */
function settles(
	days: readonly { travelCents: number }[],
	terms: Omit<StatementTerms, "collectedBy">,
) {
	return (
		(terms.locumShareBps !== null || terms.dailyMinimumCents !== null) &&
		(terms.travelShareBps !== null || days.every((day) => day.travelCents === 0))
	);
}

/**
 * The terms both sides agreed on, which a statement starts from: those of their latest concluded
 * contract, else of the replacement, which says nothing of the travel allowances.
 */
async function agreedTerms(db: Executor, engagement: EngagementRow) {
	const contract = await latestConcluded(db, engagement.id);
	const { retrocessionPercent, dailyMinimumCents } = contract
		? contentOf(contract).terms
		: engagement;
	const locumShareBps = retrocessionPercent === null ? null : Math.round(retrocessionPercent * 100);
	const travel = contract && contentOf(contract).terms.travelAllowances;
	return {
		locumShareBps,
		travelShareBps:
			travel === "locum" ? FULL_SHARE_BPS : travel === "shared" ? locumShareBps : null,
		dailyMinimumCents,
		fromContract: contract !== null,
	};
}

/** New statements are for a confirmed or completed engagement somebody can still answer for. */
function requireAnswerable(engagement: EngagementRow) {
	if (engagement.status === "cancelled") throw new LocumError("ENGAGEMENT_CANCELLED");
	if (!engagement.organizationId || !engagement.profileId) throw new LocumError("OTHER_SIDE_LEFT");
}

/** Who collects the fees, the periods and the statements of an engagement, for either side. */
export async function engagementStatements(
	db: Database,
	input: { party: StatementParty; engagementId: string; nowMs: number },
) {
	const [engagement] = await db
		.select()
		.from(locumEngagements)
		.where(and(eq(locumEngagements.id, input.engagementId), await ofParty(db, input.party)));
	if (!engagement) throw new LocumError("NOT_FOUND");
	const { side } = input.party;
	const today = todayIn(engagement.timeZone, input.nowMs);
	const rows = await db
		.select({ statement: locumStatements, noteNumber: locumFeeNotes.number })
		.from(locumStatements)
		.leftJoin(locumFeeNotes, eq(locumFeeNotes.statementId, locumStatements.id))
		.where(eq(locumStatements.engagementId, engagement.id))
		.orderBy(asc(locumStatements.startsOn), desc(locumStatements.createdAt));
	const live = rows.filter(({ statement }) => statement.status !== "superseded");
	const code = engagement.professionCode;
	return {
		side,
		status: engagementStatusOn(
			{ status: engagement.status as EngagementStatus, endsOn: engagement.endsOn },
			today,
		),
		collectedBy: engagement.feesCollectedBy as LocumParty | null,
		usualCollector: isLocumProfession(code) ? USUAL_COLLECTOR[code] : null,
		/** Changing who collects waits for the statement being written or answered. */
		collectorLocked: live.some(({ statement }) => OPEN.includes(statement.status)),
		/** The periods no statement covers yet, and whether each has begun. */
		periods: statementPeriods(await engagementDays(db, engagement.id))
			.filter(({ from, to }) =>
				live.every(({ statement }) => statement.endsOn < from || statement.startsOn > to),
			)
			.map((period) => ({ ...period, started: period.from <= today })),
		statements: rows
			.filter(({ statement }) => statement.collectedBy === side || statement.status !== "draft")
			.map(({ statement, noteNumber }) => ({
				id: statement.id,
				startsOn: statement.startsOn,
				endsOn: statement.endsOn,
				status: statement.status as StatementStatus,
				correction: statement.correctsId !== null,
				dueCents: statement.dueCents,
				dueFrom: statement.dueFrom as LocumParty | null,
				noteNumber,
			})),
	};
}

/** Either side says who collects. The statements already there keep the answer they were written on. */
export async function setCollector(
	db: Database,
	input: { party: StatementParty; engagementId: string; collectedBy: LocumParty },
) {
	await db.transaction(async (tx) => {
		const engagement = await lockEngagement(tx, input.party, input.engagementId);
		if (engagement.status === "cancelled") throw new LocumError("ENGAGEMENT_CANCELLED");
		if (engagement.feesCollectedBy === input.collectedBy) return;
		const [open] = await tx
			.select({ id: locumStatements.id })
			.from(locumStatements)
			.where(
				and(eq(locumStatements.engagementId, engagement.id), inArray(locumStatements.status, OPEN)),
			)
			.limit(1);
		if (open) throw new LocumError("COLLECTOR_LOCKED");
		await tx
			.update(locumEngagements)
			.set({ feesCollectedBy: input.collectedBy })
			.where(eq(locumEngagements.id, engagement.id));
	});
}

/** Two open statements on the same days: the exclusion constraint says so, whatever raced. */
async function refuseOverlap<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if (isExclusionViolation(error)) throw new LocumError("PERIOD_TAKEN");
		throw error;
	}
}

/** Starts the statement of a period (`month`, or the whole engagement) with the agreed terms. */
export async function createStatement(
	db: Database,
	input: { party: StatementParty; engagementId: string; month: string | null; nowMs: number },
): Promise<{ id: string }> {
	return refuseOverlap(() =>
		db.transaction(async (tx) => {
			const engagement = await lockEngagement(tx, input.party, input.engagementId);
			requireAnswerable(engagement);
			if (!engagement.feesCollectedBy) throw new LocumError("COLLECTOR_REQUIRED");
			if (engagement.feesCollectedBy !== input.party.side) throw new LocumError("NOT_COLLECTOR");
			const period = statementPeriods(await engagementDays(tx, engagement.id)).find(
				({ month }) => month === input.month,
			);
			if (!period) throw new LocumError("NOT_FOUND");
			if (period.from > todayIn(engagement.timeZone, input.nowMs)) {
				throw new LocumError("PERIOD_NOT_STARTED");
			}
			const [accepted] = await tx
				.select({ id: locumStatements.id })
				.from(locumStatements)
				.where(
					and(
						eq(locumStatements.engagementId, engagement.id),
						eq(locumStatements.status, "accepted"),
						lte(locumStatements.startsOn, period.to),
						gte(locumStatements.endsOn, period.from),
					),
				)
				.limit(1);
			if (accepted) throw new LocumError("PERIOD_TAKEN");
			const { fromContract: _, ...terms } = await agreedTerms(tx, engagement);
			const [statement] = await tx
				.insert(locumStatements)
				.values({
					engagementId: engagement.id,
					month: period.month,
					startsOn: period.from,
					endsOn: period.to,
					collectedBy: input.party.side,
					...terms,
				})
				.returning({ id: locumStatements.id });
			if (!statement) throw new Error("Statement not inserted");
			return statement;
		}),
	);
}

/** Starts a correction: a copy of an accepted statement, for the side that wrote it to change. */
export async function correctStatement(
	db: Database,
	input: { party: StatementParty; statementId: string },
): Promise<{ id: string }> {
	return refuseOverlap(() =>
		db.transaction(async (tx) => {
			const { engagement, statement } = await lockStatement(tx, input.party, input.statementId);
			requireAnswerable(engagement);
			if (statement.collectedBy !== input.party.side) throw new LocumError("NOT_COLLECTOR");
			if (statement.status !== "accepted") throw new LocumError("TRANSITION_REFUSED");
			const [copy] = await tx
				.insert(locumStatements)
				.values({
					engagementId: statement.engagementId,
					correctsId: statement.id,
					month: statement.month,
					startsOn: statement.startsOn,
					endsOn: statement.endsOn,
					collectedBy: statement.collectedBy,
					locumShareBps: statement.locumShareBps,
					travelShareBps: statement.travelShareBps,
					dailyMinimumCents: statement.dailyMinimumCents,
					note: statement.note,
				})
				.returning({ id: locumStatements.id });
			if (!copy) throw new Error("Correction not inserted");
			await tx.execute(sql`
				insert into locum.statement_days
					(statement_id, engagement_id, date, fees_cents, travel_cents)
				select ${copy.id}::uuid, d.engagement_id, d.date, d.fees_cents, d.travel_cents
				from locum.statement_days d where d.statement_id = ${statement.id}::uuid
			`);
			return copy;
		}),
	);
}

interface StatementAt {
	party: StatementParty;
	statementId: string;
	/** The revision the caller read. */
	revision: number;
}

/** Locks a statement for `event`, refused unless it is this side's to do in the present state. */
async function lockFor(
	tx: Transaction,
	{ party, statementId, revision }: StatementAt,
	event: StatementEvent,
) {
	const locked = await lockStatement(tx, party, statementId);
	const { statement } = locked;
	const status = statementAfter(statement.status as StatementStatus, event);
	const answers = event === "accept" || event === "contest";
	const writer = statement.collectedBy === party.side;
	if (!status || answers === writer) throw new LocumError("TRANSITION_REFUSED");
	if (statement.revision !== revision) throw new LocumError("STALE_REVISION");
	return { ...locked, status };
}

async function change(tx: Transaction, statement: StatementRow, set: Partial<StatementRow>) {
	const revision = statement.revision + 1;
	await tx
		.update(locumStatements)
		.set({ ...set, revision })
		.where(eq(locumStatements.id, statement.id));
	return { revision };
}

/** Replaces what a draft says. Days outside the engagement, or still to come, are refused. */
export async function saveStatement(
	db: Database,
	input: StatementAt & { data: StatementData; nowMs: number },
): Promise<{ revision: number }> {
	return db.transaction(async (tx) => {
		const { engagement, statement } = await lockFor(tx, input, "edit");
		const { days, ...terms } = input.data;
		const known = new Set(
			(await engagementDays(tx, engagement.id, statement)).map((day) => day.date),
		);
		if (days.some((day) => !known.has(day.date))) throw new LocumError("UNKNOWN_DAY");
		const today = todayIn(engagement.timeZone, input.nowMs);
		if (days.some((day) => day.date > today)) throw new LocumError("FUTURE_DAY");
		if (!settles(days, terms)) throw new LocumError("TERMS_REQUIRED");
		await tx.delete(locumStatementDays).where(eq(locumStatementDays.statementId, statement.id));
		if (days.length > 0) {
			await tx.insert(locumStatementDays).values(
				days.map((day) => ({
					statementId: statement.id,
					engagementId: statement.engagementId,
					...day,
				})),
			);
		}
		return change(tx, statement, terms);
	});
}

/** Removes a draft: nobody else ever saw it. */
export async function discardStatement(db: Database, input: StatementAt) {
	await db.transaction(async (tx) => {
		const { statement } = await lockFor(tx, input, "edit");
		await tx.delete(locumStatements).where(eq(locumStatements.id, statement.id));
	});
}

/**
 * Sends a draft to the other side, once the last day of its period has come: the debt is worked
 * out and written then, and nothing changes until it is answered or taken back. A correction may
 * hold no day, to cancel what the statement it corrects said.
 */
export async function sendStatement(db: Database, input: StatementAt & { nowMs: number }) {
	return db.transaction(async (tx) => {
		const { engagement, statement, status } = await lockFor(tx, input, "send");
		requireAnswerable(engagement);
		if (statement.endsOn > todayIn(engagement.timeZone, input.nowMs)) {
			throw new LocumError("PERIOD_NOT_OVER");
		}
		const days = await statementDays(tx, statement.id);
		if (days.length === 0 && !statement.correctsId) throw new LocumError("NO_DAYS");
		const terms = termsOf(statement);
		if (!settles(days, terms)) throw new LocumError("TERMS_REQUIRED");
		const { due } = settleStatement(days, terms);
		const sent = await change(tx, statement, {
			status,
			sentAt: new Date(input.nowMs),
			dueCents: due?.cents ?? 0,
			dueFrom: due?.from ?? null,
		});
		await tellOfStatement(tx, engagement, input.party.side, {
			kind: "locum_statement_sent",
			statementId: statement.id,
			...sent,
		});
		return sent;
	});
}

/**
 * The writer takes a sent statement back, or reworks one that was contested: a draft again, which
 * the other side cannot open, so what either was told of it goes.
 */
export async function reviseStatement(db: Database, input: StatementAt) {
	return db.transaction(async (tx) => {
		const { statement, status } = await lockFor(tx, input, "revise");
		await dropStatementNotices(tx, [statement.id]);
		return change(tx, statement, { status, sentAt: null, dueCents: null, dueFrom: null });
	});
}

/** The other side agrees: the statement is final, and the one it corrects is replaced. */
export async function acceptStatement(db: Database, input: StatementAt & { nowMs: number }) {
	return db.transaction(async (tx) => {
		const { engagement, statement, status } = await lockFor(tx, input, "accept");
		let countedOn: string | null = null;
		if (statement.correctsId) {
			const [corrected] = await tx
				.select()
				.from(locumStatements)
				.where(eq(locumStatements.id, statement.correctsId))
				.for("update");
			const superseded =
				corrected && statementAfter(corrected.status as StatementStatus, "supersede");
			if (!superseded) throw new LocumError("TRANSITION_REFUSED");
			await change(tx, corrected, { status: superseded });
			countedOn = corrected.countedOn;
		}
		const accepted = await change(tx, statement, {
			status,
			acceptedAt: new Date(input.nowMs),
			countedOn: countedOn ?? todayIn(engagement.timeZone, input.nowMs),
			contestReason: null,
		});
		await tellOfStatement(tx, engagement, input.party.side, {
			kind: "locum_statement_accepted",
			statementId: statement.id,
			...accepted,
		});
		return accepted;
	});
}

/** The other side disagrees, with a reason the writer reads. */
export async function contestStatement(db: Database, input: StatementAt & { reason: string }) {
	return db.transaction(async (tx) => {
		const { engagement, statement, status } = await lockFor(tx, input, "contest");
		const contested = await change(tx, statement, { status, contestReason: input.reason });
		await tellOfStatement(tx, engagement, input.party.side, {
			kind: "locum_statement_contested",
			statementId: statement.id,
			...contested,
		});
		return contested;
	});
}

/**
 * Settles what the caller was told of a statement they have on screen, so that no e-mail follows.
 * Locked, and only at the revision they read: what came since is still to be seen.
 */
export async function markStatementRead(db: Database, input: StatementAt & { userId: string }) {
	await db.transaction(async (tx) => {
		const { statement } = await lockStatement(tx, input.party, input.statementId);
		if (statement.revision !== input.revision) return;
		await markPathRead(tx, input.userId, statementPath(statement.id));
	});
}

/** Everything a statement says, for the page and the printed document. */
export async function statement(
	db: Database,
	input: { party: StatementParty; statementId: string; nowMs: number },
) {
	const { side } = input.party;
	const [row] = await db
		.select({ statement: locumStatements, engagement: locumEngagements, note: locumFeeNotes })
		.from(locumStatements)
		.innerJoin(locumEngagements, eq(locumEngagements.id, locumStatements.engagementId))
		.leftJoin(locumFeeNotes, eq(locumFeeNotes.statementId, locumStatements.id))
		.where(
			and(
				eq(locumStatements.id, input.statementId),
				await ofParty(db, input.party),
				visibleTo(side),
			),
		);
	if (!row) throw new LocumError("NOT_FOUND");
	const { statement: own, engagement, note } = row;
	const worked = await statementDays(db, own.id);
	const terms = termsOf(own);
	const amounts = new Map(worked.map((day) => [day.date, day]));
	const today = todayIn(engagement.timeZone, input.nowMs);
	const [correction] = await db
		.select({ id: locumStatements.id })
		.from(locumStatements)
		.where(and(eq(locumStatements.correctsId, own.id), visibleTo(side)))
		.orderBy(desc(locumStatements.createdAt))
		.limit(1);
	const [corrected] = own.correctsId
		? await db
				.select({ id: locumStatements.id, acceptedAt: locumStatements.acceptedAt })
				.from(locumStatements)
				.where(eq(locumStatements.id, own.correctsId))
		: [];
	const settlement: Settlement | null = settles(worked, terms)
		? settleStatement(worked, terms)
		: null;
	return {
		id: own.id,
		side,
		/** The caller's side collected the fees: the statement is theirs to write. */
		writer: own.collectedBy === side,
		status: own.status as StatementStatus,
		revision: own.revision,
		startsOn: own.startsOn,
		endsOn: own.endsOn,
		periodOver: own.endsOn <= today,
		today,
		terms,
		/** What both sides agreed on, when the statement says otherwise. */
		agreed: await agreedTerms(db, engagement),
		note: own.note,
		contestReason: own.contestReason,
		sentAt: own.sentAt,
		acceptedAt: own.acceptedAt,
		worked,
		/** Every agreed day of the period; `amounts` is null when it was not worked. */
		days: (await engagementDays(db, engagement.id, own)).map((day) => ({
			...day,
			amounts: amounts.get(day.date) ?? null,
		})),
		settlement,
		engagement: {
			id: engagement.id,
			status: engagementStatusOn(
				{ status: engagement.status as EngagementStatus, endsOn: engagement.endsOn },
				today,
			),
			locumName: engagement.locumName,
			replacedName: engagement.replacedName,
			organizationName: engagement.organizationName,
			addressLine: engagement.addressLine,
			postcode: engagement.postcode,
			town: engagement.town,
			timeZone: engagement.timeZone,
		},
		corrects: corrected ?? null,
		correctedBy: correction?.id ?? null,
		/** The fee note, for both sides. `mine`: the caller's side is the one owed, and issues it. */
		feeNote: {
			mine: own.dueFrom !== null && otherParty(own.dueFrom as LocumParty) === side,
			issued: note ? { id: note.id, number: note.number, issuedOn: note.issuedOn } : null,
		},
	};
}
export type Statement = Awaited<ReturnType<typeof statement>>;
