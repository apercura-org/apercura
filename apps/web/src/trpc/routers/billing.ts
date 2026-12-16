import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { LOCALES } from "~/i18n/locales";
import { spendingCapSchema } from "~/lib/billing-schema";
import { BILLING_LIMITS, billingEnabled, billingOffered } from "~/server/billing/config";
import { billingRuntime } from "~/server/billing/runtime";
import {
	BillingError,
	billingOverview,
	openPortal,
	refreshBilling,
	setSpendingCap,
	startCheckout,
} from "~/server/billing/service";
import { type Context, createTRPCRouter, memberProcedure } from "../init";
import { limit, nowOf } from "../locum-procedures";

/** The owner alone: they pay. With the feature off, or no key for Stripe, nothing here. */
const ownerProcedure = memberProcedure({ billing: ["manage"] }).use(({ next }) => {
	const runtime = billingEnabled() ? billingRuntime() : null;
	if (!runtime) throw new TRPCError({ code: "NOT_FOUND", message: "BILLING_DISABLED" });
	return next({ ctx: { runtime } });
});

const CODE_FOR: Record<BillingError["code"], TRPCError["code"]> = {
	NOT_IN_FRANCE: "FORBIDDEN",
	UNKNOWN_PLAN: "NOT_FOUND",
	ALREADY_SUBSCRIBED: "CONFLICT",
	NO_CUSTOMER: "PRECONDITION_FAILED",
	STRIPE_UNAVAILABLE: "SERVICE_UNAVAILABLE",
};

async function billingCall<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if (error instanceof BillingError) {
			throw new TRPCError({ code: CODE_FOR[error.code], message: error.code, cause: error });
		}
		throw error;
	}
}

/** These calls reach Stripe: one practice cannot use up the account's own limit. */
const limitStripeCalls = (ctx: Context, organizationId: string) =>
	limit(ctx, `billing:${organizationId}`, BILLING_LIMITS.hostedPages);

/** A locale whose pages have the billing page: the address Stripe sends back to. */
const locale = z.enum(LOCALES).refine((value) => billingOffered(value));

/**
 * Paid services of a practice (FEATURE_BILLING, docs/billing.md). Cards, addresses and invoices
 * stay on Stripe's pages: these procedures only give their address.
 */
export const billingRouter = createTRPCRouter({
	overview: ownerProcedure.query(({ ctx }) =>
		billingOverview(ctx.db(), ctx.runtime, {
			organizationId: ctx.organizationId,
			nowMs: nowOf(ctx),
		}),
	),

	/** Back from Stripe's pages: reads the subscription again before the page is drawn. */
	refresh: ownerProcedure.mutation(({ ctx }) =>
		billingCall(async () => {
			await limitStripeCalls(ctx, ctx.organizationId);
			await refreshBilling(ctx.db(), ctx.runtime, ctx.organizationId);
			return { ok: true as const };
		}),
	),

	setCap: ownerProcedure
		.input(z.object({ capCents: spendingCapSchema }))
		.mutation(({ ctx, input }) =>
			billingCall(async () => {
				await setSpendingCap(ctx.db(), {
					organizationId: ctx.organizationId,
					capCents: input.capCents,
				});
				return { ok: true as const };
			}),
		),

	checkout: ownerProcedure
		.input(z.object({ planKey: z.string().max(40), locale }))
		.mutation(({ ctx, input }) =>
			billingCall(async () => {
				await limitStripeCalls(ctx, ctx.organizationId);
				return {
					url: await startCheckout(ctx.db(), ctx.runtime, {
						organizationId: ctx.organizationId,
						planKey: input.planKey,
						locale: input.locale,
					}),
				};
			}),
		),

	portal: ownerProcedure.input(z.object({ locale })).mutation(({ ctx, input }) =>
		billingCall(async () => {
			await limitStripeCalls(ctx, ctx.organizationId);
			return {
				url: await openPortal(ctx.db(), ctx.runtime, {
					organizationId: ctx.organizationId,
					locale: input.locale,
				}),
			};
		}),
	),
});
