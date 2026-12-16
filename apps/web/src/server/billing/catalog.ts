import type { UsageKind, UsageRate, UsageRates } from "@apercura/core/billing";
import { BILLING_LIMITS, kindOfMeter } from "./config";
import type { BillingPlan } from "./plans";
import type { Stripe, StripePrice } from "./stripe";

/** A price as the page prints it and the cap reads it. */
export interface CatalogPrice {
	id: string;
	/** Name of its product in Stripe, as on the invoices. */
	product: string;
	interval: "day" | "week" | "month" | "year";
	intervalCount: number;
	tax: "inclusive" | "exclusive" | null;
	/** What it counts, for a metered price; null for the fixed part of a plan. */
	kind: UsageKind | null;
	rate: UsageRate;
}

/** A price the app cannot bill with: the plan that has it is not offered. */
class UnsupportedPriceError extends Error {
	constructor(priceId: string, why: string) {
		super(`Stripe price ${priceId} cannot be used: ${why} (docs/billing.md)`);
		this.name = "UnsupportedPriceError";
	}
}

function rateOf(price: StripePrice): UsageRate {
	if (price.billing_scheme === "per_unit") {
		if (price.unit_amount_decimal === null) throw new UnsupportedPriceError(price.id, "no amount");
		return {
			mode: "graduated",
			tiers: [{ upTo: null, unitAmount: price.unit_amount_decimal, flatAmount: "0" }],
		};
	}
	if (!price.tiers?.length || !price.tiers_mode) {
		throw new UnsupportedPriceError(price.id, "its steps are missing");
	}
	return {
		mode: price.tiers_mode,
		tiers: price.tiers.map((tier) => ({
			upTo: tier.up_to,
			unitAmount: tier.unit_amount_decimal ?? "0",
			flatAmount: tier.flat_amount_decimal ?? "0",
		})),
	};
}

async function readPrice(stripe: Stripe, priceId: string): Promise<CatalogPrice> {
	const price = await stripe.price(priceId);
	const { recurring } = price;
	if (!recurring) throw new UnsupportedPriceError(priceId, "it is not recurring");
	if (price.currency !== "eur") throw new UnsupportedPriceError(priceId, "it is not in euros");
	if (price.transform_quantity) throw new UnsupportedPriceError(priceId, "it sells by packs");
	let kind: UsageKind | null = null;
	if (recurring.usage_type === "metered") {
		const meter = recurring.meter ? await stripe.meter(recurring.meter) : null;
		kind = meter ? kindOfMeter(meter.event_name) : null;
		// A price nobody reports to, or one whose cost the cap would not see.
		if (!kind) throw new UnsupportedPriceError(priceId, "its meter is not one of this app's");
	}
	return {
		id: priceId,
		product: price.product.name,
		interval: recurring.interval,
		intervalCount: recurring.interval_count,
		tax:
			price.tax_behavior === "inclusive" || price.tax_behavior === "exclusive"
				? price.tax_behavior
				: null,
		kind,
		rate: rateOf(price),
	};
}

/**
 * Stripe's prices, kept an hour in the process. An amount never changes under its id, so one read
 * earlier still stands when Stripe does not answer.
 */
export function createCatalog(stripe: Stripe, now: () => number = Date.now) {
	const known = new Map<string, { price: CatalogPrice; readAt: number }>();
	const price = async (priceId: string): Promise<CatalogPrice> => {
		const cached = known.get(priceId);
		if (cached && now() - cached.readAt < BILLING_LIMITS.priceCacheMs) return cached.price;
		try {
			const read = await readPrice(stripe, priceId);
			known.set(priceId, { price: read, readAt: now() });
			return read;
		} catch (error) {
			if (cached && !(error instanceof UnsupportedPriceError)) return cached.price;
			throw error;
		}
	};
	const pricesOf = (plan: BillingPlan) => Promise.all(plan.priceIds.map(price));
	return {
		pricesOf,
		/** What each kind of usage costs on a plan. */
		async ratesOf(plan: BillingPlan): Promise<UsageRates> {
			const rates: UsageRates = {};
			for (const { kind, rate } of await pricesOf(plan)) if (kind) rates[kind] = rate;
			return rates;
		},
	};
}

export type Catalog = ReturnType<typeof createCatalog>;
