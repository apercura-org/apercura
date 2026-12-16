import { type Catalog, createCatalog } from "./catalog";
import { createStripe, type Stripe } from "./stripe";

export interface BillingRuntime {
	stripe: Stripe;
	catalog: Catalog;
}

/**
 * Where the end-to-end tests' own Stripe listens (STRIPE_TEST_URL, set on a test server only). It
 * must be on this machine and the key a test one: a live key is never sent anywhere but to Stripe.
 */
function testAddress(key: string, value: string | undefined): string | undefined {
	if (!value) return undefined;
	const { protocol, hostname, origin } = new URL(value);
	if (protocol !== "http:" || hostname !== "127.0.0.1" || !/^(?:sk|rk)_test_/.test(key)) {
		throw new Error("STRIPE_TEST_URL is for the tests: http://127.0.0.1, with a test key");
	}
	return origin;
}

let current: { key: string; runtime: BillingRuntime } | undefined;

/**
 * Stripe under STRIPE_SECRET_KEY, with its prices cached for the process; null without a key. It
 * does not read FEATURE_BILLING: a subscription is cancelled with its practice whether or not new
 * ones are sold.
 */
export function billingRuntime(
	env: Record<string, string | undefined> = process.env,
): BillingRuntime | null {
	const key = env.STRIPE_SECRET_KEY;
	if (!key) return null;
	if (current?.key !== key) {
		const stripe = createStripe(key, testAddress(key, env.STRIPE_TEST_URL));
		current = { key, runtime: { stripe, catalog: createCatalog(stripe) } };
	}
	return current.runtime;
}
