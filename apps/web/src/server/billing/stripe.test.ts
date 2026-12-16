import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FAKE_KEY, fakeStripe } from "~/test/fake-stripe";
import { createCatalog } from "./catalog";
import { parseBillingPlans } from "./plans";
import { createStripe, encodeForm, STRIPE_VERSION, StripeError } from "./stripe";

let fake: ReturnType<typeof fakeStripe>;
beforeEach(() => {
	fake = fakeStripe();
	vi.stubGlobal("fetch", fake.fetch);
});
afterEach(() => vi.unstubAllGlobals());

const failureOf = async (promise: Promise<unknown>) => {
	const error = await promise.then(
		() => null,
		(reason: unknown) => reason,
	);
	if (!(error instanceof StripeError)) throw new Error("A StripeError was expected");
	return error;
};

describe("the calls to Stripe", () => {
	it("encodes nested values as Stripe reads them, and leaves out what is not set", () => {
		const form = encodeForm({ a: { b: [{ c: 1 }, { c: undefined, d: true }] }, e: "é&" });
		expect([...form]).toEqual([
			["a[b][0][c]", "1"],
			["a[b][1][d]", "true"],
			["e", "é&"],
		]);
	});

	it("sends the key, the pinned version and the idempotency key", async () => {
		await createStripe(FAKE_KEY).createCustomer({ organizationId: "org-1", idempotencyKey: "k-1" });
		const [request] = fake.requests;
		expect(request?.headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
		expect(request?.headers.get("stripe-version")).toBe(STRIPE_VERSION);
		expect(request?.headers.get("idempotency-key")).toBe("k-1");
		expect([...(request?.params ?? [])]).toEqual([["metadata[organization_id]", "org-1"]]);
	});

	it("gives a quantity to the fixed price only", async () => {
		await createStripe(FAKE_KEY).createCheckout({
			customerId: "cus_1",
			lines: [
				{ priceId: "price_fixed", metered: false },
				{ priceId: "price_sms", metered: true },
			],
			successUrl: "https://apercura.example/ok",
			cancelUrl: "https://apercura.example/no",
			language: "fr",
			automaticTax: false,
			idempotencyKey: "k",
		});
		const params = fake.requests[0]?.params;
		expect(params?.get("mode")).toBe("subscription");
		expect(params?.get("line_items[0][quantity]")).toBe("1");
		expect(params?.has("line_items[1][quantity]")).toBe(false);
		expect(params?.has("automatic_tax[enabled]")).toBe(false);
	});

	it("tells a refusal from an answer that may have been lost", async () => {
		const stripe = createStripe(FAKE_KEY);
		const read = () => failureOf(stripe.subscriptions("cus_1"));
		fake.interfere(() => 402);
		expect(await read()).toMatchObject({ status: 402, isUnsure: false });
		fake.interfere(() => 500);
		expect(await read()).toMatchObject({ status: 500, isUnsure: true });
		fake.interfere(() => "lost");
		expect(await read()).toMatchObject({ status: null, isUnsure: true });
	});

	it("refuses an answer it cannot read, without quoting it", async () => {
		vi.stubGlobal("fetch", async () => Response.json({ data: [{ id: "sub_1", secret: "shown" }] }));
		const error = await failureOf(createStripe(FAKE_KEY).subscriptions("cus_1"));
		expect(error.isUnsure).toBe(true);
		expect(error.message).not.toContain("shown");
	});
});

describe("the prices", () => {
	const [messages, complete] =
		parseBillingPlans(
			"messages:price_fixed+price_sms:sms,complete:price_sms+price_voice:sms+phone_assistant",
		) ?? [];
	if (!messages || !complete) throw new Error("The plans of this test are wrong");

	it("reads the fixed part and each kind of usage", async () => {
		const catalog = createCatalog(createStripe(FAKE_KEY));
		expect((await catalog.pricesOf(messages)).map(({ id, kind }) => [id, kind])).toEqual([
			["price_fixed", null],
			["price_sms", "sms"],
		]);
		expect(await catalog.ratesOf(complete)).toEqual({
			sms: {
				mode: "graduated",
				tiers: [
					{ upTo: 10, unitAmount: "0", flatAmount: "0" },
					{ upTo: null, unitAmount: "10", flatAmount: "0" },
				],
			},
			voice_minute: {
				mode: "graduated",
				tiers: [{ upTo: null, unitAmount: "25", flatAmount: "0" }],
			},
		});
	});

	it("asks Stripe once an hour, and keeps what it knew when Stripe does not answer", async () => {
		let now = 0;
		const catalog = createCatalog(createStripe(FAKE_KEY), () => now);
		await catalog.pricesOf(messages);
		const asked = fake.requests.length;
		await catalog.pricesOf(messages);
		expect(fake.requests.length).toBe(asked);
		now = 3_600_000;
		fake.interfere(() => "lost");
		expect(await catalog.pricesOf(messages)).toHaveLength(2);
		expect(fake.requests.length).toBeGreaterThan(asked);
	});

	it.each([
		["another currency", "price_fixed", { currency: "usd" }],
		["a single payment", "price_fixed", { recurring: null }],
		["packs of units", "price_sms", { transform_quantity: { divide_by: 100, round: "up" } }],
		[
			"a meter nobody reports to",
			"price_sms",
			{
				recurring: { interval: "month", interval_count: 1, usage_type: "metered", meter: "mtr_x" },
			},
		],
	])("refuses a price in %s", async (_what, id, over) => {
		fake.prices.set(id, { ...fake.prices.get(id), ...over });
		const catalog = createCatalog(createStripe(FAKE_KEY));
		await expect(catalog.pricesOf(messages)).rejects.toThrow(/cannot be used/);
	});
});
