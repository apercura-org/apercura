import { VOICE_LANGUAGES } from "@apercura/core/voice";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import type { Permissions } from "~/server/auth/access";
import { findAssistant, saveAssistant } from "~/server/voice/assistant";
import { voiceBilling } from "~/server/voice/billing";
import { endCall, hearTurn, startSimulation } from "~/server/voice/calls";
import { VOICE_SERVER_LIMITS, voiceProvider, workerSecret } from "~/server/voice/config";
import { voiceAssistantEnabled } from "~/server/voice/enabled";
import { asVoiceTrpc } from "~/server/voice/errors";
import { callTranscript, listCalls, listMessages, setMessageHandled } from "~/server/voice/inbox";
import { voiceSentences } from "~/server/voice/sentences";
import { bookingRuntime } from "../booking-runtime";
import { type Context, createTRPCRouter, memberProcedure } from "../init";
import { limit, nowOf } from "../locum-procedures";

/** A member of the practice. After the access checks, so "off" tells nothing about anyone. */
const callsProcedure = (action: NonNullable<Permissions["calls"]>[number]) =>
	memberProcedure({ calls: [action] }).use(({ next }) => {
		if (!voiceAssistantEnabled()) {
			throw new TRPCError({ code: "NOT_FOUND", message: "VOICE_ASSISTANT_DISABLED" });
		}
		return next();
	});

const settings = z.object({
	enabled: z.boolean(),
	practiceName: z.string().trim().min(1).max(120).nullable(),
	language: z.enum(VOICE_LANGUAGES),
	mayBook: z.boolean(),
	mayCancel: z.boolean(),
	mayTakeMessages: z.boolean(),
	mayTakeHomeVisits: z.boolean(),
	transferNumber: z.string().trim().min(1).max(40).nullable(),
	keepTranscripts: z.boolean(),
	transcriptDays: z.number().int().min(1).max(30),
});

const audit = (ctx: Context & { organizationId: string; user: { id: string } }) => {
	const { requestId, ipHash } = bookingRuntime(ctx);
	return {
		organizationId: ctx.organizationId,
		actor: `user:${ctx.user.id}`,
		userId: ctx.user.id,
		purpose: "voice_calls",
		requestId,
		ipHash,
	};
};

const call = z.object({ callId: z.uuid() });

/**
 * The phone assistant (FEATURE_VOICE_ASSISTANT, docs/voice-assistant.md). What callers said is
 * patient data: each reading of a message or a transcript leaves a row in the access log. The
 * simulator runs the same engine as a call, and books nothing.
 */
export const voiceRouter = createTRPCRouter({
	settings: callsProcedure("manage").query(({ ctx }) =>
		asVoiceTrpc(async () => {
			const assistant = await findAssistant(ctx.db(), { organizationId: ctx.organizationId });
			const { language, keepTranscripts, transcriptDays } = assistant.settings;
			return {
				settings: assistant.settings,
				lineId: assistant.lineId,
				agendaOpen: assistant.agendaOpen,
				/** Word for word what a caller hears first, with the settings as they are saved. */
				opening: voiceSentences({
					language,
					practiceName: assistant.spokenName,
					timeZone: assistant.timeZone,
					keptDays: keepTranscripts ? transcriptDays : null,
				}).opening,
				/** Whether its calls would be answered now: a subscription, and room under its cap. */
				allowed: await voiceBilling.allowed(ctx.db(), ctx.organizationId, nowOf(ctx)),
				/** Whether this server has a model, and a telephony worker. */
				hasModel: voiceProvider() !== null,
				hasLine: workerSecret() !== null,
			};
		}),
	),

	save: callsProcedure("manage")
		.input(settings)
		.mutation(({ ctx, input: { organizationId: _named, ...input } }) =>
			asVoiceTrpc(() => saveAssistant(ctx.db(), ctx.organizationId, input, nowOf(ctx))),
		),

	calls: callsProcedure("read")
		.input(z.object({ cursor: z.date().nullish() }))
		.query(({ ctx, input }) => listCalls(ctx.db(), ctx.organizationId, input.cursor ?? null)),

	transcript: callsProcedure("read")
		.input(call)
		.query(({ ctx, input }) =>
			asVoiceTrpc(() => callTranscript(ctx.db(), audit(ctx), input.callId)),
		),

	messages: callsProcedure("read")
		.input(z.object({ handled: z.boolean() }))
		.query(({ ctx, input }) => listMessages(ctx.db(), audit(ctx), input.handled)),

	setMessageHandled: callsProcedure("write")
		.input(z.object({ messageId: z.uuid(), handled: z.boolean() }))
		.mutation(({ ctx, input }) =>
			asVoiceTrpc(() =>
				setMessageHandled(ctx.db(), {
					organizationId: ctx.organizationId,
					messageId: input.messageId,
					userId: ctx.user.id,
					handled: input.handled,
					nowMs: nowOf(ctx),
				}),
			),
		),

	simulation: createTRPCRouter({
		start: callsProcedure("manage").mutation(async ({ ctx }) => {
			await limit(
				ctx,
				`voice-simulation:${ctx.organizationId}`,
				VOICE_SERVER_LIMITS.simulationsPerPractice,
			);
			return asVoiceTrpc(() => startSimulation(bookingRuntime(ctx), ctx.organizationId));
		}),

		say: callsProcedure("manage")
			.input(
				call.extend({
					turn: z.number().int().min(1).max(1_000),
					text: z.string().trim().min(1).max(1_000),
				}),
			)
			.mutation(({ ctx, input }) =>
				asVoiceTrpc(() =>
					hearTurn(
						bookingRuntime(ctx),
						{ callId: input.callId, simulationOf: ctx.organizationId },
						{ turn: input.turn, text: input.text },
					),
				),
			),

		/** Erases the try. */
		end: callsProcedure("manage")
			.input(call)
			.mutation(({ ctx, input }) =>
				asVoiceTrpc(async () => {
					await endCall(bookingRuntime(ctx), {
						callId: input.callId,
						simulationOf: ctx.organizationId,
					});
				}),
			),
	}),
});
