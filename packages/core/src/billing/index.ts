/**
 * Paid services: what is counted, what it costs, and over which period. Pure: no price is written
 * here, the rates come from Stripe and the plans from the configuration (docs/billing.md).
 *
 * Only a service that costs the platform something at each use is ever billed. Pages, search,
 * ranking and visibility are not services of this list and never will be.
 */

/** What a paid service counts: a minute on the phone, a text message. */
export const USAGE_KINDS = ["voice_minute", "sms"] as const;
export type UsageKind = (typeof USAGE_KINDS)[number];

/** The paid services a plan may open. */
const BILLED_FEATURES = ["phone_assistant", "sms"] as const;
export type BilledFeature = (typeof BILLED_FEATURES)[number];

/** What each service counts. */
export const FEATURE_USAGE: Readonly<Record<BilledFeature, UsageKind>> = {
	phone_assistant: "voice_minute",
	sms: "sms",
};

export const isUsageKind = (value: string): value is UsageKind =>
	(USAGE_KINDS as readonly string[]).includes(value);

export const isBilledFeature = (value: string): value is BilledFeature =>
	(BILLED_FEATURES as readonly string[]).includes(value);

/** One step of a price. Amounts are decimal strings of cents, up to 12 decimals, as Stripe's. */
export interface RateTier {
	/** Last unit of the step, included; null for the last step. */
	upTo: number | null;
	unitAmount: string;
	/** Added once when the step is reached. */
	flatAmount: string;
}

/** The price of a kind of usage over one billing period. */
export interface UsageRate {
	/**
	 * `graduated`: each unit at the price of its own step. `volume`: every unit at the price of the
	 * step the total falls in. A price without steps is one `graduated` step.
	 */
	mode: "graduated" | "volume";
	tiers: RateTier[];
}

export type UsageRates = Partial<Record<UsageKind, UsageRate>>;
export type UsageTotals = Partial<Record<UsageKind, number>>;

const DECIMALS = 12;
const SCALE = 10n ** BigInt(DECIMALS);
const DECIMAL_AMOUNT = /^(\d+)(?:\.(\d{1,12}))?$/;

/** A decimal string of cents as an exact integer: money is never added up in floating point. */
function scaled(amount: string): bigint {
	const match = DECIMAL_AMOUNT.exec(amount);
	if (!match) throw new Error(`Not an amount: ${amount}`);
	return BigInt(match[1] ?? "0") * SCALE + BigInt((match[2] ?? "").padEnd(DECIMALS, "0"));
}

/** What `quantity` units cost over a period, in whole cents: one line of the invoice. */
export function usageCents(rate: UsageRate, quantity: number): number {
	if (quantity <= 0) return 0;
	let total = 0n;
	let from = 0;
	for (const tier of rate.tiers) {
		const last = tier.upTo === null || quantity <= tier.upTo;
		if (rate.mode === "volume") {
			if (!last) continue;
			total = BigInt(quantity) * scaled(tier.unitAmount) + scaled(tier.flatAmount);
			break;
		}
		const units = (last ? quantity : (tier.upTo ?? quantity)) - from;
		total += BigInt(units) * scaled(tier.unitAmount) + scaled(tier.flatAmount);
		if (last) break;
		from = tier.upTo ?? from;
	}
	return Number((total + SCALE / 2n) / SCALE);
}

/** What a period's usage costs. A kind without a rate is part of the subscription: it adds nothing. */
export function totalCents(rates: UsageRates, totals: UsageTotals): number {
	return USAGE_KINDS.reduce((sum, kind) => {
		const rate = rates[kind];
		return rate ? sum + usageCents(rate, totals[kind] ?? 0) : sum;
	}, 0);
}

/** Whether `quantity` more units of `kind` stay within the practice's cap (null: none was set). */
export function fitsCap(
	rates: UsageRates,
	totals: UsageTotals,
	more: { kind: UsageKind; quantity: number },
	capCents: number | null,
): boolean {
	if (capCents === null) return true;
	const after = { ...totals, [more.kind]: (totals[more.kind] ?? 0) + more.quantity };
	const cost = totalCents(rates, after);
	// What costs nothing more (units included in the subscription) goes on at a cap already reached.
	return cost <= capCents || cost <= totalCents(rates, totals);
}

export interface BillingPeriod {
	start: Date;
	/** Not included. Null while Stripe has not told the next period's end. */
	end: Date | null;
}

/**
 * The period that holds `atMs`. The stored one may be over for a moment at a renewal, until Stripe
 * says so: what is used meanwhile belongs to the next one, which starts where the stored one ends.
 */
export function periodAt(stored: { start: Date; end: Date }, atMs: number): BillingPeriod {
	return atMs >= stored.end.getTime() ? { start: stored.end, end: null } : stored;
}
