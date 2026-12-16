/**
 * A Stripe in memory, behind `fetch`: the few calls of `server/billing/stripe.ts`, answered in the
 * shapes of its documentation. Nothing reaches the network: an address it does not know fails.
 */
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export const FAKE_KEY = "rk_test_synthetic";
export const FAKE_WEBHOOK_SECRET = "whsec_synthetic";
/** Plans over the prices below: a fixed part and text messages, or both services. */
export const FAKE_PLANS =
	"messages:price_fixed+price_sms:sms,complete:price_both+price_sms+price_voice:sms+phone_assistant,old:price_old:sms:closed";

const STRIPE = "https://api.stripe.com";

type Json = Record<string, unknown>;

const price = (id: string, over: Json) => ({
	id,
	object: "price",
	active: true,
	currency: "eur",
	billing_scheme: "per_unit",
	unit_amount_decimal: "1000",
	tiers_mode: null,
	transform_quantity: null,
	tax_behavior: "exclusive",
	recurring: { interval: "month", interval_count: 1, usage_type: "licensed", meter: null },
	product: { id: `prod_${id}`, name: "Forfait Exemple" },
	...over,
});

const metered = (meter: string) => ({
	recurring: { interval: "month", interval_count: 1, usage_type: "metered", meter },
});

interface Received {
	method: string;
	path: string;
	params: URLSearchParams;
	headers: Headers;
}

export interface FakeSubscription {
	id: string;
	customer: string;
	status: string;
	prices: string[];
	/** Seconds, as Stripe's. */
	start: number;
	end: number;
	cancelAt: number | null;
}

