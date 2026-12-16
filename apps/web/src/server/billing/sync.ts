import type { Database } from "@apercura/db";
import { billingSubscriptions } from "@apercura/db/schema";
import { sql } from "drizzle-orm";
import { billingPlans } from "./config";
import { isOver, planOfPrices } from "./plans";
import type { BillingRuntime } from "./runtime";
import type { StripeSubscription } from "./stripe";

const instant = (seconds: number) => new Date(seconds * 1000);

/**
 * Writes a practice's subscriptions as Stripe has them now. It is the only way one changes here:
 * an event, a return from Stripe's pages and the job all come through it, so it does not matter in
 * which order Stripe's events arrive, nor whether one is lost.
 *
 * Two reads may cross: the one started last wins. Nothing is missed, since a change that an
 * older read saw and a newer one did not has an event of its own, read later still.
 */
export async function syncCustomer(
	db: Database,
	{ stripe, catalog }: BillingRuntime,
	customer: { id: string; stripeCustomerId: string },
): Promise<StripeSubscription[]> {
	// The database's clock: the app may run on several machines.
	const [clock] = await db.execute<{ ms: number }>(
		sql`select floor(extract(epoch from clock_timestamp()) * 1000)::float8 as ms`,
	);
	const syncedAt = new Date(clock?.ms ?? Date.now());
	const subscriptions = await stripe.subscriptions(customer.stripeCustomerId);
	const plans = billingPlans();
	for (const subscription of subscriptions) {
		const items = subscription.items.data;
		const plan = planOfPrices(
			plans,
			items.map((item) => item.price.id),
		);
		// Usage is invoiced over the metered items' period, which is also the cap's.
		const item =
			items.find((candidate) => candidate.price.recurring?.usage_type === "metered") ?? items[0];
		if (!item) continue;
		const values = {
			customerId: customer.id,
			planKey: plan?.key ?? null,
			status: subscription.status,
			rates: plan && !isOver(subscription.status) ? await catalog.ratesOf(plan) : {},
			currentPeriodStart: instant(item.current_period_start),
			currentPeriodEnd: instant(item.current_period_end),
			cancelAt: subscription.cancel_at === null ? null : instant(subscription.cancel_at),
			startedAt: instant(subscription.start_date),
			syncedAt,
		};
		await db
			.insert(billingSubscriptions)
			.values({ id: subscription.id, ...values })
			.onConflictDoUpdate({
				target: billingSubscriptions.id,
				set: values,
				setWhere: sql`${billingSubscriptions.syncedAt} <= excluded.synced_at`,
			});
	}
	return subscriptions;
}
