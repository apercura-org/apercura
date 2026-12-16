import { type BilledFeature, isBilledFeature, type UsageRates } from "@apercura/core/billing";

/**
 * What a practice may subscribe to, as BILLING_PLANS names it: Stripe's prices and the services
 * they open. No amount is ever written here or in the configuration. Pure module: env.ts reads it.
 */
export interface BillingPlan {
	key: string;
	/** `price_…`: the fixed part, if any, and one metered price for each kind of usage billed. */
	priceIds: string[];
	features: BilledFeature[];
	/** False for a plan kept for those who have it and no longer offered. */
	sold: boolean;
}

const KEY = /^[a-z][a-z0-9-]{0,39}$/;
const PRICE = /^price_[A-Za-z0-9_]+$/;

/**
 * Reads `key:price_a+price_b:feature+feature[:closed]`, plans separated by commas. Null when
 * anything in it is unknown: a plan half understood could bill for a service it does not open.
 */
export function parseBillingPlans(value: string | undefined): BillingPlan[] | null {
	const plans: BillingPlan[] = [];
	for (const entry of (value ?? "").split(",")) {
		const text = entry.trim();
		if (text === "") continue;
		const [key = "", prices = "", opened = "", state, ...rest] = text.split(":");
		const priceIds = prices.split("+");
		const features = opened.split("+").filter(isBilledFeature);
		if (
			!KEY.test(key) ||
			rest.length > 0 ||
			(state !== undefined && state !== "closed") ||
			!priceIds.every((id) => PRICE.test(id)) ||
			new Set(priceIds).size !== priceIds.length ||
			features.length !== opened.split("+").length ||
			plans.some((plan) => plan.key === key)
		) {
			return null;
		}
		plans.push({ key, priceIds, features, sold: state !== "closed" });
	}
	return plans;
}

/** The plan a subscription is on: the largest one whose every price it holds. */
export function planOfPrices(
	plans: readonly BillingPlan[],
	priceIds: readonly string[],
): BillingPlan | null {
	return (
		plans
			.filter((plan) => plan.priceIds.every((id) => priceIds.includes(id)))
			.sort((a, b) => b.priceIds.length - a.priceIds.length)[0] ?? null
	);
}

/** Whether a stored status still opens the services of the plan. */
export function isServing(status: string): boolean {
	// `past_due`: Stripe is still trying to collect. A practice's phone line does not go silent
	// because a card expired; when Stripe gives up, the status says so.
	return status === "active" || status === "trialing" || status === "past_due";
}

/** Whether Stripe will never charge for the subscription again. */
export function isOver(status: string): boolean {
	return status === "canceled" || status === "incomplete_expired";
}

/** The rates as `syncCustomer` wrote them. */
export const storedRates = (value: Record<string, unknown>) => value as UsageRates;
