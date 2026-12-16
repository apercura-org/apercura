import { randomUUID } from "node:crypto";
import {
	type BilledFeature,
	type BillingPeriod,
	FEATURE_USAGE,
	fitsCap,
	totalCents,
	type UsageKind,
	usageCents,
} from "@apercura/core/billing";
import { FR_FINESS_SCHEME } from "@apercura/core/taxonomy";
import type { Database } from "@apercura/db";
import { billingCustomers, practitioners } from "@apercura/db/schema";
import { and, eq, ne } from "drizzle-orm";
import { CATALOG_LANGUAGES, type Locale } from "~/i18n/locales";
import { absoluteUrl } from "~/lib/site-url";
import { type Customer, customerOf, servingAmong, subscriptionsOf, usageTotals } from "./accounts";
import type { CatalogPrice } from "./catalog";
import { automaticTax, BILLING_COUNTRY, billingPlans } from "./config";
import { type BillingPlan, isOver } from "./plans";
import type { BillingRuntime } from "./runtime";
import { StripeError } from "./stripe";
import { syncCustomer } from "./sync";

type BillingErrorCode =
	/** Paid services are sold in France only. */
	| "NOT_IN_FRANCE"
	| "UNKNOWN_PLAN"
	/** One subscription a practice: another plan is chosen in the portal. */
	| "ALREADY_SUBSCRIBED"
	/** The practice never subscribed: there is no portal to open. */
	| "NO_CUSTOMER"
	| "STRIPE_UNAVAILABLE";

export class BillingError extends Error {
	constructor(
		readonly code: BillingErrorCode,
		options?: ErrorOptions,
	) {
		super(code, options);
		this.name = "BillingError";
	}
}

/** Whether the practice's verified page is in the country where paid services are sold. */
async function isSoldTo(db: Database, organizationId: string): Promise<boolean> {
	const rows = await db
		.select({ id: practitioners.id })
		.from(practitioners)
		.where(
			and(
				eq(practitioners.ownerOrgId, organizationId),
				eq(practitioners.claimStatus, "claimed"),
				eq(practitioners.country, BILLING_COUNTRY),
				// An establishment's page is not a practice.
				ne(practitioners.idScheme, FR_FINESS_SCHEME),
			),
		)
		.limit(1);
	return rows.length > 0;
}

async function assertSoldTo(db: Database, organizationId: string) {
	if (!(await isSoldTo(db, organizationId))) throw new BillingError("NOT_IN_FRANCE");
}

/** Runs what needs Stripe's answer; the reason it failed goes to the log, never to the page. */
async function withStripe<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if (!(error instanceof StripeError)) throw error;
		console.error("Stripe did not do what the billing page asked:", error);
		throw new BillingError("STRIPE_UNAVAILABLE", { cause: error });
	}
}

/** The practice as a customer, created at its first cap or its first checkout. */
async function ensureCustomer(db: Database, organizationId: string): Promise<Customer> {
	const known = await customerOf(db, organizationId);
	if (known) return known;
	await db.insert(billingCustomers).values({ organizationId }).onConflictDoNothing();
	const created = await customerOf(db, organizationId);
	if (!created) throw new Error("The practice was closed meanwhile");
	return created;
}

async function ensureStripeCustomer(
	db: Database,
	{ stripe }: BillingRuntime,
	organizationId: string,
): Promise<{ id: string; stripeCustomerId: string }> {
	const customer = await ensureCustomer(db, organizationId);
	if (customer.stripeCustomerId) {
		return { id: customer.id, stripeCustomerId: customer.stripeCustomerId };
	}
	// Two clicks at once get the same customer: the key is the row's.
	const { id: stripeCustomerId } = await stripe.createCustomer({
		organizationId,
		idempotencyKey: `customer-${customer.id}`,
	});
	const saved = await db
		.update(billingCustomers)
		.set({ stripeCustomerId })
		.where(eq(billingCustomers.id, customer.id))
		.returning({ id: billingCustomers.id });
	// Without its row, nobody would ever end what this customer subscribes to.
	if (saved.length === 0) throw new Error("The practice was closed meanwhile");
	return { id: customer.id, stripeCustomerId };
}

