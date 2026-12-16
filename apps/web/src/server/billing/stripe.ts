import { z } from "zod";

/**
 * The few calls the app makes to Stripe (https://docs.stripe.com/api), over `fetch`: no SDK, no
 * script in the browser. The version is pinned: a change of the account's default never changes
 * what is read here. The answers are checked, and only what the app uses is kept of them.
 */

const API = "https://api.stripe.com";
/** https://docs.stripe.com/changelog: read it before moving to another major release. */
export const STRIPE_VERSION = "2026-11-18.endive";
const TIMEOUT_MS = 10_000;

export class StripeError extends Error {
	constructor(
		message: string,
		/** HTTP status, or null when no answer came back. */
		readonly status: number | null,
		readonly code: string | null = null,
	) {
		super(message);
		this.name = "StripeError";
	}

	/** Stripe may have done it: no answer came back, one nobody can read, or an error of its own. */
	get isUnsure(): boolean {
		return this.status === null || this.status < 400 || this.status >= 500;
	}
}

const id = z.string().min(1);
/** A related object: its id, or the object itself when it was asked for. */
const reference = z
	.union([id, z.object({ id }).transform((value) => value.id)])
	.describe("a Stripe id");
const instant = z.number().int();

const priceSchema = z.object({
	id,
	active: z.boolean(),
	currency: z.string(),
	billing_scheme: z.enum(["per_unit", "tiered"]),
	unit_amount_decimal: z.string().nullable(),
	tiers_mode: z.enum(["graduated", "volume"]).nullable(),
	tiers: z
		.array(
			z.object({
				up_to: z.number().int().nullable(),
				unit_amount_decimal: z.string().nullable(),
				flat_amount_decimal: z.string().nullable(),
			}),
		)
		.nullish(),
	transform_quantity: z.unknown().optional(),
	tax_behavior: z.string().nullable(),
	recurring: z
		.object({
			interval: z.enum(["day", "week", "month", "year"]),
			interval_count: z.number().int(),
			usage_type: z.enum(["licensed", "metered"]),
			meter: z.string().nullish(),
		})
		.nullable(),
	product: z.object({ name: z.string() }),
});
export type StripePrice = z.infer<typeof priceSchema>;

const subscriptionSchema = z.object({
	id,
	customer: reference,
	status: z.enum([
		"incomplete",
		"incomplete_expired",
		"trialing",
		"active",
		"past_due",
		"canceled",
		"unpaid",
		"paused",
	]),
	start_date: instant,
	cancel_at: instant.nullable(),
	items: z.object({
		data: z
			.array(
				z.object({
					price: z.object({
						id,
						recurring: z.object({ usage_type: z.string() }).nullish(),
					}),
					// On the items, no longer on the subscription, since 2025-03-31.basil.
					current_period_start: instant,
					current_period_end: instant,
				}),
			)
			.min(1),
	}),
});
export type StripeSubscription = z.infer<typeof subscriptionSchema>;

const listOf = <Item extends z.ZodType>(item: Item) => z.object({ data: z.array(item) });
const hostedPage = z.object({ id, url: z.url({ protocol: /^https$/ }) });
const errorSchema = z.object({
	error: z.object({ message: z.string().nullish(), code: z.string().nullish() }),
});

type Value = string | number | boolean | undefined | Value[] | { [key: string]: Value };

/** `{ a: { b: [1] } }` as `a[b][0]=1`, the form encoding of Stripe's API. */
export function encodeForm(values: { [key: string]: Value }): URLSearchParams {
	const form = new URLSearchParams();
	const add = (name: string, value: Value) => {
		if (value === undefined) return;
		if (typeof value === "object") {
			for (const [key, inner] of Object.entries(value)) add(`${name}[${key}]`, inner);
		} else {
			form.append(name, String(value));
		}
	};
	for (const [key, value] of Object.entries(values)) add(key, value);
	return form;
}

interface Request<Answer extends z.ZodType> {
	method: "GET" | "POST" | "DELETE";
	path: string;
	params?: { [key: string]: Value };
	/** https://docs.stripe.com/api/idempotent_requests: the same key never does the work twice. */
	idempotencyKey?: string;
	answer: Answer;
}

interface CheckoutInput {
	customerId: string;
	/** A metered price takes no quantity; the others are bought once. */
	lines: { priceId: string; metered: boolean }[];
	successUrl: string;
	cancelUrl: string;
	language: string;
	automaticTax: boolean;
	idempotencyKey: string;
}

