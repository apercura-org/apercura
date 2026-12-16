import { hasMarkup, normalizePlainText } from "@apercura/core";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { LOCALES } from "~/i18n/locales";
import { createProofChallenge, verifyProof } from "~/server/booking/proof";
import {
	API_SCOPES,
	PRO_API_LIMITS,
	proApiAdminEnabled,
	proApiPageEnabled,
} from "~/server/pro-api/config";
import { createApiKey, listApiKeys, revokeApiKey } from "~/server/pro-api/keys";
import { addOptout, checkOptouts, OptoutError, optoutCounts } from "~/server/pro-api/optouts";
import {
	API_REQUEST_STATUSES,
	apiRequestCounts,
	apiRequestQueue,
	readApiRequest,
	setApiRequestStatus,
	submitApiRequest,
} from "~/server/pro-api/requests";
import { clientRateLimitKey } from "~/server/rate-limit";
import { assertSameOrigin } from "../booking-runtime";
import type { Context } from "../init";
import { createTRPCRouter, platformAdminProcedure, publicProcedure } from "../init";
import { nowOf } from "../locum-procedures";
import { PUBLIC_FORM_LIMIT } from "./gdpr";

/** Proof-of-work challenges per client and hour, for both forms. */
const CHALLENGE_LIMIT = { max: 20, windowSeconds: 60 * 60 };

const DAY_MS = 86_400_000;

const plain = (max: number, min: number) =>
	z
		.string()
		.max(max * 2)
		.transform((value) => normalizePlainText(value, { multiline: max > 200 }))
		.refine((value) => value.length >= min, { message: "TOO_SHORT" })
		.refine((value) => value.length <= max, { message: "TOO_LONG" })
		.refine((value) => !hasMarkup(value), { message: "MARKUP" });

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));

/** What both public forms send besides their own fields. */
const formGuards = {
	altcha: z.string().min(16).max(8192),
	/** Honeypot: hidden from people, filled by naive bots. */
	website: z.string().max(0).optional(),
};

/** An objection: an e-mail address, a phone number, a page, at least one of them. */
const optoutFields = {
	email: email.nullable(),
	phone: z.string().trim().max(32).nullable(),
	page: z.string().trim().max(300).nullable(),
};

const notFound = () => new TRPCError({ code: "NOT_FOUND", message: "PRO_API_DISABLED" });

const formProcedure = publicProcedure.use(({ next }) => {
	if (!proApiPageEnabled()) throw notFound();
	return next();
});

const adminProcedure = platformAdminProcedure.use(({ next }) => {
	if (!proApiAdminEnabled()) throw notFound();
	return next();
});

/** One public form sent: the same origin, the client's budget, then the proof of work. */
async function assertForm(ctx: Context, scope: string, altcha: string) {
	assertSameOrigin(ctx.headers);
	if (!(await ctx.rateLimit(clientRateLimitKey(scope, ctx.headers), PUBLIC_FORM_LIMIT))) {
		throw new TRPCError({ code: "TOO_MANY_REQUESTS" });
	}
	if (!(await verifyProof({ rateLimit: ctx.rateLimit }, altcha))) {
		throw new TRPCError({ code: "BAD_REQUEST", message: "PROOF" });
	}
}

async function optout<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if (!(error instanceof OptoutError)) throw error;
		throw new TRPCError({ code: "BAD_REQUEST", message: error.code, cause: error });
	}
}

/**
 * The API for professionals' software (docs/pro-api.md), as its people use it: the form to ask for
 * access, the form to object to commercial contact, and the administrators' screens. The API
 * itself is `/api/v1`, not tRPC.
 */
