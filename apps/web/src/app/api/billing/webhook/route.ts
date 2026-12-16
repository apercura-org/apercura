import { notFound } from "next/navigation";
import { after } from "next/server";
import { billingEnabled } from "~/server/billing/config";
import { receiveEvent } from "~/server/billing/events";
import { getDb } from "~/server/db";

/**
 * Stripe's webhook (docs/billing.md): `checkout.session.completed` and `customer.subscription.*`.
 * The signature over the raw body is the only credential; the work starts once the answer has left.
 */
export async function POST(request: Request): Promise<Response> {
	const secret = process.env.STRIPE_WEBHOOK_SECRET;
	if (!billingEnabled() || !secret) notFound();
	return receiveEvent(request, { db: getDb, secret, nowMs: Date.now(), defer: after });
}
