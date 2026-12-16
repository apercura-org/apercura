import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiAnswer, AiProvider } from "./conversation";
import { type CallContext, hearCaller, openCall, type VoiceTools } from "./engine";
import { type ScriptedAnswer, scriptedProvider } from "./evaluation";
import { VOICE_LIMITS } from "./limits";
import { newCall } from "./machine";
import { SENTENCES } from "./test-sentences";

const ALL = { book: true, cancel: true, message: true, homeVisit: true, transfer: true };

function setUp(
	provider: AiProvider | readonly ScriptedAnswer[],
	overrides: Partial<CallContext> = {},
) {
	const run = vi.fn<VoiceTools["run"]>(async () => ({ content: { opens: "09:00" } }));
	const context: CallContext = {
		provider: "respond" in provider ? provider : scriptedProvider(provider),
		tools: { run },
		script: SENTENCES,
		instructions: "instructions",
		permissions: ALL,
		startedAtMs: 0,
		now: () => 1_000,
		...overrides,
	};
	return { context, run, call: openCall(newCall(), SENTENCES) };
}

const answering = (answer: Partial<AiAnswer>): AiProvider => ({
	respond: async () => ({ text: "", calls: [], tokens: 10, ...answer }),
});

describe("a turn", () => {
	it("opens with the disclosure, then listens", () => {
		const { call } = setUp([]);
		expect(call).toMatchObject({ say: SENTENCES.opening, directive: "listen" });
	});

	it("speaks the model's answer", async () => {
		const { context, call } = setUp(["Oui, **bien sûr**.\nQuel jour ?"]);
		const result = await hearCaller(context, call, "Je voudrais un rendez-vous");
		expect(result.say).toBe("Oui, bien sûr. Quel jour ?");
		expect(result.state.turns).toBe(1);
	});

	it("gives the tools' answers back to the model", async () => {
		const { context, call, run } = setUp([{ tool: "practice_facts" }, "À partir de 9 h."]);
		const result = await hearCaller(context, call, "Vous ouvrez quand ?");
		expect(run).toHaveBeenCalledOnce();
		expect(result.say).toBe("À partir de 9 h.");
	});

	it("asks again when nothing was heard, without the model", async () => {
		const respond = vi.fn();
		const { context, call } = setUp({ respond });
		expect((await hearCaller(context, call, "  ")).say).toBe(SENTENCES.repeat);
		expect(respond).not.toHaveBeenCalled();
	});
});

describe("a practice that may no longer have its calls answered", () => {
	const refuse = () => vi.fn(async () => false);
	const without = { ...ALL, transfer: false };

	it("ends the call without the model, or transfers it", async () => {
		const respond = vi.fn();
		const alone = setUp({ respond }, { mayGoOn: refuse(), permissions: without });
		const ended = await hearCaller(alone.context, alone.call, "Vous ouvrez quand ?");
		expect(ended).toMatchObject({ say: SENTENCES.unavailable, directive: "hang_up" });
		expect(ended.state.cut).toBe("limit");
		const staffed = setUp({ respond }, { mayGoOn: refuse() });
		const transferred = await hearCaller(staffed.context, staffed.call, "Vous ouvrez quand ?");
		expect(transferred).toMatchObject({ say: SENTENCES.transferring, directive: "transfer" });
		expect(respond).not.toHaveBeenCalled();
	});

	it("is asked nothing before an emergency is answered", async () => {
		const mayGoOn = refuse();
		const { context, call } = setUp([], { mayGoOn });
		const result = await hearCaller(context, call, "Il ne respire plus");
		expect(result.say).toBe(SENTENCES.emergency);
		expect(mayGoOn).not.toHaveBeenCalled();
	});
});

describe("an emergency", () => {
	it("stops the call before the model is asked anything", async () => {
		const respond = vi.fn();
		const { context, call } = setUp({ respond });
		const result = await hearCaller(context, call, "Il a une douleur dans la poitrine");
		expect(result).toMatchObject({ say: SENTENCES.emergency, directive: "hang_up" });
		expect(result.state.emergency).toBe(true);
		expect(respond).not.toHaveBeenCalled();
	});

	it("is heard in a sentence the recogniser cut in two", async () => {
		const { context, call } = setUp(["Je vous écoute."]);
		const first = await hearCaller(context, call, "Il a très mal à la");
		expect(first.directive).toBe("listen");
		const second = await hearCaller(context, first, "poitrine");
		expect(second.say).toBe(SENTENCES.emergency);
	});

	it("goes first even past a limit, and past what is cut from a long turn", async () => {
		const { context, call } = setUp([], { now: () => VOICE_LIMITS.durationMs + 1 });
		const long = `${"bla ".repeat(VOICE_LIMITS.heardCharacters)} il ne respire plus`;
		expect((await hearCaller(context, call, long)).say).toBe(SENTENCES.emergency);
	});

	it("can be reported by the model, and nothing else it asked for is done", async () => {
		const { context, call, run } = setUp(
			answering({
				calls: [
					{ id: "1", name: "take_message", input: {} },
					{ id: "2", name: "report_emergency", input: {} },
				],
			}),
		);
		const result = await hearCaller(context, call, "Je ne me sens pas bien du tout");
		expect(result).toMatchObject({ say: SENTENCES.emergency, directive: "hang_up" });
		expect(run).not.toHaveBeenCalled();
	});
});

