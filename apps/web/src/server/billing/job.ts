import type { Database } from "@apercura/db";
import { billingEnabled } from "./config";
import { handleEvents } from "./events";
import { endClosedCustomers, purgeBilling, refreshStale } from "./lifecycle";
import { tellReachedCaps } from "./notices";
import { reportUsage } from "./report";
import { billingRuntime } from "./runtime";

/**
 * The `billing` job. With FEATURE_BILLING on: the events not handled when they arrived, the usage
 * Stripe does not know yet, the subscriptions it said nothing about, and the caps reached. On or
 * off: the subscriptions of closed practices are ended, and what is past its time is deleted.
 */
export async function runBillingJob(db: Database, nowMs: number) {
	const runtime = billingRuntime();
	const active =
		billingEnabled() && runtime
			? {
					events: await handleEvents(db, runtime, nowMs),
					usage: await reportUsage(db, runtime, nowMs),
					refreshed: await refreshStale(db, runtime, nowMs),
					told: await tellReachedCaps(db, nowMs),
				}
			: null;
	// After the usage: the final invoice of a closed practice counts what it used.
	const closed = await endClosedCustomers(db, runtime, nowMs);
	const purged = await purgeBilling(db, nowMs);
	return { ...active, closed, purged };
}