/** Where Stripe sends the practice back: the page then reads its subscription again. */
const returnUrl = (locale: Locale, from: "abonnement" | "portail") =>
	absoluteUrl({ pathname: "/pro/facturation", query: { retour: from } }, locale);

/**
 * The address of Stripe's checkout page for a plan. One at a time: a page left open in another tab
 * is expired first, and what the practice already has is read from Stripe, not from here, so that
 * it cannot pay twice for the same service.
 */
export async function startCheckout(
	db: Database,
	runtime: BillingRuntime,
	input: { organizationId: string; planKey: string; locale: Locale },
): Promise<string> {
	const { organizationId, planKey, locale } = input;
	await assertSoldTo(db, organizationId);
	const plan = billingPlans().find((candidate) => candidate.key === planKey && candidate.sold);
	if (!plan) throw new BillingError("UNKNOWN_PLAN");
	return withStripe(async () => {
		const { stripe, catalog } = runtime;
		const customer = await ensureStripeCustomer(db, runtime, organizationId);
		const subscriptions = await syncCustomer(db, runtime, customer);
		// One whose first payment never went through expires by itself within a day.
		if (subscriptions.some(({ status }) => !isOver(status) && status !== "incomplete")) {
			throw new BillingError("ALREADY_SUBSCRIBED");
		}
		const prices = await catalog.pricesOf(plan);
		for (const { id } of await stripe.openCheckouts(customer.stripeCustomerId)) {
			await stripe.expireCheckout(id);
		}
		const page = await stripe.createCheckout({
			customerId: customer.stripeCustomerId,
			lines: prices.map(({ id, kind }) => ({ priceId: id, metered: kind !== null })),
			successUrl: returnUrl(locale, "abonnement"),
			cancelUrl: absoluteUrl("/pro/facturation", locale),
			language: CATALOG_LANGUAGES[locale],
			automaticTax: automaticTax(),
			idempotencyKey: `checkout-${randomUUID()}`,
		});
		return page.url;
	});
}

/**
 * The address of Stripe's customer portal: the card, the invoices, another plan, the end of the
 * subscription. Open to whoever has a customer there, wherever the practice is now.
 */
export async function openPortal(
	db: Database,
	runtime: BillingRuntime,
	input: { organizationId: string; locale: Locale },
): Promise<string> {
	const customer = await customerOf(db, input.organizationId);
	const customerId = customer?.stripeCustomerId;
	if (!customerId) throw new BillingError("NO_CUSTOMER");
	return withStripe(async () => {
		const page = await runtime.stripe.createPortal({
			customerId,
			returnUrl: returnUrl(input.locale, "portail"),
			language: CATALOG_LANGUAGES[input.locale],
		});
		return page.url;
	});
}

/**
 * Reads the practice's subscriptions again, when it comes back from Stripe's pages: the event that
 * says the same may still be on its way.
 */
export async function refreshBilling(
	db: Database,
	runtime: BillingRuntime,
	organizationId: string,
) {
	const customer = await customerOf(db, organizationId);
	const stripeCustomerId = customer?.stripeCustomerId;
	if (!customer || !stripeCustomerId) return;
	await withStripe(() => syncCustomer(db, runtime, { id: customer.id, stripeCustomerId }));
}

/** Sets what the practice accepts to spend on usage over a period; null lifts the cap. */
export async function setSpendingCap(
	db: Database,
	input: { organizationId: string; capCents: number | null },
) {
	// A practice that subscribed keeps its hand on the cap, wherever it is now.
	if (!(await customerOf(db, input.organizationId))) await assertSoldTo(db, input.organizationId);
	const customer = await ensureCustomer(db, input.organizationId);
	await db
		.update(billingCustomers)
		// A new cap is a new promise: reaching it is said again.
		.set({ spendingCapCents: input.capCents, capReachedFor: null, capToldAt: null })
		.where(eq(billingCustomers.id, customer.id));
}

