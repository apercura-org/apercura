import { fitsCap, type UsageKind } from "@apercura/core/billing";
import { billingCustomers, billingUsage } from "@apercura/db/schema";
import { and, eq, isNull } from "drizzle-orm";
import type { Transaction } from "~/server/db-executor";
import { notify } from "~/server/notifications/notify";
import {
	type Customer,
	customerOf,
	type ServingSubscription,
	servingAmong,
	servingFor,
	subscriptionsOf,
	usageTotals,
} from "./accounts";
import { billingEnabled } from "./config";

type UsageOutcome =
	| { recorded: true }
	/** The unit must not be used: nobody would pay for it. */
	| { recorded: false; reason: "not_entitled" | "cap_reached" };

/** A line Stripe was never told of. The report job writes `attempts` before each request. */
const neverSent = and(
	eq(billingUsage.attempts, 0),
	isNull(billingUsage.reportedAt),
	isNull(billingUsage.unsureSince),
	isNull(billingUsage.abandonedAt),
);

interface UsageInput {
	organizationId: string;
	kind: UsageKind;
	/** Whole units: minutes of a call (a minute begun counts), parts of a text message. */
	quantity: number;
	/**
	 * Names what was used, never who: `call:{id}:{minute}`, `sms:{id}`. A second record with the same
	 * key counts nothing and answers as the first did.
	 */
	idempotencyKey: string;
	nowMs?: number;
	/** Stripe is told of it no sooner: until then the caller may still give it back. */
	heldUntilMs?: number;
}

/**
 * Records a use of a paid service, in the caller's transaction and BEFORE the service is rendered:
 * a refusal means the minute must not start and the message must not leave. That is how the cap
 * holds, even with two calls at once: the practice is never billed above it.
 *
 * Nothing is written or sent with FEATURE_BILLING off. On a refusal the transaction must still
 * commit: the notice that the cap was reached is in it.
 */
export async function recordUsage(tx: Transaction, input: UsageInput): Promise<UsageOutcome> {
	if (!billingEnabled()) return { recorded: true };
	const { organizationId, kind, quantity, idempotencyKey, nowMs = Date.now() } = input;
	const { heldUntilMs = nowMs } = input;
	if (!Number.isSafeInteger(quantity) || quantity < 1) {
		throw new Error(`Usage is counted in whole units: ${quantity}`);
	}
	const customer = await customerOf(tx, organizationId, { lock: true });
	if (!customer) return { recorded: false, reason: "not_entitled" };
	const [known] = await tx
		.select({ id: billingUsage.id })
		.from(billingUsage)
		.where(
			and(
				eq(billingUsage.customerId, customer.id),
				eq(billingUsage.idempotencyKey, idempotencyKey),
			),
		);
	if (known) return { recorded: true };
	const serving = servingAmong(await subscriptionsOf(tx, customer.id), nowMs);
	const subscription = servingFor(serving, { kind });
	if (!subscription) return { recorded: false, reason: "not_entitled" };

	const { rates, period } = subscription;
	const cap = customer.spendingCapCents;
	const totals = await usageTotals(tx, customer.id, period);
	if (!fitsCap(rates, totals, { kind, quantity }, cap)) {
		await reachCap(tx, customer, organizationId, subscription);
		return { recorded: false, reason: "cap_reached" };
	}
	await tx.insert(billingUsage).values({
		customerId: customer.id,
		kind,
		quantity,
		idempotencyKey,
		occurredAt: new Date(nowMs),
		nextAttemptAt: new Date(heldUntilMs),
	});
	const after = { ...totals, [kind]: (totals[kind] ?? 0) + quantity };
	// Said with the last unit that fits, not with the first one that does not.
	if (!fitsCap(rates, after, { kind, quantity: 1 }, cap)) {
		await reachCap(tx, customer, organizationId, subscription);
	}
	return { recorded: true };
}

/**
 * Takes back a use that certainly did not happen, in the caller's transaction. Only while Stripe was
 * never told of it: a line sent, or that may have been, stays. Runs whatever FEATURE_BILLING says,
 * which may have been turned off since the line was written.
 */
export async function releaseUsage(
	tx: Transaction,
	{ organizationId, idempotencyKey }: { organizationId: string; idempotencyKey: string },
): Promise<void> {
	const customer = await customerOf(tx, organizationId, { lock: true });
	if (!customer) return;
	await tx
		.delete(billingUsage)
		.where(
			and(
				eq(billingUsage.customerId, customer.id),
				eq(billingUsage.idempotencyKey, idempotencyKey),
				neverSent,
			),
		);
}

/** Notes that the period's cap is reached, once: the job emails the owners (`notices.ts`). */
async function reachCap(
	tx: Transaction,
	customer: Customer,
	organizationId: string,
	{ period }: ServingSubscription,
) {
	if (customer.capReachedFor?.getTime() === period.start.getTime()) return;
	await tx
		.update(billingCustomers)
		.set({ capReachedFor: period.start, capToldAt: null })
		.where(eq(billingCustomers.id, customer.id));
	await notify(tx, {
		to: { membersWho: { billing: ["manage"] } },
		organizationId,
		kind: "billing_cap_reached",
		params: {},
		path: "/pro/facturation",
		dedupeKey: `billing-cap:${customer.id}:${period.start.getTime()}:${customer.spendingCapCents}`,
	});
}
