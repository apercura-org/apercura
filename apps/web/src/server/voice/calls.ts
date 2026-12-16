import "server-only";
import { randomUUID } from "node:crypto";
import {
	type CallContext,
	type CallDirective,
	type CallOutcome,
	type CallState,
	hearCaller,
	isTalking,
	newCall,
	openCall,
	storedTurns,
	VOICE_LIMITS,
	type VoiceLanguage,
	type VoicePermissions,
	type VoiceTurn,
	voiceInstructions,
} from "@apercura/core/voice";
import type { Database } from "@apercura/db";
import { voiceCalls } from "@apercura/db/schema";
import { describeError } from "@apercura/monitoring";
import { and, count, eq, gt, isNull, lt, or } from "drizzle-orm";
import { localDayLabel, localToday } from "~/lib/slot-format";
import type { BookingRuntime } from "~/server/booking/runtime";
import {
	ensureOrganizationKey,
	normalizePatientPhone,
	openLiveCall,
	sealVoice,
} from "~/server/phi";
import { type Assistant, findAssistant } from "./assistant";
import { voiceBilling } from "./billing";
import { releaseByPhone } from "./booking";
import { VOICE_SERVER_LIMITS, voiceProvider } from "./config";
import { VoiceError } from "./errors";
import { finishCall } from "./finish";
import { voiceSentences } from "./sentences";
import { callTools } from "./tools";

/*
 * A call, from its first sentence to its erasure. The worker is the only one who knows that a
 * phone rang; everything else is here, so that a worker that restarts loses nothing: each turn
 * has a number, is answered once, and gets the same words when it is sent again.
 */

type VoiceCallRow = typeof voiceCalls.$inferSelect;

/** What the worker does next: speak, then listen, transfer or hang up. */
export interface CallReply {
	callId: string;
	/** The turn just answered (0: the opening). The next one is this number plus one. */
	turn: number;
	say: string;
	directive: CallDirective;
	/** Where to transfer (E.164), with the `transfer` directive only. */
	transferTo: string | null;
}

const permissionsOf = ({ settings, agendaOpen }: Assistant): VoicePermissions => ({
	book: settings.mayBook && agendaOpen,
	cancel: settings.mayCancel,
	message: settings.mayTakeMessages,
	homeVisit: settings.mayTakeHomeVisits,
	transfer: settings.transferNumber !== null,
});

/** The reading limits of the booking services count per visitor: here, per call. */
const runtimeOf = (rt: BookingRuntime, callId: string): BookingRuntime => ({
	...rt,
	clientKey: (scope) => `${scope}:voice:${callId}`,
});

const sentencesOf = (assistant: Assistant, call: Pick<VoiceCallRow, "language" | "keepDays">) =>
	voiceSentences({
		language: call.language as VoiceLanguage,
		practiceName: assistant.spokenName,
		timeZone: assistant.timeZone,
		keptDays: call.keepDays,
	});

const directiveOf = (state: CallState): CallDirective =>
	state.step === "transfer" ? "transfer" : state.step === "ended" ? "hang_up" : "listen";

function replyOf(call: VoiceCallRow, assistant: Assistant, say: string, state: CallState) {
	const directive = directiveOf(state);
	return {
		callId: call.id,
		turn: call.lastTurn,
		say,
		directive,
		transferTo: directive === "transfer" ? assistant.settings.transferNumber : null,
	} satisfies CallReply;
}

async function begin(
	rt: BookingRuntime,
	assistant: Assistant,
	input: { providerCallId: string | null; caller: string | null; simulated: boolean },
): Promise<CallReply> {
	const { organizationId, settings } = assistant;
	const { db } = rt;
	const id = randomUUID();
	const language = settings.language;
	const keepDays = settings.keepTranscripts && !input.simulated ? settings.transcriptDays : null;
	const opened = openCall(newCall(), sentencesOf(assistant, { language, keepDays }));
	await ensureOrganizationKey(db, organizationId);
	const seal = <Value extends string | null>(
		column: "caller_enc" | "conversation_enc" | "last_reply_enc",
		value: Value,
	) => sealVoice(db, organizationId, { table: "voice_calls", column, id }, value);
	const nowMs = rt.nowMs();
	const values = {
		id,
		organizationId,
		providerCallId: input.providerCallId,
		simulated: input.simulated,
		language,
		keepDays,
		state: opened.state,
		startedAt: new Date(nowMs),
		callerEnc: await seal("caller_enc", input.caller),
		conversationEnc: await seal("conversation_enc", JSON.stringify(opened.turns)),
		lastReplyEnc: await seal("last_reply_enc", opened.say),
	};
	// The call and its first minute together: neither is ever there without the other.
	const { call, refused } = await db.transaction(async (tx) => {
		const [row] = await tx.insert(voiceCalls).values(values).onConflictDoNothing().returning();
		if (!row || row.simulated || (await voiceBilling.recordMinutes(tx, row, nowMs))) {
			return { call: row, refused: false };
		}
		// Taken back by hand: a rollback would lose the notice that the cap was reached.
		await tx.delete(voiceCalls).where(eq(voiceCalls.id, id));
		return { call: undefined, refused: true };
	});
	if (refused) throw new VoiceError("NOT_ALLOWED");
	// The same call started twice at once: the other request won, and says the same sentence.
	if (!call) return started(rt, assistant, input.providerCallId ?? "");
	return replyOf(call, assistant, opened.say, opened.state);
}

