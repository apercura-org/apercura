import { USAGE_KINDS, type UsageKind } from "@apercura/core/billing";
import { type Locale, marketOf } from "~/i18n/locales";
import type { RateLimitRule } from "~/server/rate-limit";
import { type BillingPlan, parseBillingPlans } from "./plans";

type Env = Record<string, string | undefined>;

/** The only country whose practices can buy a paid service. */
export const BILLING_COUNTRY = "FR";

/**
 * Whether paid services are billed here (FEATURE_BILLING, off by default). Off, every practice is
 * entitled to everything this instance runs and nothing about its usage is kept or sent.
 */
export function billingEnabled(env: Env = process.env): boolean {
	return env.FEATURE_BILLING === "true" || env.FEATURE_BILLING === "1";
}

/** Whether a locale's practitioner space has the billing page: France and its translations. */
export function billingOffered(locale: Locale, env: Env = process.env): boolean {
	return billingEnabled(env) && marketOf(locale) === BILLING_COUNTRY;
}

/** The plans of BILLING_PLANS, the ones no longer sold included. */
export function billingPlans(env: Env = process.env): BillingPlan[] {
	return parseBillingPlans(env.BILLING_PLANS) ?? [];
}

const METER_VARIABLES = {
	voice_minute: { name: "STRIPE_METER_VOICE_MINUTE", fallback: "apercura_voice_minute" },
	sms: { name: "STRIPE_METER_SMS", fallback: "apercura_sms" },
} as const satisfies Record<UsageKind, { name: string; fallback: string }>;

/** Event name of the Stripe meter that counts a kind of usage. */
export function meterEventName(kind: UsageKind, env: Env = process.env): string {
	const { name, fallback } = METER_VARIABLES[kind];
	return env[name] || fallback;
}

/** The kind of usage a meter counts, or null when it is none of ours. */
export function kindOfMeter(eventName: string, env: Env = process.env): UsageKind | null {
	return USAGE_KINDS.find((kind) => meterEventName(kind, env) === eventName) ?? null;
}

/** Whether Stripe Tax works out the VAT at checkout (STRIPE_AUTOMATIC_TAX, off by default). */
export function automaticTax(env: Env = process.env): boolean {
	return env.STRIPE_AUTOMATIC_TAX === "true" || env.STRIPE_AUTOMATIC_TAX === "1";
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Limits and delays, kept together so the tests and docs/billing.md read the same numbers. */
export const BILLING_LIMITS = {
	/** Checkouts and portals one practice may open: each is a call to Stripe. */
	hostedPages: { max: 20, windowSeconds: 3_600 } satisfies RateLimitRule,
	/** Amounts read from Stripe are kept this long (a price's amount never changes in Stripe). */
	priceCacheMs: HOUR_MS,
	/** How far a webhook's signature may be from now, as Stripe's own libraries do. */
	signatureToleranceMs: 5 * MINUTE_MS,
	/** Largest event read. */
	maxEventBytes: 1024 * 1024,
	/** Whoever handles an event has this long before another may try. */
	eventLeaseMs: 2 * MINUTE_MS,
	/** Rows of each kind one run of the job handles. */
	eventBatch: 100,
	usageBatch: 500,
	closureBatch: 50,
	capBatch: 50,
	/** Longest wait between two attempts of anything. */
	maxBackoffMs: 6 * HOUR_MS,
	/** Stripe refuses a usage older than 35 days; an hour is left for the clocks. */
	usageMaxAgeMs: 35 * DAY_MS - HOUR_MS,
	/** Stripe remembers an identifier for 24 hours at least: past 23, an unsure one is given up. */
	usageUnsureMs: 23 * HOUR_MS,
	/**
	 * A checkout page opened before the practice closed can still be paid for a day: its customer
	 * stays that long, so that the subscription it creates is cancelled too.
	 */
	closedKeptMs: 25 * HOUR_MS,
	/** Wait for the last usage to reach Stripe before the final invoice, at most this long. */
	finalUsageWaitMs: 6 * HOUR_MS,
	/** A subscription whose period ended this long ago, with no word from Stripe, is read again. */
	staleAfterMs: HOUR_MS,
	eventsKeptMs: 30 * DAY_MS,
	/** Usage rows are kept thirteen months, for a question about any invoice of the year. */
	usageKeptMonths: 13,
} as const;

/** When to try again after `attempts` failures: 2 minutes, 4, 8… up to six hours. */
export function backoff(attempts: number, nowMs: number): Date {
	return new Date(
		nowMs + Math.min(2 ** Math.min(attempts, 20) * MINUTE_MS, BILLING_LIMITS.maxBackoffMs),
	);
}
