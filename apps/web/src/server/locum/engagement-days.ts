import "server-only";
import {
	type LocumDay,
	type LocumParty,
	type StatementDay,
	workableDays,
} from "@apercura/core/locum";
import {
	locumEngagementDays,
	type locumEngagements,
	locumStatementDays,
	locumStatements,
	locumWorkedDayLists,
	locumWorkedDays,
} from "@apercura/db/schema";
import { and, asc, eq, gte, lte, sql } from "drizzle-orm";
import type { Executor } from "~/server/db-executor";
import { todayIn } from "./clock";
import { correctionsEnabled } from "./config";

/*
 * Which days of an engagement count. Those both sides planned, until it is cancelled; then those
 * both sides agree were worked before that. Statements, the contract page and the lists all read
 * them here.
 */

type Engagement = Pick<
	typeof locumEngagements.$inferSelect,
	"id" | "status" | "cancelledAt" | "timeZone" | "organizationId" | "profileId"
>;
type Period = { startsOn: string; endsOn: string };

/** The agreed days, or those of one period, in order. */
export async function engagementDays(
	db: Executor,
	engagementId: string,
	period?: Period,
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

interface WorkedList {
	id: string;
	proposedBy: LocumParty;
	agreedAt: Date | null;
	days: LocumDay[];
}

/** The list both sides agreed on, and the one that waits for an answer. */
export async function workedLists(db: Executor, engagementId: string) {
	const rows = await db
		.select({
			id: locumWorkedDayLists.id,
			proposedBy: locumWorkedDayLists.proposedBy,
			agreedAt: locumWorkedDayLists.agreedAt,
			date: locumWorkedDays.date,
			part: locumWorkedDays.part,
		})
		.from(locumWorkedDayLists)
		.leftJoin(locumWorkedDays, eq(locumWorkedDays.listId, locumWorkedDayLists.id))
		.where(eq(locumWorkedDayLists.engagementId, engagementId))
		.orderBy(asc(locumWorkedDays.date));
	const lists = new Map<string, WorkedList>();
	for (const { date, part, ...row } of rows) {
		const list = lists.get(row.id) ?? {
			...row,
			proposedBy: row.proposedBy as LocumParty,
			days: [],
		};
		// A list without a day says that none was worked.
		if (date && part) list.days.push({ date, part: part as LocumDay["part"] });
		lists.set(row.id, list);
	}
	const all = [...lists.values()];
	return {
		agreed: all.find((list) => list.agreedAt !== null) ?? null,
		proposed: all.find((list) => list.agreedAt === null) ?? null,
	};
}

/**
 * The planned days that came before a cancellation, its own day included: none when the engagement
 * stands, or was cancelled before it began.
 */
export async function daysBeforeCancellation(
	db: Executor,
	engagement: Engagement,
): Promise<LocumDay[]> {
	if (engagement.status !== "cancelled" || !engagement.cancelledAt) return [];
	return workableDays(
		await engagementDays(db, engagement.id),
		todayIn(engagement.timeZone, engagement.cancelledAt.getTime()),
	);
}

/** The days a statement may cover: none of a cancelled engagement until both sides agree on them. */
export async function settledDays(
	db: Executor,
	engagement: Engagement,
	period?: Period,
): Promise<LocumDay[]> {
	if (engagement.status !== "cancelled") return engagementDays(db, engagement.id, period);
	const { agreed } = await workedLists(db, engagement.id);
	return (agreed?.days ?? []).filter(
		(day) => !period || (day.date >= period.startsOn && day.date <= period.endsOn),
	);
}

/** Why nothing new can be settled on an engagement, or null when something can. */
export async function settlementRefusal(db: Executor, engagement: Engagement) {
	if (engagement.status === "cancelled") {
		if (!correctionsEnabled()) return "ENGAGEMENT_CANCELLED";
		if (!(await workedLists(db, engagement.id)).agreed) {
			return (await daysBeforeCancellation(db, engagement)).length > 0
				? "WORKED_DAYS_REQUIRED"
				: "ENGAGEMENT_CANCELLED";
		}
	}
	return engagement.organizationId && engagement.profileId ? null : "OTHER_SIDE_LEFT";
}

/** The worked days of a statement, with the part of the day it counted. */
export async function statementDays(db: Executor, statementId: string): Promise<StatementDay[]> {
	const rows = await db
		.select({
			date: locumStatementDays.date,
			part: sql<string>`coalesce(${locumStatementDays.part}, ${locumEngagementDays.part})`,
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

/** The days accepted statements already settle: both sides agreed on those, and no list undoes it. */
export async function daysAccepted(db: Executor, engagementId: string): Promise<LocumDay[]> {
	const accepted = await db
		.select({ id: locumStatements.id })
		.from(locumStatements)
		.where(
			and(eq(locumStatements.engagementId, engagementId), eq(locumStatements.status, "accepted")),
		);
	const days: LocumDay[] = [];
	for (const { id } of accepted) days.push(...(await statementDays(db, id)));
	return days;
}

/** What the page of a cancelled replacement shows of its worked days; null when it has none to ask. */
export async function workedDaysView(db: Executor, engagement: Engagement, side: LocumParty) {
	if (!correctionsEnabled()) return null;
	const workable = await daysBeforeCancellation(db, engagement);
	const bothThere = engagement.organizationId !== null && engagement.profileId !== null;
	const { agreed, proposed } = await workedLists(db, engagement.id);
	if (workable.length === 0 || (!bothThere && !agreed)) return null;
	const accepted = new Map(
		(await daysAccepted(db, engagement.id)).map((day) => [day.date, day.part]),
	);
	return {
		/** Every planned day until the cancellation. `accepted`: what a statement settles already. */
		workable: workable.map((day) => ({ ...day, accepted: accepted.get(day.date) ?? null })),
		proposed: proposed && {
			id: proposed.id,
			mine: proposed.proposedBy === side,
			days: proposed.days,
		},
		agreed: agreed?.days ?? null,
		/** Nobody can confirm a list once the other side has left. */
		open: bothThere,
	};
}