describe("what the model may not do", () => {
	it.each([
		["a price nobody gave", "La consultation coûte 50 €."],
		["advice", "Prenez un paracétamol."],
		["nothing at all", ""],
	])("say %s", async (_name, answer) => {
		const { context, call } = setUp([answer]);
		const result = await hearCaller(context, call, "Une question");
		expect(result.say).toBe(SENTENCES.cannotAnswer);
		expect(JSON.stringify(result.turns)).not.toContain(answer || "never");
	});

	it("use a tool the practice did not allow", async () => {
		const { context, call, run } = setUp([{ tool: "take_message" }, "Je ne peux pas."], {
			permissions: { ...ALL, message: false },
		});
		const result = await hearCaller(context, call, "Un message");
		expect(run).not.toHaveBeenCalled();
		expect(result.say).toBe("Je ne peux pas.");
	});

	it("go on after a sentence the caller has to answer", async () => {
		const { context, call, run } = setUp(
			answering({
				calls: [
					{ id: "1", name: "take_message", input: {} },
					{ id: "2", name: "take_message", input: {} },
				],
			}),
		);
		run.mockResolvedValue({
			content: {},
			say: SENTENCES.messageTaken,
			event: { type: "message_taken", homeVisit: false },
		});
		const result = await hearCaller(context, call, "Un message");
		expect(result.say).toBe(SENTENCES.messageTaken);
		expect(run).toHaveBeenCalledOnce();
	});

	it("turn round for ever", async () => {
		const { context, call, run } = setUp(
			answering({ calls: [{ id: "1", name: "practice_facts", input: {} }] }),
		);
		expect((await hearCaller(context, call, "Bonjour")).say).toBe(SENTENCES.repeat);
		expect(run).toHaveBeenCalledTimes(VOICE_LIMITS.rounds);
	});
});

describe("the limits", () => {
	it("end the call without asking the model", async () => {
		const respond = vi.fn();
		for (const [state, now] of [
			[{}, VOICE_LIMITS.durationMs],
			[{ turns: VOICE_LIMITS.turns }, 1],
			[{ tokens: VOICE_LIMITS.tokens }, 1],
		] as const) {
			const { context, call } = setUp({ respond }, { now: () => now });
			const before = { ...call, state: { ...call.state, ...state } };
			const result = await hearCaller(context, before, "Bonjour");
			expect(result).toMatchObject({ say: SENTENCES.limit, directive: "hang_up" });
		}
		expect(respond).not.toHaveBeenCalled();
	});

	it("count the tokens of every request", async () => {
		const { context, call } = setUp(answering({ text: "Oui.", tokens: 120 }));
		expect((await hearCaller(context, call, "Bonjour")).state.tokens).toBe(120);
	});
});

