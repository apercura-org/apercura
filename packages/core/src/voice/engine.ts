import type { AiAnswer, AiProvider, ToolCall, ToolResult, VoiceTurn } from "./conversation";
import { soundsLikeEmergency } from "./emergency";
import { inventedFigures, soundsLikeAdvice } from "./guard";
import { limitReached, VOICE_LIMITS } from "./limits";
import { advance, type CallEvent, type CallState, isTalking } from "./machine";
import {
	isVoiceTool,
	toolAllowed,
	toolsFor,
	type VoicePermissions,
	type VoiceToolName,
} from "./tools";

/*
 * One turn of a call: what the caller said goes in, what is spoken comes out. The same code serves
 * the telephone, the practice's simulator and the evaluation; they differ by their tools.
 *
 * The order matters. The emergency detector reads the caller's words before anything else, the
 * limits come next, then whether the practice may go on with the call (`mayGoOn`), and the model
 * last: no answer of the model is even asked for once one of the others has spoken. A turn has
 * `VOICE_LIMITS.turnMs` to be answered, whatever it takes to answer it; only what a tool has begun
 * to write is waited for. What matters most (the opening, an emergency, a time read back, a
 * confirmation and its code) is a fixed sentence, never one the model writes.
 */

/** The fixed sentences, in the language of the call. */
export interface VoiceScript {
	opening: string;
	emergency: string;
	/** A limit ends the call. */
	limit: string;
	/** The practice may no longer have its calls answered, and there is nobody to transfer to. */
	unavailable: string;
	/** The model's answer was refused by the guard. */
	cannotAnswer: string;
	/** Nothing was heard. */
	repeat: string;
	/** The model cannot be reached, and the call is transferred. */
	failedTransfer: string;
	/** The same without a number to transfer to. */
	failed: string;
	/** The model is slow, for the first time: the caller is asked to say it again. */
	late: string;
	/** Slow again: the caller is asked for a message, which the model has no part in. */
	dictate: string;
	/** That message was taken, and the call ends. */
	dictated: string;
	/** Stands for the caller's name on that message: the name is in what they said. */
	dictatedBy: string;
	transferring: string;
	goodbye: string;
}

/** Every sentence the server speaks itself: what the tools did is said in these words too. */
export interface VoiceSentences extends VoiceScript {
	readBack(time: { type: string; place: string; startsAt: string; patient: string }): string;
	/** `code` cancels the appointment later; null when the practice does not allow it. */
	booked(time: { startsAt: string; pending: boolean; code: string | null }): string;
	cancelled(startsAt: string): string;
	messageTaken: string;
	homeVisitTaken: string;
}

/** The tools that act outside the call. The others only change the call: the engine runs them. */
export type ActionToolName = Exclude<
	VoiceToolName,
	"report_emergency" | "transfer_call" | "end_call"
>;

/** What a tool did: what the model reads, what is spoken as it is, what it changes in the call. */
export interface ToolOutcome {
	content: unknown;
	isError?: boolean;
	/** Spoken word for word, instead of an answer of the model: the turn ends there. */
	say?: string;
	event?: CallEvent;
}

/** Tools that only read: nothing is lost when the turn ends without waiting for them. */
const READINGS: readonly VoiceToolName[] = ["practice_facts", "free_times"];

/** The actions behind the tools. Throws only when something is broken. */
export interface VoiceTools {
	run(name: ActionToolName, input: unknown, state: CallState): Promise<ToolOutcome>;
}

export interface CallContext {
	provider: AiProvider;
	tools: VoiceTools;
	script: VoiceScript;
	instructions: string;
	permissions: VoicePermissions;
	/**
	 * Asked at each turn the assistant goes on with, before the model: false ends the call. Absent
	 * where nobody pays for the call.
	 */
	mayGoOn?: () => Promise<boolean>;
	startedAtMs: number;
	now: () => number;
	/** Told of a failure of the model or of a tool, which the caller never hears about. */
	onFailure?: (error: unknown) => void;
}

/** What the telephony does once the sentence is spoken. */
export type CallDirective = "listen" | "transfer" | "hang_up";

export interface TurnResult {
	say: string;
	directive: CallDirective;
	state: CallState;
	turns: VoiceTurn[];
}

const directiveOf = (state: CallState): CallDirective =>
	state.step === "transfer" ? "transfer" : state.step === "ended" ? "hang_up" : "listen";

