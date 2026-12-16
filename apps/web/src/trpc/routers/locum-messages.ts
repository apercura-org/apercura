import { z } from "zod";
import { conversationMessageSchema } from "~/lib/locum-schema";
import { LOCUM_LIMITS } from "~/server/locum/config";
import { locumTrpc } from "~/server/locum/errors";
import {
	CONVERSATION_LINKS,
	closeConversation,
	conversation,
	conversations,
	deleteMessage,
	markConversationRead,
	openConversation,
	reportConversation,
	sendMessage,
} from "~/server/locum/messages";
import { createTRPCRouter } from "../init";
import { limit, nowOf, personProcedure, practiceProcedure } from "../locum-procedures";

const conversationId = z.object({ conversationId: z.uuid() });
const text = conversationMessageSchema;
const cursor = z
	.object({
		at: z
			.string()
			.max(40)
			.regex(/^[\d :.+-]+$/),
		id: z.uuid(),
	})
	.nullish();

/**
 * Messages between a practice and a locum. Both sides use the same procedures: the service reads
 * which one the caller is on from the conversation itself, the locum's account or a member whose
 * role writes for the practice, and answers NOT_FOUND to anyone else.
 */
export const locumMessagesRouter = createTRPCRouter({
	/** The caller's conversations as a locum. */
	mine: personProcedure.input(z.object({ cursor })).query(({ ctx, input }) =>
		locumTrpc(() =>
			conversations(ctx.db(), {
				userId: ctx.user.id,
				organizationId: null,
				cursor: input.cursor ?? null,
			}),
		),
	),

	ofPractice: practiceProcedure("write")
		.input(z.object({ cursor }))
		.query(({ ctx, input }) =>
			conversations(ctx.db(), {
				userId: ctx.user.id,
				organizationId: ctx.organizationId,
				cursor: input.cursor ?? null,
			}),
		),

	/** From something the two sides share, never from a person's id. */
	open: personProcedure
		.input(z.object({ link: z.enum(CONVERSATION_LINKS), id: z.uuid() }))
		.mutation(({ ctx, input }) =>
			locumTrpc(() => openConversation(ctx.db(), { userId: ctx.user.id, ...input })),
		),

	get: personProcedure
		.input(conversationId.extend({ cursor: z.number().int().positive().nullish() }))
		.query(({ ctx, input }) =>
			locumTrpc(() =>
				conversation(ctx.db(), {
					userId: ctx.user.id,
					conversationId: input.conversationId,
					cursor: input.cursor ?? null,
				}),
			),
		),

	send: personProcedure.input(conversationId.extend({ text })).mutation(async ({ ctx, input }) => {
		await limit(ctx, `locum-message:${ctx.user.id}`, LOCUM_LIMITS.messagesPerUser);
		return locumTrpc(() =>
			sendMessage(ctx.db(), { userId: ctx.user.id, ...input, nowMs: nowOf(ctx) }),
		);
	}),

	remove: personProcedure
		.input(z.object({ messageId: z.uuid() }))
		.mutation(({ ctx, input }) =>
			locumTrpc(() =>
				deleteMessage(ctx.db(), { userId: ctx.user.id, ...input, nowMs: nowOf(ctx) }),
			),
		),

	read: personProcedure
		.input(conversationId.extend({ upTo: z.number().int().positive() }))
		.mutation(({ ctx, input }) =>
			locumTrpc(() => markConversationRead(ctx.db(), { userId: ctx.user.id, ...input })),
		),

	close: personProcedure
		.input(conversationId)
		.mutation(({ ctx, input }) =>
			locumTrpc(() => closeConversation(ctx.db(), { userId: ctx.user.id, ...input })),
		),

	/** To the administrators, with the caller's address so that they can answer. */
	report: personProcedure
		.input(conversationId.extend({ text }))
		.mutation(async ({ ctx, input }) => {
			await limit(ctx, `locum-report:${ctx.user.id}`, LOCUM_LIMITS.reportsPerUser);
			await locumTrpc(() =>
				reportConversation(ctx.db(), {
					userId: ctx.user.id,
					contact: ctx.user.email,
					...input,
				}),
			);
		}),
});