describe("a turn that lasts too long", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	/** Answers these, then nothing until it is told to give up. */
	const slow = (...answers: ScriptedAnswer[]): AiProvider => {
		const scripted = scriptedProvider(answers);
		let asked = 0;
		return {
			respond: (request) => {
				asked += 1;
				if (asked <= answers.length) return scripted.respond(request);
				return new Promise((_resolve, reject) => {
					request.signal.addEventListener("abort", () => reject(request.signal.reason));
				});
			},
		};
	};
	/** The result of a turn, with the time it took. */
	const timed = async (turn: ReturnType<typeof hearCaller>) => {
		const from = Date.now();
		const ended = turn.then((result) => ({ result, took: Date.now() - from }));
		await vi.runAllTimersAsync();
		return ended;
	};

	it("is asked again the first time, then becomes a message taken without the model", async () => {
		const { context, call, run } = setUp(slow());
		const first = await timed(hearCaller(context, call, "Vous ouvrez quand ?"));
		expect(first.took).toBe(VOICE_LIMITS.turnMs);
		expect(first.result).toMatchObject({ say: SENTENCES.late, directive: "listen" });
		const second = await timed(hearCaller(context, first.result, "Vous ouvrez quand ?"));
		expect(second.result).toMatchObject({ say: SENTENCES.dictate, directive: "listen" });
		run.mockResolvedValue({
			content: {},
			say: SENTENCES.messageTaken,
			event: { type: "message_taken", homeVisit: false },
		});
		const said = `Alex Exemple, ${"bla ".repeat(200)}`;
		const { result } = await timed(hearCaller(context, second.result, said));
		expect(result).toMatchObject({ say: SENTENCES.dictated, directive: "hang_up" });
		expect(result.state.actions).toEqual(["message"]);
		expect(run).toHaveBeenCalledExactlyOnceWith(
			"take_message",
			{
				name: SENTENCES.dictatedBy,
				message: said.slice(0, VOICE_LIMITS.messageCharacters),
			},
			expect.anything(),
		);
	});

	it("ends politely the second time when no message may be taken", async () => {
		const { context, call } = setUp(slow(), {
			permissions: { ...ALL, message: false, transfer: false },
		});
		const first = await timed(hearCaller(context, call, "Bonjour"));
		const { result } = await timed(hearCaller(context, first.result, "Bonjour"));
		expect(result).toMatchObject({ say: SENTENCES.failed, directive: "hang_up" });
	});

	it("still hears an emergency in a dictated message", async () => {
		const { context, call, run } = setUp(slow());
		const first = await timed(hearCaller(context, call, "Bonjour"));
		const second = await timed(hearCaller(context, first.result, "Bonjour"));
		const { result } = await timed(hearCaller(context, second.result, "Il ne respire plus"));
		expect(result.say).toBe(SENTENCES.emergency);
		expect(run).not.toHaveBeenCalled();
	});

	it("never claims a message that was refused", async () => {
		const { context, call, run } = setUp(slow(), {
			permissions: { ...ALL, transfer: false },
		});
		run.mockResolvedValue({ content: { error: "TOO_MANY" }, isError: true });
		const first = await timed(hearCaller(context, call, "Bonjour"));
		const second = await timed(hearCaller(context, first.result, "Bonjour"));
		const { result } = await timed(hearCaller(context, second.result, "Je serai en retard"));
		expect(result).toMatchObject({ say: SENTENCES.failed, directive: "hang_up" });
	});

	it("waits for what a tool has begun to write, and says it", async () => {
		const { context, call, run } = setUp(slow({ tool: "cancel_appointment" }));
		run.mockImplementation(async () => {
			await new Promise((resolve) => setTimeout(resolve, VOICE_LIMITS.turnMs + 2_000));
			return { content: {}, say: "CANCELLED", event: { type: "cancelled" } };
		});
		const { result } = await timed(hearCaller(context, call, "Annulez"));
		expect(result.say).toBe("CANCELLED");
		expect(result.state).toMatchObject({ actions: ["cancelled"], late: 0 });
	});

	it("does not wait for a reading, and begins nothing after it", async () => {
		const { context, call, run } = setUp(
			answering({
				calls: [
					{ id: "1", name: "practice_facts", input: {} },
					{ id: "2", name: "take_message", input: {} },
				],
			}),
		);
		run.mockReturnValue(new Promise(() => {}));
		const { result, took } = await timed(hearCaller(context, call, "Bonjour"));
		expect(took).toBe(VOICE_LIMITS.turnMs);
		expect(result.say).toBe(SENTENCES.late);
		expect(run).toHaveBeenCalledOnce();
		// Every call of the model has its result, or it would refuse the rest of the conversation.
		const results = result.turns.flatMap((turn) => (turn.role === "tools" ? turn.results : []));
		expect(results.map(({ id }) => id)).toEqual(["1", "2"]);
	});

	it("leaves no timer behind a turn answered in time", async () => {
		const { context, call } = setUp(["Oui."]);
		await hearCaller(context, call, "Bonjour");
		expect(vi.getTimerCount()).toBe(0);
	});
});

describe("a failure", () => {
	const broken: AiProvider = {
		respond: async () => {
			throw new Error("down");
		},
	};

	it("transfers the call when there is a number", async () => {
		const onFailure = vi.fn();
		const { context, call } = setUp(broken, { onFailure });
		const result = await hearCaller(context, call, "Bonjour");
		expect(result).toMatchObject({ say: SENTENCES.failedTransfer, directive: "transfer" });
		expect(onFailure).toHaveBeenCalledOnce();
	});

	it("ends it otherwise", async () => {
		const { context, call } = setUp(broken, { permissions: { ...ALL, transfer: false } });
		const result = await hearCaller(context, call, "Bonjour");
		expect(result).toMatchObject({ say: SENTENCES.failed, directive: "hang_up" });
	});
});
