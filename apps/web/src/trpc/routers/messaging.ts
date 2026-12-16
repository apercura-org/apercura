import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { conversationMessageSchema } from "~/lib/locum-schema";
import { searchTowns } from "~/server/locum/profile";
import { MESSAGING_LIMITS, messagingEnabled } from "~/server/messaging/config";
import {
	acceptRequest,
	declineRequest,
	deleteMessage,
	directConversation,
	markConversationRead,
	reachable,
	reportConversation,
	sendMessage,
	setBlocked,
	startConversation,
} from "~/server/messaging/conversations";
import { messagingTrpc } from "~/server/messaging/errors";
import { inbox } from "~/server/messaging/inbox";
import { openFromAnswer, openingContacts } from "~/server/messaging/opening-contacts";
import {
	messagingSettingsOf,
	requireStanding,
	saveMessagingSettings,
} from "~/server/messaging/people";
import { searchColleagues } from "~/server/messaging/search";
import { createTRPCRouter, mfaProcedure } from "../init";
import { limit, nowOf } from "../locum-procedures";

/** After the access checks, so a switched-off feature answers the same to everyone allowed. */
const personProcedure = mfaProcedure.use(({ next }) => {
	if (!messagingEnabled()) {
		throw new TRPCError({ code: "NOT_FOUND", message: "MESSAGING_DISABLED" });
	}
	return next();
});

const conversationId = z.object({ conversationId: z.uuid() });
const text = conversationMessageSchema;
const slug = z.string().min(1).max(200);

/**
 * Messages between health professionals (FEATURE_MESSAGING, docs/messaging.md). No procedure takes
 * or returns an account: a colleague is named by their public page, a conversation by its id, and
 * the service answers NOT_FOUND to anyone but its two people.
 */