export function createStripe(secretKey: string, api = API) {
	async function call<Answer extends z.ZodType>(
		request: Request<Answer>,
	): Promise<z.infer<Answer>> {
		const { method, path, params = {}, idempotencyKey, answer } = request;
		const form = encodeForm(params);
		const inQuery = method !== "POST" && form.size > 0;
		let response: Response;
		let body: unknown;
		try {
			response = await fetch(`${api}${path}${inQuery ? `?${form}` : ""}`, {
				method,
				headers: {
					Authorization: `Bearer ${secretKey}`,
					"Stripe-Version": STRIPE_VERSION,
					...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
					...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
				},
				...(method === "POST" ? { body: form.toString() } : {}),
				redirect: "error",
				cache: "no-store",
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
			body = await response.json();
		} catch (error) {
			throw new StripeError(
				`Stripe did not answer ${method} ${path}: ${error instanceof Error ? error.name : "unknown"}`,
				null,
			);
		}
		if (!response.ok) {
			const { data } = errorSchema.safeParse(body);
			throw new StripeError(
				`Stripe refused ${method} ${path} (${response.status}): ${data?.error.message ?? "no reason given"}`,
				response.status,
				data?.error.code ?? null,
			);
		}
		const parsed = answer.safeParse(body);
		if (!parsed.success) {
			throw new StripeError(
				`Stripe's answer to ${method} ${path} is not the one expected: ${parsed.error.issues
					.map((issue) => issue.path.join("."))
					.join(", ")}`,
				response.status,
			);
		}
		return parsed.data;
	}

	return {
		/**
		 * https://docs.stripe.com/api/customers/create. Only the practice's identifier here: Checkout
		 * asks the buyer for the email, the name and the address the invoices need.
		 */
		createCustomer: (input: { organizationId: string; idempotencyKey: string }) =>
			call({
				method: "POST",
				path: "/v1/customers",
				params: { metadata: { organization_id: input.organizationId } },
				idempotencyKey: input.idempotencyKey,
				answer: z.object({ id }),
			}),

		/** https://docs.stripe.com/api/prices/retrieve, with its steps and its product's name. */
		price: (priceId: string) =>
			call({
				method: "GET",
				path: `/v1/prices/${encodeURIComponent(priceId)}`,
				params: { expand: ["product", "tiers"] },
				answer: priceSchema,
			}),

		/** https://docs.stripe.com/api/billing/meter/retrieve */
		meter: (meterId: string) =>
			call({
				method: "GET",
				path: `/v1/billing/meters/${encodeURIComponent(meterId)}`,
				answer: z.object({ event_name: z.string() }),
			}),

		/** https://docs.stripe.com/api/subscriptions/list: every one of the customer, ended or not. */
		subscriptions: async (customerId: string) =>
			(
				await call({
					method: "GET",
					path: "/v1/subscriptions",
					params: { customer: customerId, status: "all", limit: 100 },
					answer: listOf(subscriptionSchema),
				})
			).data,

		/**
		 * https://docs.stripe.com/api/subscriptions/cancel: at once, with a last invoice for the usage
		 * not invoiced yet (`invoice_now`).
		 */
		cancelSubscription: (subscriptionId: string) =>
			call({
				method: "DELETE",
				path: `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`,
				params: { invoice_now: true },
				answer: subscriptionSchema,
			}),

		/** https://docs.stripe.com/api/checkout/sessions/list: the checkout pages still open. */
		openCheckouts: async (customerId: string) =>
			(
				await call({
					method: "GET",
					path: "/v1/checkout/sessions",
					params: { customer: customerId, status: "open", limit: 100 },
					answer: listOf(z.object({ id })),
				})
			).data,

		/** https://docs.stripe.com/api/checkout/sessions/expire */
		expireCheckout: (sessionId: string) =>
			call({
				method: "POST",
				path: `/v1/checkout/sessions/${encodeURIComponent(sessionId)}/expire`,
				answer: z.object({ id }),
			}),

		/** https://docs.stripe.com/api/checkout/sessions/create, on Stripe's own page. */
		createCheckout: (input: CheckoutInput) =>
			call({
				method: "POST",
				path: "/v1/checkout/sessions",
				params: {
					mode: "subscription",
					customer: input.customerId,
					line_items: input.lines.map(({ priceId, metered }) => ({
						price: priceId,
						quantity: metered ? undefined : 1,
					})),
					success_url: input.successUrl,
					cancel_url: input.cancelUrl,
					locale: input.language,
					// What an invoice in France must name, kept by Stripe alone.
					billing_address_collection: "required",
					customer_update: { address: "auto", name: "auto" },
					...(input.automaticTax ? { automatic_tax: { enabled: true } } : {}),
				},
				idempotencyKey: input.idempotencyKey,
				answer: hostedPage,
			}),

		/** https://docs.stripe.com/api/customer_portal/sessions/create */
		createPortal: (input: { customerId: string; returnUrl: string; language: string }) =>
			call({
				method: "POST",
				path: "/v1/billing_portal/sessions",
				params: {
					customer: input.customerId,
					return_url: input.returnUrl,
					locale: input.language,
				},
				answer: hostedPage,
			}),

		/**
		 * https://docs.stripe.com/api/billing/meter-event/create. Stripe "enforces uniqueness within a
		 * rolling period of at least 24 hours" on the identifier. No idempotency key on top: it would
		 * give back a saved server error for a day instead of trying again.
		 */
		reportUsage: (input: {
			eventName: string;
			identifier: string;
			customerId: string;
			quantity: number;
			occurredAt: Date;
		}) =>
			call({
				method: "POST",
				path: "/v1/billing/meter_events",
				params: {
					event_name: input.eventName,
					identifier: input.identifier,
					timestamp: Math.floor(input.occurredAt.getTime() / 1000),
					payload: { stripe_customer_id: input.customerId, value: input.quantity },
				},
				answer: z.object({ identifier: z.string() }),
			}),
	};
}

export type Stripe = ReturnType<typeof createStripe>;
