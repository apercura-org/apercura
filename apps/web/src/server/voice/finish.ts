import "server-only";
import {
	advance,
	type CallOutcome,
	type CallState,
	outcomeOf,
	type VoiceTurn,
} from "@apercura/core/voice";
import type { Database } from "@apercura/db";
import { voiceAssistants, voiceCalls } from "@apercura/db/schema";
import { and, eq, lt } from "drizzle-orm";
import { openLiveCall, sealVoice } from "~/server/phi";
import { voiceBilling } from "./billing";
import { VOICE_RETENTION } from "./config";

/*
 * The end of a call and what it leaves. Apart from `calls.ts`, whose tools read the directory's
 * pages, so that the scheduled jobs load none of that.
 */

const DAY_MS = 86_400_000;

/** One line of a kept transcript. What the tools answered is not part of it. */
export interface TranscriptLine {
	who: "caller" | "assistant";
	text: string;
}

const transcriptOf = (turns: readonly VoiceTurn[]): TranscriptLine[] =>
	turns.flatMap((turn): TranscriptLine[] => {
		if (turn.role === "caller") return [{ who: "caller", text: turn.text }];
		// Text beside a tool call was never spoken.
		return turn.role === "assistant" && !turn.calls ? [{ who: "assistant", text: turn.text }] : [];
	});

/**
 * Ends a call: its outcome is set, the caller's number and the conversation are erased, unless the
 * practice keeps transcripts and the caller was told so at the start. A try of the simulator
 * leaves nothing at all. Idempotent; null when there is no such call.
 */
export async function finishCall(
	db: Database,
	callId: string,
	nowMs: number,
): Promise<{ outcome: CallOutcome } | null> {
	return db.transaction(async (tx) => {
		const [call] = await tx
			.select()
			.from(voiceCalls)
			.where(eq(voiceCalls.id, callId))
			.for("update")
			.limit(1);
		if (!call) return null;
		if (call.status !== "live") return { outcome: call.outcome as CallOutcome };
		const before = call.state as CallState;
		const state = advance(before, { type: "ended" }) ?? before;
		const outcome = outcomeOf(state);
		if (call.simulated) {
			await tx.delete(voiceCalls).where(eq(voiceCalls.id, callId));
			return { outcome };
		}
		const [assistant] = await tx
			.select({ keepTranscripts: voiceAssistants.keepTranscripts })
			.from(voiceAssistants)
			.where(eq(voiceAssistants.organizationId, call.organizationId))
			.limit(1);
		const days = assistant?.keepTranscripts ? call.keepDays : null;
		const { conversation } = days === null ? { conversation: null } : await openLiveCall(tx, call);
		const kept =
			days === null || conversation === null
				? { transcript: null, until: null }
				: {
						transcript: JSON.stringify(transcriptOf(JSON.parse(conversation) as VoiceTurn[])),
						until: new Date(nowMs + days * DAY_MS),
					};
		await tx
			.update(voiceCalls)
			.set({
				status: "ended",
				state,
				outcome,
				endedAt: new Date(nowMs),
				callerEnc: null,
				lastReplyEnc: null,
				conversationEnc: await sealVoice(
					tx,
					call.organizationId,
					{ table: "voice_calls", column: "conversation_enc", id: callId },
					kept.transcript,
				),
				transcriptUntil: kept.until,
				leaseToken: null,
				leaseUntil: null,
			})
			.where(eq(voiceCalls.id, callId));
		// The minutes begun since the last turn. Once transferred, the assistant no longer speaks: its
		// minutes were recorded before it said so, and the worker may tell the end much later.
		if (!before.transferred) await voiceBilling.recordMinutes(tx, call, nowMs);
		return { outcome };
	});
}

/**
 * Ends the calls whose worker never did, a crashed one for example. Each turn recorded its minutes,
 * and a call this old records no more (`recordMinutes`): it is billed up to its last turn, not for
 * the time it stayed open.
 */
export async function finishLostCalls(db: Database, nowMs: number): Promise<number> {
	const lost = await db
		.select({ id: voiceCalls.id })
		.from(voiceCalls)
		.where(
			and(
				eq(voiceCalls.status, "live"),
				lt(voiceCalls.startedAt, new Date(nowMs - VOICE_RETENTION.liveCallMs)),
			),
		)
		.orderBy(voiceCalls.startedAt)
		.limit(200);
	for (const { id } of lost) await finishCall(db, id, nowMs);
	return lost.length;
}
