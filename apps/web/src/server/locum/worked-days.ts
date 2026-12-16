import "server-only";
import { type LocumDay, statementPeriod, workedDaysProblem } from "@apercura/core/locum";
import type { Database } from "@apercura/db";
import {
	locumStatementDays,
	locumStatements,
	locumWorkedDayLists,
	locumWorkedDays,
} from "@apercura/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import type { Transaction } from "~/server/db-executor";
import { correctionsEnabled } from "./config";
import {
	daysAccepted,
	daysBeforeCancellation,
	statementDays,
	workedLists,
} from "./engagement-days";
import { LocumError } from "./errors";
import { dropStatementNotices, tellOfWorkedDays } from "./notices";
import { lockEngagement, OPEN_STATEMENTS, type StatementParty } from "./statements";

/*
 * A replacement cancelled after it began: one side lists the days worked until then, the other
 * confirms, or sends its own list instead. Once agreed, the list takes the place of the planned
 * days (engagement-days.ts). A mistake found later is another list, confirmed in turn.
 */

/** Locks the engagement of a list, refused unless it was cancelled after it began. */
async function lockCancelled(tx: Transaction, party: StatementParty, engagementId: string) {
	if (!correctionsEnabled()) throw new LocumError("NOT_FOUND");
	const engagement = await lockEngagement(tx, party, engagementId);
	if (engagement.status !== "cancelled") throw new LocumError("TRANSITION_REFUSED");
	const workable = await daysBeforeCancellation(tx, engagement);
	if (workable.length === 0) throw new LocumError("ENGAGEMENT_CANCELLED");
	if (!engagement.organizationId || !engagement.profileId) throw new LocumError("OTHER_SIDE_LEFT");
	return { engagement, workable };
}

async function refuseProblem(
	tx: Transaction,
	engagementId: string,
	days: readonly LocumDay[],
	workable: readonly LocumDay[],
) {
	const problem = workedDaysProblem(days, workable, await daysAccepted(tx, engagementId));
	if (problem) throw new LocumError(problem === "settled" ? "DAY_SETTLED" : "UNKNOWN_DAY");
}

/** Sends the other side a list of worked days, in place of whatever list waited for an answer. */
export async function proposeWorkedDays(
	db: Database,
	input: { party: StatementParty; engagementId: string; days: LocumDay[]; nowMs: number },
): Promise<{ id: string }> {
	return db.transaction(async (tx) => {
		const { engagement, workable } = await lockCancelled(tx, input.party, input.engagementId);
		await refuseProblem(tx, engagement.id, input.days, workable);
		const { proposed } = await workedLists(tx, engagement.id);
		if (proposed) {
			await tx.delete(locumWorkedDayLists).where(eq(locumWorkedDayLists.id, proposed.id));
		}
		const [list] = await tx
			.insert(locumWorkedDayLists)
			.values({
				engagementId: engagement.id,
				proposedBy: input.party.side,
				proposedAt: new Date(input.nowMs),
			})
			.returning({ id: locumWorkedDayLists.id });
		if (!list) throw new Error("List of worked days not inserted");
		if (input.days.length > 0) {
			await tx
				.insert(locumWorkedDays)
				.values(
					input.days.map((day) => ({ listId: list.id, engagementId: engagement.id, ...day })),
				);
		}
		await tellOfWorkedDays(tx, engagement, input.party.side, {
			kind: "locum_worked_days_proposed",
			listId: list.id,
		});
		return list;
	});
}

/**
 * The other side confirms the list it read (`listId`: a list sent meanwhile is another one). The
 * one it corrects goes, and the statements nobody accepted yet are brought back to its days.
 */
export async function confirmWorkedDays(
	db: Database,
	input: { party: StatementParty; engagementId: string; listId: string; nowMs: number },
): Promise<{ id: string }> {
	return db.transaction(async (tx) => {
		const { engagement, workable } = await lockCancelled(tx, input.party, input.engagementId);
		const { agreed, proposed } = await workedLists(tx, engagement.id);
		if (agreed?.id === input.listId) return { id: agreed.id };
		if (proposed?.id !== input.listId) throw new LocumError("STALE_REVISION");
		if (proposed.proposedBy === input.party.side) throw new LocumError("TRANSITION_REFUSED");
		// A statement may have been accepted since it was sent.
		await refuseProblem(tx, engagement.id, proposed.days, workable);
		if (agreed) await tx.delete(locumWorkedDayLists).where(eq(locumWorkedDayLists.id, agreed.id));
		await tx
			.update(locumWorkedDayLists)
			.set({ agreedAt: new Date(input.nowMs) })
			.where(eq(locumWorkedDayLists.id, proposed.id));
		await refitOpenStatements(tx, engagement.id, proposed.days);
		await tellOfWorkedDays(tx, engagement, input.party.side, {
			kind: "locum_worked_days_agreed",
			listId: proposed.id,
		});
		return { id: proposed.id };
	});
}

/**
 * Statements being written or answered when the days change: each keeps what it says of the days
 * that were worked. One that changes is a draft again, for its writer to check and send; one whose
 * month holds no worked day goes, unless it corrects an accepted statement.
 */
async function refitOpenStatements(
	tx: Transaction,
	engagementId: string,
	worked: readonly LocumDay[],
) {
	const open = await tx
		.select()
		.from(locumStatements)
		.where(
			and(
				eq(locumStatements.engagementId, engagementId),
				inArray(locumStatements.status, OPEN_STATEMENTS),
			),
		)
		.for("update");
	const parts = new Map(worked.map((day) => [day.date, day.part]));
	for (const statement of open) {
		const days = await statementDays(tx, statement.id);
		const period =
			statementPeriod(worked, statement.month) ??
			(statement.correctsId ? { from: statement.startsOn, to: statement.endsOn } : null);
		const sameDays = days.every((day) => parts.get(day.date) === day.part);
		if (period?.from === statement.startsOn && period.to === statement.endsOn && sameDays) continue;
		await dropStatementNotices(tx, [statement.id]);
		if (!period) {
			await tx.delete(locumStatements).where(eq(locumStatements.id, statement.id));
			continue;
		}
		await tx.delete(locumStatementDays).where(eq(locumStatementDays.statementId, statement.id));
		const kept = days.flatMap((day) => {
			const part = parts.get(day.date);
			return part ? [{ ...day, part }] : [];
		});
		if (kept.length > 0) {
			await tx
				.insert(locumStatementDays)
				.values(kept.map((day) => ({ statementId: statement.id, engagementId, ...day })));
		}
		await tx
			.update(locumStatements)
			.set({
				startsOn: period.from,
				endsOn: period.to,
				status: "draft",
				revision: statement.revision + 1,
				sentAt: null,
				dueCents: null,
				dueFrom: null,
			})
			.where(eq(locumStatements.id, statement.id));
	}
}