/** The answer to a call started again: the last thing said, which is the opening at first. */
async function started(
	rt: BookingRuntime,
	assistant: Assistant,
	providerCallId: string,
): Promise<CallReply> {
	const [call] = await rt.db
		.select()
		.from(voiceCalls)
		.where(
			and(
				eq(voiceCalls.organizationId, assistant.organizationId),
				eq(voiceCalls.providerCallId, providerCallId),
			),
		)
		.limit(1);
	if (!call) throw new VoiceError("NOT_FOUND");
	if (call.status !== "live") throw new VoiceError("CALL_ENDED");
	const { lastReply } = await openLiveCall(rt.db, call);
	return replyOf(call, assistant, lastReply ?? "", call.state as CallState);
}

/** Opens a call on a practice's line. The same `providerCallId` gives the same call. */
export async function startCall(
	rt: BookingRuntime,
	input: { lineId: string; providerCallId: string; caller: string | null },
): Promise<CallReply> {
	const assistant = await findAssistant(rt.db, { lineId: input.lineId });
	if (!assistant.settings.enabled) throw new VoiceError("NOT_FOUND");
	const { organizationId } = assistant;
	const [known] = await rt.db
		.select({ id: voiceCalls.id })
		.from(voiceCalls)
		.where(
			and(
				eq(voiceCalls.organizationId, organizationId),
				eq(voiceCalls.providerCallId, input.providerCallId),
			),
		)
		.limit(1);
	if (known) return started(rt, assistant, input.providerCallId);
	if (!voiceProvider()) throw new VoiceError("NOT_CONFIGURED");
	const [live] = await rt.db
		.select({ n: count() })
		.from(voiceCalls)
		.where(
			and(
				eq(voiceCalls.organizationId, organizationId),
				eq(voiceCalls.status, "live"),
				eq(voiceCalls.simulated, false),
				gt(voiceCalls.startedAt, new Date(rt.nowMs() - VOICE_LIMITS.durationMs)),
			),
		);
	if ((live?.n ?? 0) >= VOICE_SERVER_LIMITS.liveCalls) throw new VoiceError("TOO_MANY_CALLS");
	return begin(rt, assistant, {
		providerCallId: input.providerCallId,
		// A hidden number comes as nothing, or as a word ("anonymous").
		caller: input.caller === null ? null : normalizePatientPhone(input.caller),
		simulated: false,
	});
}

/** A try of the practice: the same engine on the settings as they are saved, and no effect. */
export async function startSimulation(
	rt: BookingRuntime,
	organizationId: string,
): Promise<CallReply> {
	const assistant = await findAssistant(rt.db, { organizationId });
	if (!voiceProvider()) throw new VoiceError("NOT_CONFIGURED");
	return begin(rt, assistant, { providerCallId: null, caller: null, simulated: true });
}

/** Which calls a request may name: the worker's are real, a practice's are its own tries. */
export type CallKey = { callId: string; simulationOf: string | null };

const callIs = ({ callId, simulationOf }: CallKey) =>
	and(
		eq(voiceCalls.id, callId),
		eq(voiceCalls.simulated, simulationOf !== null),
		simulationOf === null ? undefined : eq(voiceCalls.organizationId, simulationOf),
	);

async function findCall(db: Database, key: CallKey): Promise<VoiceCallRow> {
	const [call] = await db.select().from(voiceCalls).where(callIs(key)).limit(1);
	if (!call) throw new VoiceError("NOT_FOUND");
	return call;
}

/**
 * Answers what the caller just said. `turn` counts from 1. The turn already answered gets its
 * answer again; a turn being answered is refused until it is, or until its lease lapsed.
 */
