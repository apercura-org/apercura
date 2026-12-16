import { isUsageKind } from "@apercura/core/billing";
import type { Database } from "@apercura/db";
import { billingCustomers, billingUsage } from "@apercura/db/schema";
import { and, asc, eq, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { BILLING_LIMITS, backoff, meterEventName } from "./config";
import type { BillingRuntime } from "./runtime";
import { StripeError } from "./stripe";

/** Stripe's answer to an identifier it has already counted. */
const alreadyCounted = (error: StripeError) =>
	error.status === 400 && /already exists/i.test(error.message);

/** A wrong key, a missing permission, too many requests: the next one would fail the same way. */
const STOPS_ALL = [401, 403, 429];

/**
 * Sends to Stripe's meters the usage it does not know yet, the oldest first, one request at a time
 * (Stripe takes one per customer and meter at once).
 *
 * A unit is billed once at most. Each request is written down before it leaves, under an identifier
 * Stripe deduplicates on for a day; one whose answer never came is sent again within that day, then
 * given up: a unit may be lost to the platform, never billed twice to the practice. A refusal, on
 * the other hand (a wrong key, a meter not created yet), is tried again until Stripe's own limit of
 * 35 days.
 */
export async function reportUsage(db: Database, { stripe }: BillingRuntime, nowMs: number) {
	const now = new Date(nowMs);
	const unknownToStripe = and(isNull(billingUsage.reportedAt), isNull(billingUsage.abandonedAt));
	const abandoned = await db
		.update(billingUsage)
		.set({ abandonedAt: now })
		.where(
			and(
				unknownToStripe,
				or(
					lte(billingUsage.occurredAt, new Date(nowMs - BILLING_LIMITS.usageMaxAgeMs)),
					lte(billingUsage.unsureSince, new Date(nowMs - BILLING_LIMITS.usageUnsureMs)),
				),
			),
		)
		.returning({ id: billingUsage.id });
	if (abandoned.length > 0) {
		console.error(
			`${abandoned.length} unit(s) of paid usage were never billed: too late for Stripe`,
		);
	}
	const due = await db
		.select({
			id: billingUsage.id,
			kind: billingUsage.kind,
			quantity: billingUsage.quantity,
			occurredAt: billingUsage.occurredAt,
			attempts: billingUsage.attempts,
			unsureSince: billingUsage.unsureSince,
			stripeCustomerId: billingCustomers.stripeCustomerId,
		})
		.from(billingUsage)
		.innerJoin(billingCustomers, eq(billingCustomers.id, billingUsage.customerId))
		.where(
			and(
				unknownToStripe,
				lte(billingUsage.nextAttemptAt, now),
				isNotNull(billingCustomers.stripeCustomerId),
			),
		)
		.orderBy(asc(billingUsage.occurredAt), asc(billingUsage.id))
		.limit(BILLING_LIMITS.usageBatch);
	let reported = 0;
	let failure: StripeError | null = null;
	for (const row of due) {
		if (!isUsageKind(row.kind) || row.stripeCustomerId === null) continue;
		const [sending] = await db
			.update(billingUsage)
			.set({
				attempts: sql`${billingUsage.attempts} + 1`,
				unsureSince: sql`coalesce(${billingUsage.unsureSince}, ${now.toISOString()}::timestamptz)`,
			})
			.where(eq(billingUsage.id, row.id))
			.returning({ id: billingUsage.id });
		// Given back since it was read (`releaseUsage`).
		if (!sending) continue;
		try {
			await stripe.reportUsage({
				eventName: meterEventName(row.kind),
				identifier: row.id,
				customerId: row.stripeCustomerId,
				quantity: row.quantity,
				occurredAt: row.occurredAt,
			});
		} catch (error) {
			if (!(error instanceof StripeError)) throw error;
			if (!alreadyCounted(error)) {
				failure ??= error;
				await db
					.update(billingUsage)
					.set({
						nextAttemptAt: backoff(row.attempts + 1, nowMs),
						// A refusal settles this request, not an earlier one left without an answer.
						unsureSince: error.isUnsure ? (row.unsureSince ?? now) : row.unsureSince,
					})
					.where(eq(billingUsage.id, row.id));
				if (error.isUnsure || STOPS_ALL.includes(error.status ?? 0)) break;
				continue;
			}
		}
		await db.update(billingUsage).set({ reportedAt: now }).where(eq(billingUsage.id, row.id));
		reported += 1;
	}
	// One line for the run, however many units wait.
	if (failure) console.error("Paid usage not reported, it will be tried again:", failure);
	return { reported, abandoned: abandoned.length };
}
