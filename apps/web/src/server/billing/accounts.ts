import {
	type BilledFeature,
	type BillingPeriod,
	FEATURE_USAGE,
	periodAt,
	type UsageKind,
	type UsageRates,
	type UsageTotals,
} from "@apercura/core/billing";
import { billingCustomers, billingSubscriptions } from "@apercura/db/schema";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { at } from "~/server/booking/sql-time";
import type { Executor } from "~/server/db-executor";
import { billingPlans } from "./config";
import { type BillingPlan, isServing, storedRates } from "./plans";

export type Customer = typeof billingCustomers.$inferSelect;
type Subscription = typeof billingSubscriptions.$inferSelect;

/** A subscription that opens its plan's services now. */
export interface ServingSubscription {
	id: string;
	plan: BillingPlan;
	status: string;
	cancelAt: Date | null;
	period: BillingPeriod;
	rates: UsageRates;
}

/**
 * The practice as a customer. With `lock`, its row is held until the caller's transaction ends:
 * two uses at once are then weighed against the cap one after the other.
 */
export async function customerOf(
	db: Executor,
	organizationId: string,
	{ lock = false }: { lock?: boolean } = {},
): Promise<Customer | null> {
	const query = db
		.select()
		.from(billingCustomers)
		.where(
			and(eq(billingCustomers.organizationId, organizationId), isNull(billingCustomers.closedAt)),
		);
	const [row] = await (lock ? query.for("no key update") : query);
	return row ?? null;
}

/** The customer's subscriptions, as last read from Stripe, the oldest first. */
export function subscriptionsOf(db: Executor, customerId: string): Promise<Subscription[]> {
	return db
		.select()
		.from(billingSubscriptions)
		.where(eq(billingSubscriptions.customerId, customerId))
		.orderBy(asc(billingSubscriptions.startedAt), asc(billingSubscriptions.id));
}

/** The subscriptions among `rows` that open something at `nowMs`. */
export function servingAmong(rows: readonly Subscription[], nowMs: number): ServingSubscription[] {
	const plans = billingPlans();
	return rows.flatMap((row) => {
		const plan = plans.find((candidate) => candidate.key === row.planKey);
		// Its end may have passed before Stripe's event about it arrives.
		const ended = row.cancelAt !== null && row.cancelAt.getTime() <= nowMs;
		if (!plan || ended || !isServing(row.status)) return [];
		return [
			{
				id: row.id,
				plan,
				status: row.status,
				cancelAt: row.cancelAt,
				period: periodAt({ start: row.currentPeriodStart, end: row.currentPeriodEnd }, nowMs),
				rates: storedRates(row.rates),
			},
		];
	});
}

/** The subscription that pays for a service, if the practice has one. */
export const servingFor = (
	serving: readonly ServingSubscription[],
	covers: { feature: BilledFeature } | { kind: UsageKind },
): ServingSubscription | null =>
	serving.find(({ plan }) =>
		plan.features.some((feature) =>
			"feature" in covers ? feature === covers.feature : FEATURE_USAGE[feature] === covers.kind,
		),
	) ?? null;

/** What the practice used during a period, by kind. */
export async function usageTotals(
	db: Executor,
	customerId: string,
	period: BillingPeriod,
): Promise<UsageTotals> {
	const rows = await db.execute<{ kind: UsageKind; total: number }>(sql`
		select kind, sum(quantity)::int as total from billing.usage
		where customer_id = ${customerId}::uuid and occurred_at >= ${at(period.start)}
			${period.end ? sql`and occurred_at < ${at(period.end)}` : sql``}
		group by kind
	`);
	return Object.fromEntries([...rows].map((row) => [row.kind, row.total]));
}