export function fakeStripe() {
	const prices = new Map<string, Json>(
		[
			price("price_fixed", {}),
			price("price_both", { unit_amount_decimal: "2500" }),
			price("price_old", {}),
			// Ten text messages included, then ten cents each.
			price("price_sms", {
				...metered("mtr_sms"),
				billing_scheme: "tiered",
				tiers_mode: "graduated",
				unit_amount_decimal: null,
				tiers: [
					{ up_to: 10, unit_amount_decimal: "0", flat_amount_decimal: null },
					{ up_to: null, unit_amount_decimal: "10", flat_amount_decimal: null },
				],
			}),
			price("price_voice", { ...metered("mtr_voice"), unit_amount_decimal: "25" }),
		].map((item) => [item.id, item]),
	);
	const subscriptions: FakeSubscription[] = [];
	const checkouts: { id: string; customer: string; status: "open" | "expired" }[] = [];
	const customers = new Map<string, string>();
	/** What the meters counted, by identifier: the same one counts once. */
	const meterEvents = new Map<string, { name: string; customer: string; value: number }>();
	const requests: Received[] = [];
	/**
	 * Answers in place of Stripe: a status, `lost` (no answer, nothing done), or `unheard` (done, but
	 * the answer never comes back). Null lets the request through.
	 */
	let interfere: (request: Received) => number | "lost" | "unheard" | null = () => null;

	const asSubscription = (item: FakeSubscription) => ({
		id: item.id,
		object: "subscription",
		customer: item.customer,
		status: item.status,
		start_date: item.start,
		cancel_at: item.cancelAt,
		items: {
			data: item.prices.map((id) => ({
				price: prices.get(id) ?? price(id, {}),
				current_period_start: item.start,
				current_period_end: item.end,
			})),
		},
	});
	const missing = (what: string) => ({
		status: 404,
		body: { error: { code: "resource_missing", message: `No such ${what}` } },
	});

	function answer({ method, path, params, headers }: Received): { status: number; body: Json } {
		const route = `${method} ${path}`;
		const ok = (body: Json) => ({ status: 200, body });
		const customer = params.get("customer") ?? "";
		const last = path.split("/").at(-1) ?? "";
		if (route === "POST /v1/customers") {
			const key = headers.get("idempotency-key") ?? "";
			if (!customers.has(key)) customers.set(key, `cus_${customers.size + 1}`);
			return ok({ id: customers.get(key) });
		}
		if (path.startsWith("/v1/prices/")) {
			const found = prices.get(last);
			return found ? ok(found) : missing("price");
		}
		if (path.startsWith("/v1/billing/meters/")) {
			const names: Record<string, string> = {
				mtr_sms: "apercura_sms",
				mtr_voice: "apercura_voice_minute",
			};
			return ok({ id: last, event_name: names[last] ?? "someone_else" });
		}
		if (route === "GET /v1/subscriptions") {
			return ok({
				data: subscriptions.filter((item) => item.customer === customer).map(asSubscription),
			});
		}
		if (method === "DELETE" && path.startsWith("/v1/subscriptions/")) {
			const found = subscriptions.find((item) => item.id === last);
			if (!found || found.status === "canceled") return missing("subscription");
			found.status = "canceled";
			return ok(asSubscription(found));
		}
		if (route === "GET /v1/checkout/sessions") {
			return ok({
				data: checkouts.filter((item) => item.customer === customer && item.status === "open"),
			});
		}
		if (route === "POST /v1/checkout/sessions") {
			const id = `cs_${checkouts.length + 1}`;
			checkouts.push({ id, customer, status: "open" });
			return ok({ id, url: `https://checkout.stripe.test/${id}` });
		}
		if (path.endsWith("/expire")) {
			const found = checkouts.find((item) => item.id === path.split("/").at(-2));
			if (!found) return missing("session");
			found.status = "expired";
			return ok({ id: found.id });
		}
		if (route === "POST /v1/billing_portal/sessions") {
			return ok({ id: "bps_1", url: "https://billing.stripe.test/p" });
		}
		if (route === "POST /v1/billing/meter_events") {
			const identifier = params.get("identifier") ?? "";
			if (meterEvents.has(identifier)) {
				return {
					status: 400,
					body: { error: { message: `An event already exists with identifier ${identifier}.` } },
				};
			}
			meterEvents.set(identifier, {
				name: params.get("event_name") ?? "",
				customer: params.get("payload[stripe_customer_id]") ?? "",
				value: Number(params.get("payload[value]")),
			});
			return ok({ identifier });
		}
		throw new Error(`The fake Stripe has no ${route}`);
	}

	const fetch = async (input: string | URL, init?: RequestInit): Promise<Response> => {
		const url = new URL(String(input));
		if (url.origin !== STRIPE) throw new Error(`Not Stripe: ${url.origin}`);
		const method = init?.method ?? "GET";
		const request: Received = {
			method,
			path: url.pathname,
			params: method === "POST" ? new URLSearchParams(String(init?.body ?? "")) : url.searchParams,
			headers: new Headers(init?.headers),
		};
		requests.push(request);
		const outcome = interfere(request);
		if (outcome === "lost") throw new TypeError("fetch failed");
		if (typeof outcome === "number") {
			return Response.json({ error: { message: "Refused by the test" } }, { status: outcome });
		}
		const { status, body } = answer(request);
		if (outcome === "unheard") throw new DOMException("Timed out", "TimeoutError");
		return Response.json(body, { status });
	};

	return {
		fetch,
		prices,
		subscriptions,
		checkouts,
		meterEvents,
		requests,
		interfere(rule: typeof interfere) {
			interfere = rule;
		},
		reset() {
			interfere = () => null;
			requests.length = 0;
		},
		/** Requests to a path, by method: what a test counts. */
		count: (method: string, path: string) =>
			requests.filter((request) => request.method === method && request.path.startsWith(path))
				.length,
	};
}

/** The same behind a local address, for a server of the end-to-end tests (STRIPE_TEST_URL). */
export async function stripeServer() {
	const fake = fakeStripe();
	const server = createServer(async (incoming, outgoing) => {
		const chunks: Buffer[] = [];
		for await (const chunk of incoming) chunks.push(chunk);
		const { method = "GET", url = "/" } = incoming;
		try {
			const answer = await fake.fetch(`${STRIPE}${url}`, {
				method,
				headers: Object.entries(incoming.headers).map(([name, value]) => [name, String(value)]),
				...(method === "POST" ? { body: Buffer.concat(chunks).toString() } : {}),
			});
			outgoing.writeHead(answer.status, { "content-type": "application/json" });
			outgoing.end(await answer.text());
		} catch {
			// No answer at all, as when the network fails.
			outgoing.destroy();
		}
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as AddressInfo;
	return {
		...fake,
		url: `http://127.0.0.1:${port}`,
		close: () =>
			new Promise<void>((resolve) => {
				server.close(() => resolve());
				server.closeAllConnections();
			}),
	};
}

/** A `Stripe-Signature` header over `body`, as Stripe writes it. */
export function signature(body: string, atMs: number, secret = FAKE_WEBHOOK_SECRET): string {
	const t = Math.floor(atMs / 1000);
	return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
}