export const messagingRouter = createTRPCRouter({
	/** The caller's conversations, those about replacements included. */
	inbox: personProcedure
		.input(
			z.object({
				cursor: z
					.object({
						request: z.boolean(),
						/** A moment as PostgreSQL prints it. */
						at: z
							.string()
							.max(40)
							.regex(/^[\d :.+-]+$/),
						id: z.uuid(),
					})
					.nullish(),
			}),
		)
		.query(({ ctx, input }) =>
			inbox(ctx.db(), { userId: ctx.user.id, cursor: input.cursor ?? null }),
		),

	/** Towns to narrow the search with: public names, no personal data. */
	towns: personProcedure
		.input(z.object({ q: z.string().trim().min(2).max(60) }))
		.query(({ ctx, input }) => searchTowns(ctx.db(), input.q)),

	search: personProcedure
		.input(
			z.object({
				q: z.string().trim().min(2).max(80),
				professionCode: z.string().max(10).nullable().default(null),
				placeId: z.number().int().positive().nullable().default(null),
			}),
		)
		.query(async ({ ctx, input }) => {
			await limit(ctx, `messaging-search:${ctx.user.id}`, MESSAGING_LIMITS.searchesPerUser);
			return messagingTrpc(() => searchColleagues(ctx.db(), { userId: ctx.user.id, ...input }));
		}),

	/** The colleague of a public page, and the conversation the caller already has with them. */
	colleague: personProcedure.input(z.object({ slug })).query(async ({ ctx, input }) => {
		await limit(ctx, `messaging-search:${ctx.user.id}`, MESSAGING_LIMITS.searchesPerUser);
		const { conversationId: existing, person } = await messagingTrpc(() =>
			reachable(ctx.db(), { userId: ctx.user.id, slug: input.slug }),
		);
		return { ...person, conversationId: existing };
	}),

	/** Writes to a colleague by their page. The first message asks, and waits for an answer. */
	start: personProcedure.input(z.object({ slug, text })).mutation(async ({ ctx, input }) => {
		const userId = ctx.user.id;
		await limit(ctx, `messaging-message:${userId}`, MESSAGING_LIMITS.messagesPerUser);
		const { conversationId: existing } = await messagingTrpc(() =>
			reachable(ctx.db(), { userId, slug: input.slug }),
		);
		if (!existing) {
			await limit(ctx, `messaging-request:${userId}`, MESSAGING_LIMITS.requestsPerUser);
		}
		return messagingTrpc(() =>
			startConversation(ctx.db(), { userId, ...input, nowMs: nowOf(ctx) }),
		);
	}),

	get: personProcedure
		.input(conversationId.extend({ cursor: z.number().int().positive().nullish() }))
		.query(({ ctx, input }) =>
			messagingTrpc(() =>
				directConversation(ctx.db(), {
					userId: ctx.user.id,
					conversationId: input.conversationId,
					cursor: input.cursor ?? null,
				}),
			),
		),

	send: personProcedure.input(conversationId.extend({ text })).mutation(async ({ ctx, input }) => {
		await limit(ctx, `messaging-message:${ctx.user.id}`, MESSAGING_LIMITS.messagesPerUser);
		return messagingTrpc(() =>
			sendMessage(ctx.db(), { userId: ctx.user.id, ...input, nowMs: nowOf(ctx) }),
		);
	}),

	remove: personProcedure
		.input(z.object({ messageId: z.uuid() }))
		.mutation(({ ctx, input }) =>
			messagingTrpc(() =>
				deleteMessage(ctx.db(), { userId: ctx.user.id, ...input, nowMs: nowOf(ctx) }),
			),
		),

	read: personProcedure
		.input(conversationId.extend({ upTo: z.number().int().positive() }))
		.mutation(({ ctx, input }) =>
			messagingTrpc(() => markConversationRead(ctx.db(), { userId: ctx.user.id, ...input })),
		),

	accept: personProcedure
		.input(conversationId)
		.mutation(({ ctx, input }) =>
			messagingTrpc(() =>
				acceptRequest(ctx.db(), { userId: ctx.user.id, ...input, nowMs: nowOf(ctx) }),
			),
		),

	decline: personProcedure
		.input(conversationId)
		.mutation(({ ctx, input }) =>
			messagingTrpc(() =>
				declineRequest(ctx.db(), { userId: ctx.user.id, ...input, nowMs: nowOf(ctx) }),
			),
		),

	block: personProcedure
		.input(conversationId)
		.mutation(({ ctx, input }) =>
			messagingTrpc(() => setBlocked(ctx.db(), { userId: ctx.user.id, ...input, blocked: true })),
		),

	/** Undoes the caller's own block; the other side's, if any, stays. */
	unblock: personProcedure
		.input(conversationId)
		.mutation(({ ctx, input }) =>
			messagingTrpc(() => setBlocked(ctx.db(), { userId: ctx.user.id, ...input, blocked: false })),
		),

	/** To the administrators, with the caller's address so that they can answer. */
	report: personProcedure
		.input(conversationId.extend({ text }))
		.mutation(async ({ ctx, input }) => {
			await limit(ctx, `messaging-report:${ctx.user.id}`, MESSAGING_LIMITS.reportsPerUser);
			await messagingTrpc(() =>
				reportConversation(ctx.db(), {
					userId: ctx.user.id,
					contact: ctx.user.email,
					...input,
				}),
			);
		}),

	settings: personProcedure.query(({ ctx }) =>
		messagingTrpc(async () => {
			await requireStanding(ctx.db(), ctx.user.id, "NOT_ELIGIBLE");
			return messagingSettingsOf(ctx.db(), ctx.user.id);
		}),
	),

	saveSettings: personProcedure
		.input(z.object({ acceptsRequests: z.boolean() }))
		.mutation(({ ctx, input }) =>
			messagingTrpc(() => saveMessagingSettings(ctx.db(), { userId: ctx.user.id, ...input })),
		),

	/** The accepted answers of an opening from which the caller may write to the other side. */
	openingContacts: personProcedure
		.input(z.object({ openingId: z.uuid() }))
		.query(({ ctx, input }) =>
			openingContacts(ctx.db(), {
				userId: ctx.user.id,
				openingId: input.openingId,
				nowMs: nowOf(ctx),
			}),
		),

	openFromAnswer: personProcedure
		.input(z.object({ answerId: z.uuid() }))
		.mutation(({ ctx, input }) =>
			messagingTrpc(() =>
				openFromAnswer(ctx.db(), { userId: ctx.user.id, ...input, nowMs: nowOf(ctx) }),
			),
		),
});
