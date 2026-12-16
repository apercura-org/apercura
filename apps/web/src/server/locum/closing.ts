import "server-only";
import { locumProposals } from "@apercura/db/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import { at } from "~/server/booking/sql-time";
import type { Transaction } from "~/server/db-executor";

type CloseReason = "expired" | "filled" | "mission_cancelled";

/**
 * Closes the pending proposals of some missions, and returns the profiles whose proposal was
 * still worth answering: those to tell. One whose time is over is closed as `expired` whatever
 * the reason given; `lapsed` closes only those.
 */
export async function closeProposals(
	tx: Transaction,
	missionIds: readonly string[],
	reason: CloseReason,
	nowMs: number,
	which: "all" | "lapsed" = "all",
): Promise<string[]> {
	if (missionIds.length === 0) return [];
	const lapsed = sql`${locumProposals.expiresAt} <= ${at(nowMs)}`;
	const closed = await tx
		.update(locumProposals)
		.set({
			status: "closed",
			reason: sql`case when ${lapsed} then 'expired' else ${reason} end`,
			decidedAt: new Date(nowMs),
		})
		.where(
			and(
				inArray(locumProposals.missionId, [...missionIds]),
				eq(locumProposals.status, "pending"),
				which === "lapsed" ? lapsed : undefined,
			),
		)
		.returning({ profileId: locumProposals.profileId, reason: locumProposals.reason });
	return closed.filter((row) => row.reason === reason).map((row) => row.profileId);
}
