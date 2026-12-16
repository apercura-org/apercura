import { hasEntitlement } from "../billing/entitlements";
import { recordUsage, releaseUsage } from "../billing/usage";
import type { Executor, Transaction } from "../db-executor";
import { SMS_LIMITS } from "./config";

interface Reservation {
	organizationId: string;
	messageId: string;
}

/** Names the message, never who it is for. */
const keyOf = (messageId: string) => `sms:${messageId}`;

/*
 * The one place where the reminders meet what a practice pays for (docs/billing.md). With
 * FEATURE_BILLING off every practice may use them and nothing is recorded: the server's own cap and
 * the practice's are the only limits.
 */
export const smsBilling = {
	/** Whether the practice may send text messages now: a subscription, and room under its cap. */
	allowed: (db: Executor, organizationId: string, nowMs?: number): Promise<boolean> =>
		hasEntitlement(db, organizationId, "sms", nowMs),

	/**
	 * Records the parts of a message about to leave. On a refusal (false) it must not leave, and the
	 * transaction must commit all the same: the notice that the cap was reached is in it. Stripe is
	 * told once the message can no longer be given back.
	 */
	async reserve(
		tx: Transaction,
		{
			organizationId,
			messageId,
			segments,
			nowMs,
		}: Reservation & { segments: number; nowMs: number },
	): Promise<boolean> {
		const { recorded } = await recordUsage(tx, {
			organizationId,
			kind: "sms",
			quantity: segments,
			idempotencyKey: keyOf(messageId),
			nowMs,
			heldUntilMs: nowMs + SMS_LIMITS.billingHoldMs,
		});
		return recorded;
	},

	/** Gives the parts back: the message certainly did not leave. */
	release: (tx: Transaction, { organizationId, messageId }: Reservation): Promise<void> =>
		releaseUsage(tx, { organizationId, idempotencyKey: keyOf(messageId) }),
};