export async function hearTurn(
	rt: BookingRuntime,
	key: CallKey,
	input: { turn: number; text: string },
): Promise<CallReply> {
	const { db } = rt;
	const now = new Date(rt.nowMs());
	const leaseToken = randomUUID();
	const [call] = await db
		.update(voiceCalls)
		.set({ leaseToken, leaseUntil: new Date(now.getTime() + VOICE_SERVER_LIMITS.turnLeaseMs) })
		.where(
			and(
				callIs(key),
				eq(voiceCalls.status, "live"),
				eq(voiceCalls.lastTurn, input.turn - 1),
				or(isNull(voiceCalls.leaseUntil), lt(voiceCalls.leaseUntil, now)),
			),
		)
		.returning();
	if (!call) return unanswered(rt, key, input.turn);

	const mine = and(
		eq(voiceCalls.id, call.id),
		eq(voiceCalls.status, "live"),
		eq(voiceCalls.leaseToken, leaseToken),
	);
	try {
		const before = call.state as CallState;
		if (!isTalking(before)) throw new VoiceError("CALL_ENDED");
		const assistant = await findAssistant(db, { organizationId: call.organizationId });
		const provider = voiceProvider();
		if (!provider) throw new VoiceError("NOT_CONFIGURED");
		const { caller, conversation } = await openLiveCall(db, call);
		const permissions = permissionsOf(assistant);
		const sentences = sentencesOf(assistant, call);
		const scope = {
			callId: call.id,
			organizationId: call.organizationId,
			practitionerId: assistant.practitionerId,
		};
		const callRt = runtimeOf(rt, call.id);
		const language = call.language as VoiceLanguage;
		const day = localToday(assistant.timeZone, call.startedAt.getTime());
		const context: CallContext = {
			provider,
			tools: callTools({
				rt: callRt,
				scope,
				slug: assistant.slug,
				language,
				sentences,
				caller,
				mayCancel: permissions.cancel,
				simulated: call.simulated,
			}),
			script: sentences,
			instructions: voiceInstructions({
				practiceName: assistant.spokenName,
				language,
				today: `${day} (${localDayLabel(day, "en", "long")})`,
				permissions,
			}),
			permissions,
			// Committed by itself, before the model is asked, even when it says no.
			mayGoOn: call.simulated
				? undefined
				: () => db.transaction((tx) => voiceBilling.recordMinutes(tx, call, rt.nowMs())),
			startedAtMs: call.startedAt.getTime(),
			now: rt.nowMs,
			// The name of the error and where it happened: its message can quote the call.
			onFailure: (error) => console.error(`Voice call turn failed: ${describeError(error)}`),
		};
		const result = await hearCaller(
			context,
			{ state: before, turns: JSON.parse(conversation ?? "[]") as VoiceTurn[] },
			input.text,
		);
		const seal = (column: "conversation_enc" | "last_reply_enc", value: string) =>
			sealVoice(db, call.organizationId, { table: "voice_calls", column, id: call.id }, value);
		const [updated] = await db
			.update(voiceCalls)
			.set({
				state: result.state,
				tokens: result.state.tokens,
				emergency: result.state.emergency,
				transferred: result.state.transferred,
				conversationEnc: await seal("conversation_enc", JSON.stringify(storedTurns(result.turns))),
				lastTurn: input.turn,
				lastReplyEnc: await seal("last_reply_enc", result.say),
				leaseToken: null,
				leaseUntil: null,
			})
			.where(mine)
			.returning();
		// Nobody is left to say yes to a held time, or the worker hung up meanwhile.
		if (!call.simulated && (!updated || !isTalking(result.state))) {
			await releaseByPhone(callRt, scope);
		}
		if (!updated) throw new VoiceError("CALL_ENDED");
		return replyOf(updated, assistant, result.say, result.state);
	} catch (error) {
		await db.update(voiceCalls).set({ leaseToken: null, leaseUntil: null }).where(mine);
		throw error;
	}
}

/** Why a turn was not taken, or the answer it already had. */
async function unanswered(rt: BookingRuntime, key: CallKey, turn: number): Promise<CallReply> {
	const call = await findCall(rt.db, key);
	if (call.status !== "live") throw new VoiceError("CALL_ENDED");
	if (turn === call.lastTurn) {
		const assistant = await findAssistant(rt.db, { organizationId: call.organizationId });
		const { lastReply } = await openLiveCall(rt.db, call);
		return replyOf(call, assistant, lastReply ?? "", call.state as CallState);
	}
	throw new VoiceError(turn === call.lastTurn + 1 ? "TURN_RUNNING" : "TURN_OUT_OF_ORDER");
}

/** The caller hung up, or the worker did after the last sentence. */
export async function endCall(rt: BookingRuntime, key: CallKey): Promise<{ outcome: CallOutcome }> {
	const call = await findCall(rt.db, key);
	const finished = await finishCall(rt.db, call.id, rt.nowMs());
	if (!finished) throw new VoiceError("NOT_FOUND");
	const { held } = call.state as CallState;
	if (held && call.status === "live" && !call.simulated) {
		const { organizationId } = call;
		const { practitionerId } = await findAssistant(rt.db, { organizationId });
		await releaseByPhone(rt, { callId: call.id, organizationId, practitionerId });
	}
	return finished;
}
