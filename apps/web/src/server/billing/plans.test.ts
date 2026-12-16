import { describe, expect, it } from "vitest";
import { isOver, isServing, parseBillingPlans, planOfPrices } from "./plans";

describe("BILLING_PLANS", () => {
	it("reads the prices of each plan, what they open and whether it is sold", () => {
		expect(
			parseBillingPlans("messages:price_1+price_2:sms, all:price_3:sms+phone_assistant:closed"),
		).toEqual([
			{ key: "messages", priceIds: ["price_1", "price_2"], features: ["sms"], sold: true },
			{ key: "all", priceIds: ["price_3"], features: ["sms", "phone_assistant"], sold: false },
		]);
		expect(parseBillingPlans(undefined)).toEqual([]);
	});

	it.each([
		"messages",
		"messages:price_1",
		"messages:price_1:",
		"messages:price_1:ranking",
		"messages:price_1:sms+ranking",
		"messages:prod_1:sms",
		"messages:price_1+price_1:sms",
		"Messages:price_1:sms",
		"messages:price_1:sms:open",
		"messages:price_1:sms:closed:more",
		"messages:price_1:sms,messages:price_2:sms",
	])("refuses the whole value when it cannot read %s", (value) => {
		expect(parseBillingPlans(value)).toBeNull();
	});

	it("finds the plan of a subscription by its prices, the largest first", () => {
		const plans = parseBillingPlans("small:price_1:sms,large:price_1+price_2:sms") ?? [];
		expect(planOfPrices(plans, ["price_2", "price_1"])?.key).toBe("large");
		expect(planOfPrices(plans, ["price_1", "price_9"])?.key).toBe("small");
		expect(planOfPrices(plans, ["price_2"])).toBeNull();
	});
});

describe("the status of a subscription", () => {
	it("serves while Stripe still tries to collect, and no longer once it gave up", () => {
		const statuses = ["active", "trialing", "past_due", "unpaid", "paused", "incomplete"];
		expect(statuses.filter(isServing)).toEqual(["active", "trialing", "past_due"]);
		expect([...statuses, "canceled", "incomplete_expired"].filter(isOver)).toEqual([
			"canceled",
			"incomplete_expired",
		]);
	});
});