/** The opening sentence, spoken before the caller says anything. */
export function openCall(state: CallState, script: VoiceScript): TurnResult {
	const opened = advance(state, { type: "opened" });
	if (!opened) throw new Error("This call is already open");
	return {
		say: script.opening,
		directive: "listen",
		state: opened,
		turns: [{ role: "assistant", text: script.opening }],
	};
}

const refusal = (call: ToolCall, code: string, message: string): ToolResult => ({
	id: call.id,
	name: call.name,
	content: JSON.stringify({ error: code, message }),
	isError: true,
});

/** What the tools answered and what the caller said, as the guard compares figures with them. */
function knownText(turns: readonly VoiceTurn[]) {
	const facts: string[] = [];
	const heard: string[] = [];
	for (const turn of turns) {
		if (turn.role === "tools") facts.push(...turn.results.map((result) => result.content));
		else if (turn.role === "caller") heard.push(turn.text);
	}
	return { facts, heard };
}

/** A spoken answer, cut at the end of a sentence when it is too long to be listened to. */
function shortened(text: string): string {
	const clean = text
		.replace(/[*_#`]+/g, "")
		.replace(/\s+/g, " ")
		.trim();
	if (clean.length <= VOICE_LIMITS.saidCharacters) return clean;
	const cut = clean.slice(0, VOICE_LIMITS.saidCharacters);
	const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
	return end > 0 ? cut.slice(0, end + 1) : cut;
}

const LATE = Symbol("late");

/** The time one turn has. `within` gives up waiting for `work`, which is told by the signal. */
function turnDeadline() {
	const controller = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const passed = new Promise<typeof LATE>((resolve) => {
		timer = setTimeout(() => {
			resolve(LATE);
			controller.abort();
		}, VOICE_LIMITS.turnMs);
	});
	return {
		signal: controller.signal,
		within: <Value>(work: Promise<Value>) => Promise.race([work, passed]),
		clear: () => clearTimeout(timer),
	};
}

/** One turn: `text` is what the caller said. */
export async function hearCaller(
	context: CallContext,
	before: { state: CallState; turns: readonly VoiceTurn[] },
	text: string,
): Promise<TurnResult> {
	const deadline = turnDeadline();
	try {
		return await answerCaller(context, before, text, deadline);
	} finally {
		deadline.clear();
	}
}

async function answerCaller(
	context: CallContext,
	before: { state: CallState; turns: readonly VoiceTurn[] },
	text: string,
	deadline: ReturnType<typeof turnDeadline>,
): Promise<TurnResult> {
	if (!isTalking(before.state)) throw new Error("This call is over");
	const { script, permissions } = context;
	const heard = text.slice(0, VOICE_LIMITS.heardCharacters).trim();
	const previous = before.turns.findLast((turn) => turn.role === "caller");
	let state = before.state;
	const turns: VoiceTurn[] = [...before.turns, { role: "caller", text: heard }];
	const change = (event: CallEvent): boolean => {
		const next = advance(state, event);
		if (next) state = next;
		return next !== null;
	};
	const speak = (say: string): TurnResult => {
		turns.push({ role: "assistant", text: say });
		return { say, directive: directiveOf(state), state, turns };
	};

	change({ type: "heard" });
	// The whole of what was said, and with the turn before it: a recogniser cuts sentences in two.
	if (soundsLikeEmergency(text) || soundsLikeEmergency(`${previous?.text ?? ""} ${text}`)) {
		change({ type: "emergency" });
		return speak(script.emergency);
	}
	const fail = (error: unknown): TurnResult => {
		context.onFailure?.(error);
		if (permissions.transfer && change({ type: "transferred" }))
			return speak(script.failedTransfer);
		change({ type: "cut", reason: "failed" });
		return speak(script.failed);
	};
	// The caller was asked for a message: it is taken as it is, even at the limit of the call.
	if (state.step === "dictation" && heard !== "") {
		try {
			const { event } = await context.tools.run(
				"take_message",
				{ name: script.dictatedBy, message: heard.slice(0, VOICE_LIMITS.messageCharacters) },
				state,
			);
			if (!event || !change(event)) return fail(new Error("The dictated message was refused"));
		} catch (error) {
			return fail(error);
		}
		change({ type: "ended" });
		return speak(script.dictated);
	}
	const usage = {
		startedAtMs: context.startedAtMs,
		// The turn being heard is still answered.
		turns: state.turns - 1,
		tokens: state.tokens,
	};
	if (limitReached(usage, context.now())) {
		change({ type: "cut", reason: "limit" });
		return speak(script.limit);
	}
	if (context.mayGoOn && !(await context.mayGoOn())) {
		if (permissions.transfer && change({ type: "transferred" })) return speak(script.transferring);
		change({ type: "cut", reason: "limit" });
		return speak(script.unavailable);
	}
	if (heard === "") return speak(script.repeat);

	const late = (): TurnResult => {
		const slow = new Error("The turn lasted too long");
		const again = state.late > 0;
		if (again && !permissions.message) return fail(slow);
		context.onFailure?.(slow);
		change({ type: "late", dictate: again });
		return speak(again ? script.dictate : script.late);
	};
	const tools = toolsFor(permissions);
	for (let round = 0; round < VOICE_LIMITS.rounds; round += 1) {
		let answer: AiAnswer | typeof LATE;
		try {
			answer = await deadline.within(
				context.provider.respond({
					system: context.instructions,
					turns,
					tools,
					signal: deadline.signal,
				}),
			);
		} catch (error) {
			return deadline.signal.aborted ? late() : fail(error);
		}
		if (answer === LATE) return late();
		state = { ...state, tokens: state.tokens + answer.tokens };
		if (answer.unusable) return speak(script.cannotAnswer);
		if (answer.calls.length === 0) {
			const say = shortened(answer.text);
			const refused =
				say === "" || soundsLikeAdvice(say) || inventedFigures(say, knownText(turns)).length > 0;
			return speak(refused ? script.cannotAnswer : say);
		}

		turns.push({
			role: "assistant",
			text: answer.text,
			calls: answer.calls,
			...(answer.raw === undefined ? {} : { raw: answer.raw }),
		});
		// An emergency goes first, whatever the model asked for beside it.
		if (answer.calls.some((call) => call.name === "report_emergency")) {
			turns.pop();
			change({ type: "emergency" });
			return speak(script.emergency);
		}
		const results: ToolResult[] = [];
		let say: string | null = null;
		let slow = false;
		for (const call of answer.calls) {
			// One thing at a time: what was just spoken is answered before anything else is done.
			if (say !== null) {
				results.push(refusal(call, "NOT_RUN", "Not run: the caller has to answer first."));
				continue;
			}
			if (!isVoiceTool(call.name) || !toolAllowed(call.name, permissions)) {
				results.push(refusal(call, "UNKNOWN_TOOL", "This assistant has no such tool."));
				continue;
			}
			// `report_emergency` was handled above; it is named for the types to follow.
			if (
				call.name === "end_call" ||
				call.name === "transfer_call" ||
				call.name === "report_emergency"
			) {
				const leaves = call.name === "transfer_call";
				change({ type: leaves ? "transferred" : "ended" });
				say = leaves ? script.transferring : script.goodbye;
				results.push({ id: call.id, name: call.name, content: "{}", isError: false });
				continue;
			}
			let outcome: ToolOutcome | typeof LATE = LATE;
			try {
				// Past the deadline nothing new begins; a booking under way is never left halfway.
				if (!deadline.signal.aborted) {
					const work = context.tools.run(call.name, call.input, state);
					outcome = await (READINGS.includes(call.name) ? deadline.within(work) : work);
				}
			} catch (error) {
				return fail(error);
			}
			if (outcome === LATE) {
				// Each call keeps a result: models refuse a conversation where one is missing.
				results.push(refusal(call, "NOT_RUN", "Not run: there was no time left."));
				slow = true;
				continue;
			}
			if (outcome.event && !change(outcome.event)) {
				// The tools check the step before they act (`canAdvance`): reaching this is a defect.
				return fail(new Error(`Refused change of the call: ${outcome.event.type}`));
			}
			results.push({
				id: call.id,
				name: call.name,
				content: JSON.stringify(outcome.content),
				isError: outcome.isError ?? false,
			});
			say = outcome.say ?? null;
		}
		turns.push({ role: "tools", results });
		if (say !== null) return speak(say);
		if (slow) return late();
	}
	// Tools after tools without a word for the caller: start again from a question.
	return speak(script.repeat);
}
