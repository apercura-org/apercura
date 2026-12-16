import { bookingEnabled } from "../../booking/config";
import type { RateLimitRule } from "../../rate-limit";
import { structuresEnabled } from "../config";

/**
 * Whether a structure may host the agendas of the practitioners who work there: both
 * FEATURE_STRUCTURES and FEATURE_BOOKING. What ends one (a closure, an account or a page that goes)
 * never asks: it works with the features off.
 */
export function structureAgendasEnabled(): boolean {
	return structuresEnabled() && bookingEnabled();
}

export const STRUCTURE_AGENDA_LIMITS = {
	/** Requests one side may send in a day. */
	requests: { max: 50, windowSeconds: 86_400 } satisfies RateLimitRule,
	/** Agreements of one structure, whatever was answered. */
	agendas: 300,
} as const;

/**
 * How long a request waits for its answer, and how long one that was declined keeps the same one
 * from being sent again. Then the row is deleted (`jobs:tick requests`).
 */
export const STRUCTURE_AGENDA_DAYS = 90;
