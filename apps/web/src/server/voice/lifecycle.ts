import "server-only";
import type { Database } from "@apercura/db";
import { voiceAssistants, voiceCalls, voiceMessages } from "@apercura/db/schema";
import { and, eq, inArray, isNotNull, lte, or } from "drizzle-orm";
import type { Executor, Transaction } from "~/server/db-executor";
import { VOICE_RETENTION } from "./config";
import { finishLostCalls } from "./finish";

/*
 * What happens to the assistant's data with time, and when a practice closes. None of it reads
 * FEATURE_VOICE_ASSISTANT: switching the feature off never leaves what a caller said behind.
 */

/**
 * The `voice` job: calls nobody ended are ended, then transcripts, messages and calls past their
 * time are erased.
 */
export async function runVoiceJob(db: Database, nowMs: number) {
	const past = (ms: number) => new Date(nowMs - ms);
	const ended = await finishLostCalls(db, nowMs);
	const transcripts = await db
		.update(voiceCalls)
		.set({ conversationEnc: null, transcriptUntil: null })
		.where(
			and(isNotNull(voiceCalls.transcriptUntil), lte(voiceCalls.transcriptUntil, new Date(nowMs))),
		)
		.returning({ id: voiceCalls.id });
	const messages = await db
		.delete(voiceMessages)
		.where(
			or(
				lte(voiceMessages.createdAt, past(VOICE_RETENTION.messageMs)),
				lte(voiceMessages.handledAt, past(VOICE_RETENTION.handledMessageMs)),
			),
		)
		.returning({ id: voiceMessages.id });
	const calls = await db
		.delete(voiceCalls)
		.where(
			and(eq(voiceCalls.status, "ended"), lte(voiceCalls.startedAt, past(VOICE_RETENTION.callMs))),
		)
		.returning({ id: voiceCalls.id });
	return {
		ended,
		transcripts: transcripts.length,
		messages: messages.length,
		calls: calls.length,
	};
}

/** A practice closes: its line answers no more. Its data goes with its booking data. */
export async function silenceAssistant(tx: Transaction, organizationId: string, nowMs: number) {
	await tx
		.update(voiceAssistants)
		.set({ enabled: false, updatedAt: new Date(nowMs) })
		.where(eq(voiceAssistants.organizationId, organizationId));
}

/**
 * The assistants of an account's own practices, for its export: their settings. Messages and
 * transcripts are their patients' data, under the practice's responsibility, not the account's;
 * the line's identifier stays out, as the other ones that reach a practice from outside.
 */
export async function exportAssistants(db: Executor, organizationIds: readonly string[]) {
	if (organizationIds.length === 0) return [];
	return db
		.select({
			enabled: voiceAssistants.enabled,
			practiceName: voiceAssistants.practiceName,
			language: voiceAssistants.language,
			mayBook: voiceAssistants.mayBook,
			mayCancel: voiceAssistants.mayCancel,
			mayTakeMessages: voiceAssistants.mayTakeMessages,
			mayTakeHomeVisits: voiceAssistants.mayTakeHomeVisits,
			transferNumber: voiceAssistants.transferNumber,
			keepTranscripts: voiceAssistants.keepTranscripts,
			transcriptDays: voiceAssistants.transcriptDays,
			createdAt: voiceAssistants.createdAt,
			updatedAt: voiceAssistants.updatedAt,
		})
		.from(voiceAssistants)
		.where(inArray(voiceAssistants.organizationId, [...organizationIds]));
}
