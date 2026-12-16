import "server-only";
import { type EngagementStatus, engagementStatusOn, type LocumDay } from "@apercura/core/locum";
import { locumEngagementDays, locumEngagements, practitioners } from "@apercura/db/schema";
import { and, asc, eq, type SQL } from "drizzle-orm";
import type { Executor, Transaction } from "~/server/db-executor";
import { todayIn } from "../clock";
import { LocumError } from "../errors";
import { ownProfileId } from "../profile";

/** Which side of the engagement the caller is, as the procedure established it. */
type HandoverParty =
	| { side: "practice"; organizationId: string }
	| { side: "locum"; userId: string };

export interface HandoverRef {
	party: HandoverParty;
	engagementId: string;
	nowMs: number;
}

async function ofParty(
	db: Executor,
	{ party, engagementId }: HandoverRef,
): Promise<SQL | undefined> {
	return and(
		eq(locumEngagements.id, engagementId),
		party.side === "practice"
			? eq(locumEngagements.organizationId, party.organizationId)
			: eq(locumEngagements.profileId, await ownProfileId(db, party.userId)),
	);
}

type EngagementRow = typeof locumEngagements.$inferSelect;

const withStatus = (row: EngagementRow | undefined, nowMs: number) => {
	if (!row) throw new LocumError("NOT_FOUND");
	const today = todayIn(row.timeZone, nowMs);
	return {
		...row,
		today,
		status: engagementStatusOn(
			{ status: row.status as EngagementStatus, endsOn: row.endsOn },
			today,
		),
	};
};

/** The caller's engagement, its status as of today at the practice. */
export async function readEngagement(db: Executor, ref: HandoverRef) {
	const [row] = await db
		.select()
		.from(locumEngagements)
		.where(await ofParty(db, ref));
	return withStatus(row, ref.nowMs);
}

/** The same under its lock. */
export async function lockEngagement(tx: Transaction, ref: HandoverRef) {
	const [row] = await tx
		.select()
		.from(locumEngagements)
		.where(await ofParty(tx, ref))
		.for("update");
	return withStatus(row, ref.nowMs);
}

/**
 * Refused unless it is confirmed and not over: whatever is handed over is written while nobody can
 * cancel the engagement behind it.
 */
export async function lockConfirmed(tx: Transaction, ref: HandoverRef) {
	const engagement = await lockEngagement(tx, ref);
	if (engagement.status !== "confirmed") throw new LocumError("TRANSITION_REFUSED");
	return engagement;
}

/** The practitioner whose page the organization owns: the one an engagement replaces. */
export async function ownedPractitionerId(
	db: Executor,
	organizationId: string,
): Promise<number | null> {
	const [row] = await db
		.select({ id: practitioners.id })
		.from(practitioners)
		.where(eq(practitioners.ownerOrgId, organizationId))
		.orderBy(asc(practitioners.id))
		.limit(1);
	return row?.id ?? null;
}

export async function engagementDays(db: Executor, engagementId: string): Promise<LocumDay[]> {
	const rows = await db
		.select({ date: locumEngagementDays.date, part: locumEngagementDays.part })
		.from(locumEngagementDays)
		.where(eq(locumEngagementDays.engagementId, engagementId))
		.orderBy(asc(locumEngagementDays.date));
	return rows as LocumDay[];
}
