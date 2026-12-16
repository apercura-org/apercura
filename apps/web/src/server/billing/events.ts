import type { Database } from "@apercura/db";
import { billingCustomers, billingEvents } from "@apercura/db/schema";
import { and, asc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { readBodyCapped, tooLarge } from "~/server/http/body";
import { BILLING_LIMITS, backoff } from "./config";
import { type BillingRuntime, billingRuntime } from "./runtime";
import { isSignedByStripe } from "./signature";
import { syncCustomer } from "./sync";

/**
 * The events that may change what a practice is subscribed to. Each is only a reason to read the
 * practice's subscriptions again: what the event itself says is never used. Every other type is
 * answered and forgotten.
 */
const HANDLED_EVENTS: readonly string[] = [
	"checkout.session.completed",
	"customer.subscription.created",
	"customer.subscription.updated",
	"customer.subscription.deleted",
	"customer.subscription.paused",
	"customer.subscription.resumed",
];

const eventSchema = z.object({
	id: z.string().regex(/^evt_[A-Za-z0-9_]+$/),
	type: z.string().max(100),
	data: z.object({ object: z.object({ customer: z.string().nullish() }) }),
});

/**
 * Answers one webhook: checks it is Stripe's, remembers it, and hands the work to `defer`, which
 * runs once the answer has left. Stripe sends an event again until it reads a 2xx, for three days;
 * one already known is acknowledged and does nothing.
 */
export async function receiveEvent(
	request: Request,
	options: {
		db: () => Database;
		secret: string;
		nowMs: number;
		defer: (task: () => Promise<unknown>) => void;
	},
): Promise<Response> {
	const body = await readBodyCapped(request, BILLING_LIMITS.maxEventBytes);
	if (!body) return tooLarge();
	const header = request.headers.get("stripe-signature");
	const { db, secret, nowMs, defer } = options;
	if (!isSignedByStripe({ body, header, secret, nowMs })) {
		return Response.json({ error: "INVALID_SIGNATURE" }, { status: 400 });
	}
	const received = () => Response.json({ received: true });
	let json: unknown;
	try {
		json = JSON.parse(new TextDecoder().decode(body));
	} catch {
		return Response.json({ error: "INVALID_BODY" }, { status: 400 });
	}
	const event = eventSchema.safeParse(json).data;
	const stripeCustomerId = event?.data.object.customer;
	if (!event || !stripeCustomerId || !HANDLED_EVENTS.includes(event.type)) return received();
	const now = new Date(nowMs);
	const [stored] = await db()
		.insert(billingEvents)
		.values({
			id: event.id,
			type: event.type,
			stripeCustomerId,
			receivedAt: now,
			nextAttemptAt: now,
		})
		.onConflictDoNothing()
		.returning({ id: billingEvents.id });
	const runtime = billingRuntime();
	// Without a runtime, or if the process stops now, the job finds the event where it is.
	if (stored && runtime) defer(() => handleEvents(db(), runtime, nowMs, [stored.id]));
	return received();
}

/**
 * Handles the events due, or only those of `ids`. Each is leased by the update that picks it, so
 * the request that received it and the job never handle it together; a failure is tried again later.
 */
export async function handleEvents(
	db: Database,
	runtime: BillingRuntime,
	nowMs: number,
	ids?: readonly string[],
) {
	const due = and(
		isNull(billingEvents.processedAt),
		lte(billingEvents.nextAttemptAt, new Date(nowMs)),
	);
	const waiting = await db
		.select({ id: billingEvents.id })
		.from(billingEvents)
		.where(ids ? and(due, inArray(billingEvents.id, [...ids])) : due)
		.orderBy(asc(billingEvents.nextAttemptAt))
		.limit(BILLING_LIMITS.eventBatch);
	let handled = 0;
	let failed = 0;
	for (const { id } of waiting) {
		const [event] = await db
			.update(billingEvents)
			.set({
				attempts: sql`${billingEvents.attempts} + 1`,
				nextAttemptAt: new Date(nowMs + BILLING_LIMITS.eventLeaseMs),
			})
			.where(and(eq(billingEvents.id, id), due))
			.returning();
		if (!event) continue;
		try {
			const [customer] = await db
				.select({
					id: billingCustomers.id,
					stripeCustomerId: billingCustomers.stripeCustomerId,
					closedAt: billingCustomers.closedAt,
				})
				.from(billingCustomers)
				.where(eq(billingCustomers.stripeCustomerId, event.stripeCustomerId));
			// Someone else's customer, where the Stripe account serves another application too.
			if (customer?.stripeCustomerId) {
				await syncCustomer(db, runtime, {
					id: customer.id,
					stripeCustomerId: customer.stripeCustomerId,
				});
				// Paid for after the practice closed: the job ends it at its next run.
				if (customer.closedAt) {
					await db
						.update(billingCustomers)
						.set({ nextAttemptAt: new Date(nowMs) })
						.where(eq(billingCustomers.id, customer.id));
				}
			}
			await db
				.update(billingEvents)
				.set({ processedAt: new Date(nowMs) })
				.where(eq(billingEvents.id, id));
			handled += 1;
		} catch (error) {
			failed += 1;
			console.error(`Stripe event ${id} will be tried again:`, error);
			await db
				.update(billingEvents)
				.set({ nextAttemptAt: backoff(event.attempts, nowMs) })
				.where(eq(billingEvents.id, id));
		}
	}
	return { handled, failed };
}