/** A plan as the page prints it, its amounts read from Stripe. */
export interface PlanOffer {
	key: string;
	name: string;
	features: BilledFeature[];
	prices: CatalogPrice[];
}

async function offerOf({ catalog }: BillingRuntime, plan: BillingPlan): Promise<PlanOffer | null> {
	try {
		const prices = await catalog.pricesOf(plan);
		const named = prices.find(({ kind }) => kind === null) ?? prices[0];
		return named ? { key: plan.key, name: named.product, features: plan.features, prices } : null;
	} catch (error) {
		console.error(`The plan "${plan.key}" cannot be shown:`, error);
		return null;
	}
}

interface UsageLine {
	kind: UsageKind;
	quantity: number;
	cents: number;
	/** One more unit would go over the cap: the service has stopped for the period. */
	isStopped: boolean;
}

export interface BillingOverview {
	isSoldHere: boolean;
	/** What can be subscribed to; null when Stripe's prices could not be read. */
	offers: PlanOffer[] | null;
	subscription: {
		/** Null when the prices could not be read, or the plan is no longer in the configuration. */
		offer: PlanOffer | null;
		status: string;
		isServing: boolean;
		cancelAt: Date | null;
		period: BillingPeriod;
		usage: UsageLine[];
		totalCents: number;
	} | null;
	capCents: number | null;
	hasPortal: boolean;
}

/** Everything the billing page prints about one practice. */
export async function billingOverview(
	db: Database,
	runtime: BillingRuntime,
	{ organizationId, nowMs }: { organizationId: string; nowMs: number },
): Promise<BillingOverview> {
	const [isSoldHere, customer] = await Promise.all([
		isSoldTo(db, organizationId),
		customerOf(db, organizationId),
	]);
	const rows = customer ? await subscriptionsOf(db, customer.id) : [];
	const capCents = customer?.spendingCapCents ?? null;
	const common = {
		isSoldHere,
		capCents,
		hasPortal: customer?.stripeCustomerId != null && rows.length > 0,
	};
	const serving = servingAmong(rows, nowMs)[0];
	if (customer && serving) {
		const totals = await usageTotals(db, customer.id, serving.period);
		const kinds = [...new Set(serving.plan.features.map((feature) => FEATURE_USAGE[feature]))];
		return {
			...common,
			offers: [],
			subscription: {
				offer: await offerOf(runtime, serving.plan),
				status: serving.status,
				isServing: true,
				cancelAt: serving.cancelAt,
				period: serving.period,
				usage: kinds.map((kind) => {
					const rate = serving.rates[kind];
					const quantity = totals[kind] ?? 0;
					return {
						kind,
						quantity,
						cents: rate ? usageCents(rate, quantity) : 0,
						isStopped: !fitsCap(serving.rates, totals, { kind, quantity: 1 }, capCents),
					};
				}),
				totalCents: totalCents(serving.rates, totals),
			},
		};
	}
	const halted = rows.find(({ status }) => !isOver(status) && status !== "incomplete");
	if (halted) {
		const plan = billingPlans().find(({ key }) => key === halted.planKey);
		return {
			...common,
			offers: [],
			subscription: {
				offer: plan ? await offerOf(runtime, plan) : null,
				status: halted.status,
				isServing: false,
				cancelAt: halted.cancelAt,
				period: { start: halted.currentPeriodStart, end: halted.currentPeriodEnd },
				usage: [],
				totalCents: 0,
			},
		};
	}
	if (!isSoldHere) return { ...common, offers: [], subscription: null };
	const sold = billingPlans().filter((plan) => plan.sold);
	const offers = (await Promise.all(sold.map((plan) => offerOf(runtime, plan)))).filter(
		(offer) => offer !== null,
	);
	return {
		...common,
		offers: offers.length === 0 && sold.length > 0 ? null : offers,
		subscription: null,
	};
}
