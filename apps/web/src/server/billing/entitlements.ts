import { type BilledFeature, FEATURE_USAGE, fitsCap } from "@apercura/core/billing";
import type { Executor } from "~/server/db-executor";
import { customerOf, servingAmong, servingFor, subscriptionsOf, usageTotals } from "./accounts";
import { billingEnabled } from "./config";

/**
 * Whether a practice may use a paid service now: it has a subscription that opens it, and one more
 * unit stays within its spending cap. Always true with FEATURE_BILLING off: an instance that bills
 * nobody keeps nothing back.
 *
 * Ask before starting (answering a call, offering text messages). Each unit is then weighed again
 * by `recordUsage`, which has the last word.
 */
export async function hasEntitlement(
	db: Executor,
	organizationId: string,
	feature: BilledFeature,
	nowMs = Date.now(),
): Promise<boolean> {
	if (!billingEnabled()) return true;
	const customer = await customerOf(db, organizationId);
	if (!customer) return false;
	const serving = servingAmong(await subscriptionsOf(db, customer.id), nowMs);
	const subscription = servingFor(serving, { feature });
	if (!subscription) return false;
	if (customer.spendingCapCents === null) return true;
	return fitsCap(
		subscription.rates,
		await usageTotals(db, customer.id, subscription.period),
		{ kind: FEATURE_USAGE[feature], quantity: 1 },
		customer.spendingCapCents,
	);
}
