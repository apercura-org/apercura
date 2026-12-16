import { HOUR_MS } from "../time";
import { addDays, type LocumDay } from "./days";
import { startOfDay } from "./status";

/*
 * A direct proposal: a practice asks one locum to take a mission. The practice has agreed
 * already, so the locum's answer settles it.
 */

export type ProposalStatus = "pending" | "accepted" | "declined" | "closed";

/** How long a practice may wait for an answer, in hours. */
export const PROPOSAL_DELAYS_HOURS = [12, 24, 48, 72, 168] as const;
export type ProposalDelay = (typeof PROPOSAL_DELAYS_HOURS)[number];
export const DEFAULT_PROPOSAL_DELAY: ProposalDelay = 48;

/**
 * The latest a mission can be accepted through a proposal: the start of its first day. Proposed
 * on that very day, it can still be accepted until the evening: that is when a practice is in
 * the greatest hurry.
 */
export function proposalDeadline(firstDay: LocumDay, timeZone: string, nowMs: number): number {
	const start = startOfDay(firstDay, timeZone);
	if (start > nowMs) return start;
	return startOfDay({ date: addDays(firstDay.date, 1), part: "full" }, timeZone);
}

/** When a proposal sent now can no longer be accepted: after the delay the practice chose. */
export function proposalExpiresAt(
	firstDay: LocumDay,
	timeZone: string,
	delayHours: ProposalDelay,
	nowMs: number,
): number {
	return Math.min(nowMs + delayHours * HOUR_MS, proposalDeadline(firstDay, timeZone, nowMs));
}

/** A proposal nobody answered in time is closed, whether or not the job has written it yet. */
export function proposalStatusAt(
	proposal: { status: ProposalStatus; expiresAt: number },
	nowMs: number,
): ProposalStatus {
	return proposal.status === "pending" && proposal.expiresAt <= nowMs ? "closed" : proposal.status;
}