export const proApiRouter = createTRPCRouter({
	/** A signed ALTCHA challenge for either form (self-hosted, no third-party request). */
	challenge: formProcedure.query(async ({ ctx }) => {
		const key = clientRateLimitKey("pro-api-challenge", ctx.headers);
		if (!(await ctx.rateLimit(key, CHALLENGE_LIMIT))) {
			throw new TRPCError({ code: "TOO_MANY_REQUESTS" });
		}
		return createProofChallenge();
	}),

	request: formProcedure
		.input(
			z.object({
				organization: plain(160, 2),
				role: plain(120, 2),
				need: plain(2000, 10),
				volume: plain(200, 1),
				email,
				locale: z.enum(LOCALES).default("fr"),
				...formGuards,
			}),
		)
		.mutation(async ({ ctx, input }) => {
			await assertForm(ctx, "pro-api-request", input.altcha);
			await submitApiRequest(ctx.db(), {
				organization: input.organization,
				role: input.role,
				need: input.need,
				volume: input.volume,
				email: input.email,
				locale: input.locale,
			});
			return { ok: true as const };
		}),

	optOut: formProcedure
		.input(z.object({ ...optoutFields, ...formGuards }))
		.mutation(async ({ ctx, input }) => {
			await assertForm(ctx, "contact-optout", input.altcha);
			await optout(() =>
				addOptout(ctx.db(), { email: input.email, phone: input.phone, page: input.page }, null),
			);
			return { ok: true as const };
		}),

	admin: createTRPCRouter({
		requests: adminProcedure
			.input(z.object({ status: z.enum(API_REQUEST_STATUSES).default("new") }))
			.query(async ({ ctx, input }) => ({
				items: await apiRequestQueue(ctx.db(), input.status),
				counts: await apiRequestCounts(ctx.db()),
			})),

		/** Decrypts one request (audited). */
		readRequest: adminProcedure
			.input(z.object({ id: z.uuid() }))
			.mutation(async ({ ctx, input }) => {
				const request = await readApiRequest(ctx.db(), {
					id: input.id,
					adminId: ctx.user.id,
					headers: ctx.headers,
				});
				if (!request) throw new TRPCError({ code: "NOT_FOUND", message: "NOT_FOUND" });
				return request;
			}),

		setRequestStatus: adminProcedure
			.input(z.object({ id: z.uuid(), status: z.enum(API_REQUEST_STATUSES) }))
			.mutation(async ({ ctx, input }) => {
				const moved = await setApiRequestStatus(ctx.db(), {
					id: input.id,
					adminId: ctx.user.id,
					status: input.status,
					headers: ctx.headers,
				});
				if (!moved) throw new TRPCError({ code: "NOT_FOUND", message: "NOT_FOUND" });
				return { ok: true as const };
			}),

		keys: adminProcedure.query(({ ctx }) => listApiKeys(ctx.db(), nowOf(ctx))),

		/** The answer carries the key, once: it can never be read again. */
		createKey: adminProcedure
			.input(
				z.object({
					organizationName: plain(160, 2),
					scopes: z.array(z.enum(API_SCOPES)).min(1),
					quotaPerMinute: z.number().int().min(1).max(6_000),
					quotaPerDay: z.number().int().min(1).max(1_000_000),
					/** Days from now: a key always ends. */
					validDays: z.number().int().min(1).max(730),
				}),
			)
			.mutation(({ ctx, input }) =>
				createApiKey(ctx.db(), {
					organizationName: input.organizationName,
					scopes: input.scopes,
					quotaPerMinute: input.quotaPerMinute,
					quotaPerDay: input.quotaPerDay,
					expiresAt: new Date(nowOf(ctx) + input.validDays * DAY_MS),
					adminId: ctx.user.id,
					headers: ctx.headers,
				}),
			),

		revokeKey: adminProcedure.input(z.object({ id: z.uuid() })).mutation(async ({ ctx, input }) => {
			const revoked = await revokeApiKey(ctx.db(), {
				id: input.id,
				adminId: ctx.user.id,
				headers: ctx.headers,
			});
			if (!revoked) throw new TRPCError({ code: "NOT_FOUND", message: "NOT_FOUND" });
			return { ok: true as const };
		}),

		optouts: adminProcedure.query(({ ctx }) => optoutCounts(ctx.db())),

		addOptout: adminProcedure.input(z.object(optoutFields)).mutation(async ({ ctx, input }) => {
			await optout(() =>
				addOptout(ctx.db(), input, { adminId: ctx.user.id, headers: ctx.headers }),
			);
			return { ok: true as const };
		}),

		/** A mutation, so the pasted list travels in a body and never in an address or a log. */
		checkList: adminProcedure
			.input(
				z.object({
					list: z
						.string()
						.min(1)
						.max(1_000_000)
						.refine((list) => list.split(/\r\n|\r|\n/).length <= PRO_API_LIMITS.optoutLines, {
							message: "TOO_MANY_LINES",
						}),
				}),
			)
			.mutation(({ ctx, input }) =>
				checkOptouts(ctx.db(), input.list, { adminId: ctx.user.id, headers: ctx.headers }),
			),
	}),
});
