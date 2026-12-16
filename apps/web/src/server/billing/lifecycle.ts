import "server-only";
import type { Database } from "@apercura/db";
import {
	billingCustomers,
	billingEvents,
	billingSubscriptions,
	billingUsage,
} from "@apercura/db/schema";
import { and, asc, eq, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import { at } from "~/server/booking/sql-time";
import type { Transaction } from "~/server/db-executor";
import { BILLING_LIMITS, backoff } from "./config";
import { isOver } from "./plans";
import type { BillingRuntime } from "./runtime";
import { StripeError } from "./stripe";
import { syncCustomer } from "./sync";

/*
 * What happens to a practice's subscription when the practice ends. None of it reads
 * FEATURE_BILLING: nobody goes on paying because the feature was switched off.
 */

/**
 * The practice closes, or its page goes to someone else: whoever paid stops paying, and whoever
 * comes next finds neither their card nor their invoices. In the caller's transaction it only cuts
 * the link; the job then ends the subscription at Stripe, again and again until it is done.
 */
export async function closeBilling(
	tx: Transaction,
	{ organizationId, nowMs }: { organizationId: string; nowMs: number },
) {
	await tx
		.update(billingCustomers)
		.set({ organizationId: null, closedAt: new Date(nowMs), nextAttemptAt: new Date(nowMs) })
		.where(eq(billingCustomers.organizationId, organizationId));
}

/**
 * The customers of practices that no longer have a verified page (removed from the directory, won
 * by its rightful owner): nobody could reach their billing page to stop paying.
 */
async function closeOrphans(db: Database, nowMs: number): Promise<number> {
	const closed = await db.execute(sql`
		update billing.customers c
		set organization_id = null, closed_at = coalesce(c.closed_at, ${at(nowMs)}),
			next_attempt_at = ${at(nowMs)}
		where c.closed_at is null and (c.organization_id is null or not exists (
			select 1 from directory.practitioners p
			where p.owner_org_id = c.organization_id and p.claim_status = 'claimed'
		))
	`);
	return closed.count ?? 0;
}

/**
 * Ends what closed practices still have at Stripe: checkout pages left open, then each
 * subscription, with a last invoice for the usage already reported. The row goes once nothing can
 * start again (`closedKeptMs`). The customer itself stays at Stripe with its invoices, which the
 * publisher must keep.
 */
export async function endClosedCustomers(
	db: Database,
	runtime: BillingRuntime | null,
	nowMs: number,
) {
	const orphans = await closeOrphans(db, nowMs);
	const now = new Date(nowMs);
	const due = await db
		.select()
		.from(billingCustomers)
		.where(and(isNotNull(billingCustomers.closedAt), lte(billingCustomers.nextAttemptAt, now)))
		.orderBy(asc(billingCustomers.nextAttemptAt))
		.limit(BILLING_LIMITS.closureBatch);
	let cancelled = 0;
	let deleted = 0;
	let failed = 0;
	for (const customer of due) {
		const closedMs = customer.closedAt?.getTime() ?? nowMs;
		const remove = async () => {
			await db.delete(billingCustomers).where(eq(billingCustomers.id, customer.id));
			deleted += 1;
		};
		const wait = (until: Date, attempts = customer.attempts) =>
			db
				.update(billingCustomers)
				.set({ attempts, nextAttemptAt: until })
				.where(eq(billingCustomers.id, customer.id));
		const { stripeCustomerId } = customer;
		if (stripeCustomerId === null) {
			await remove();
			continue;
		}
		if (!runtime) {
			failed += 1;
			continue;
		}
		if (
			closedMs + BILLING_LIMITS.finalUsageWaitMs > nowMs &&
			(await hasUnreported(db, customer.id))
		) {
			continue;
		}
		try {
			const { stripe } = runtime;
			for (const { id } of await stripe.openCheckouts(stripeCustomerId)) {
				await stripe.expireCheckout(id);
			}
			const read = await syncCustomer(db, runtime, { id: customer.id, stripeCustomerId });
			const live = read.filter((subscription) => !isOver(subscription.status));
			for (const { id } of live) {
				await stripe.cancelSubscription(id).catch((error: unknown) => {
					// Ended in between: what was asked for.
					if (!(error instanceof StripeError && error.status === 404)) throw error;
				});
				await db
					.update(billingSubscriptions)
					.set({ status: "canceled" })
					.where(eq(billingSubscriptions.id, id));
				cancelled += 1;
			}
			const keptUntil = closedMs + BILLING_LIMITS.closedKeptMs;
			if (live.length === 0 && keptUntil <= nowMs) await remove();
			// Read once more at the end: a checkout being paid for as the practice closed.
			else await wait(new Date(Math.max(keptUntil, nowMs)), 0);
		} catch (error) {
			if (error instanceof StripeError && error.code === "resource_missing") {
				// The customer itself was deleted at Stripe, and its subscriptions with it.
				await remove();
				continue;
			}
			failed += 1;
			console.error("A closed practice still has a subscription, it will be tried again:", error);
			await wait(backoff(customer.attempts + 1, nowMs), customer.attempts + 1);
		}
	}
	if (!runtime && failed > 0) {
		console.error(
			`${failed} closed practice(s) may still be billed: STRIPE_SECRET_KEY is needed to end their subscriptions`,
		);
	}
	return { orphans, cancelled, deleted, failed };
}

async function hasUnreported(db: Database, customerId: string): Promise<boolean> {
	const rows = await db
		.select({ id: billingUsage.id })
		.from(billingUsage)
		.where(
			and(
				eq(billingUsage.customerId, customerId),
				isNull(billingUsage.reportedAt),
				isNull(billingUsage.abandonedAt),
			),
		)
		.limit(1);
	return rows.length > 0;
}

/**
 * Reads again the subscriptions whose period ended an hour ago without a word from Stripe, and
 * those on no plan of BILLING_PLANS (one was added since): a webhook that never came costs an hour,
 * not the service.
 */
export async function refreshStale(db: Database, runtime: BillingRuntime, nowMs: number) {
	const before = new Date(nowMs - BILLING_LIMITS.staleAfterMs);
	const stale = await db
		.selectDistinct({
			id: billingCustomers.id,
			stripeCustomerId: billingCustomers.stripeCustomerId,
		})
		.from(billingSubscriptions)
		.innerJoin(billingCustomers, eq(billingCustomers.id, billingSubscriptions.customerId))
		.where(
			and(
				isNull(billingCustomers.closedAt),
				inArray(billingSubscriptions.status, ["incomplete", "trialing", "active", "past_due"]),
				or(
					lte(billingSubscriptions.currentPeriodEnd, before),
					isNull(billingSubscriptions.planKey),
				),
				lte(billingSubscriptions.syncedAt, before),
			),
		)
		.limit(BILLING_LIMITS.eventBatch);
	let refreshed = 0;
	for (const { id, stripeCustomerId } of stale) {
		if (stripeCustomerId === null) continue;
		try {
			await syncCustomer(db, runtime, { id, stripeCustomerId });
			refreshed += 1;
		} catch (error) {
			console.error("A subscription could not be read again:", error);
			break;
		}
	}
	return refreshed;
}

/**
 * Deletes the events and the usage past their time. What Stripe was never told goes with the rest,
 * also where the feature was turned off meanwhile: it refuses a usage that old.
 */
export async function purgeBilling(db: Database, nowMs: number) {
	const events = await db
		.delete(billingEvents)
		.where(lt(billingEvents.receivedAt, new Date(nowMs - BILLING_LIMITS.eventsKeptMs)))
		.returning({ id: billingEvents.id });
	const usage = await db
		.delete(billingUsage)
		.where(
			sql`${billingUsage.occurredAt} < ${at(nowMs)} - make_interval(months => ${BILLING_LIMITS.usageKeptMonths})`,
		)
		.returning({ id: billingUsage.id });
	return { events: events.length, usage: usage.length };
}

/**
 * The paid services of the practices an account owns, for its data export (GDPR art. 15 and 20):
 * the cap, the subscriptions, and the usage by month. The invoices are at Stripe, in the portal.
 */
export async function exportBilling(
	db: Database,
	{ ownedOrganizationIds }: { ownedOrganizationIds: readonly string[] },
) {
	if (ownedOrganizationIds.length === 0) return [];
	const rows = await db.execute<Record<string, unknown>>(sql`
		select c.stripe_customer_id as "stripeCustomerId", c.spending_cap_cents as "spendingCapCents",
			c.created_at as "createdAt",
			(select coalesce(jsonb_agg(jsonb_build_object('plan', s.plan_key, 'status', s.status,
				'startedAt', s.started_at, 'currentPeriodStart', s.current_period_start,
				'currentPeriodEnd', s.current_period_end, 'cancelAt', s.cancel_at)
				order by s.started_at), '[]'::jsonb)
				from billing.subscriptions s where s.customer_id = c.id) as subscriptions,
			(select coalesce(jsonb_agg(jsonb_build_object('month', u.month, 'kind', u.kind,
				'quantity', u.quantity) order by u.month, u.kind), '[]'::jsonb)
				from (
					select to_char(occurred_at at time zone 'Europe/Paris', 'YYYY-MM') as month, kind,
						sum(quantity) as quantity
					from billing.usage where customer_id = c.id group by 1, 2
				) u) as usage
		from billing.customers c
		where c.organization_id in (${sql.join(
			ownedOrganizationIds.map((id) => sql`${id}`),
			sql`, `,
		)})
		order by c.created_at
	`);
	return [...rows];
}
