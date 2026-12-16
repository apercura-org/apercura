import { afterEach, describe, expect, it, vi } from "vitest";
import { FAKE_KEY, stripeServer } from "~/test/fake-stripe";
import { billingRuntime } from "./runtime";

describe("the address of Stripe", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("is Stripe's own unless a test server says otherwise", async () => {
		const fetch = vi.fn(async (_url: string) => Response.json({ data: [] }));
		vi.stubGlobal("fetch", fetch);
		await billingRuntime({ STRIPE_SECRET_KEY: "rk_live_synthetic" })?.stripe.subscriptions("cus_1");
		expect(fetch.mock.calls[0]?.[0]).toMatch(/^https:\/\/api\.stripe\.com\/v1\/subscriptions\?/);
	});

	it("may be a server of this machine, with a test key", async () => {
		const server = await stripeServer();
		try {
			const runtime = billingRuntime({
				STRIPE_SECRET_KEY: `${FAKE_KEY}_local`,
				STRIPE_TEST_URL: server.url,
			});
			expect((await runtime?.stripe.price("price_fixed"))?.product.name).toBe("Forfait Exemple");
			expect(server.count("GET", "/v1/prices/price_fixed")).toBe(1);
		} finally {
			await server.close();
		}
	});

	it("is never another one, nor one that would be sent a live key", () => {
		for (const [key, url] of [
			["rk_live_other", "http://127.0.0.1:1234"],
			["rk_test_other", "http://stripe.example"],
			["rk_test_other", "https://127.0.0.1.example"],
		] as const) {
			expect(() => billingRuntime({ STRIPE_SECRET_KEY: key, STRIPE_TEST_URL: url })).toThrow(
				"STRIPE_TEST_URL",
			);
		}
	});
});
