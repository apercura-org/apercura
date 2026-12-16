import "server-only";
import { VOICE_LIMITS } from "@apercura/core/voice";
import { hasEntitlement } from "../billing/entitlements";
import { recordUsage } from "../billing/usage";
import type { Executor, Transaction } from "../db-executor";

const MINUTE_MS = 60_000;

/*
 * The one place where the calls meet what a practice pays for (docs/billing.md). With
 * FEATURE_BILLING off every practice may use the assistant and nothing is recorded. A trial never
 * comes here: it is free.
 */
export const voiceBilling = {
	/** Whether the practice may have its calls answered: a subscription, and room under its cap. */
	allowed: (db: Executor, organizationId: string, nowMs?: number): Promise<boolean> =>
		hasEntitlement(db, organizationId, "phone_assistant", nowMs),

	/**
	 * Records every minute of a call begun by `nowMs`, the first one included, and says whether they
	 * all are. On a refusal (false) the assistant must not go on, and the transaction must commit all
	 * the same: the notice that the cap was reached is in it.
	 *
	 * Each minute has its own key, so one already recorded counts nothing: nobody has to remember
	 * where the last record stopped, and a request sent twice bills once. Past the longest a call can
	 * last nothing is recorded: whoever says so then learnt of the end too late to know when it was.
	 */
	async recordMinutes(
		tx: Transaction,
		call: { id: string; organizationId: string; startedAt: Date },
		nowMs: number,
	): Promise<boolean> {
		const lasted = nowMs - call.startedAt.getTime();
		if (lasted >= VOICE_LIMITS.durationMs) return true;
		const begun = Math.floor(Math.max(0, lasted) / MINUTE_MS) + 1;
		for (let minute = 1; minute <= begun; minute += 1) {
			const { recorded } = await recordUsage(tx, {
				organizationId: call.organizationId,
				kind: "voice_minute",
				quantity: 1,
				idempotencyKey: `call:${call.id}:${minute}`,
				nowMs,
			});
			if (!recorded) return false;
		}
		return true;
	},
};
