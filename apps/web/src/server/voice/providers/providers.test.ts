import { type AiRequest, toolsFor, type VoiceTurn } from "@apercura/core/voice";
import { describe, expect, it, vi } from "vitest";
import { anthropicProvider } from "./anthropic";
import { openAiCompatibleProvider } from "./openai-compatible";
import type { Fetch } from "./post";

const turns: VoiceTurn[] = [
	{ role: "assistant", text: "Bonjour." },
	{ role: "caller", text: "Vous ouvrez quand ?" },
];
const request: AiRequest = {
	system: "instructions",
	turns,
	tools: toolsFor({
		book: false,
		cancel: false,
		message: false,
		homeVisit: false,
		transfer: false,
	}),
	signal: new AbortController().signal,
};

/** A call in which nothing was heard once, kept as an empty turn. */
const afterSilence: AiRequest = {
	...request,
	turns: [
		{ role: "assistant", text: "Bonjour." },
		{ role: "caller", text: "" },
		{ role: "assistant", text: "Pouvez-vous répéter ?" },
		{ role: "caller", text: "Vous ouvrez quand ?" },
	],
};

/** A server that gives these answers, one per request, and keeps what it was sent. */
function server(...answers: { status?: number; body?: unknown }[]) {
	const send = vi.fn<Fetch>(async () => {
		const { status = 200, body = {} } = answers.shift() ?? { status: 500 };
		return Response.json(body, { status });
	});
	const sent = (index = 0) => {
		const [url, init] = send.mock.calls[index] ?? [];
		return {
			url,
			headers: new Headers(init?.headers),
			body: JSON.parse(String(init?.body)),
		};
	};
	return { send, sent };
}

const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100 };

describe("Anthropic's Messages API", () => {
	const answer = {
		content: [
			{ type: "thinking", thinking: "", signature: "signed" },
			{ type: "tool_use", id: "t1", name: "practice_facts", input: {} },
		],
		stop_reason: "tool_use",
		usage,
	};
	const provider = (send: Fetch) =>
		anthropicProvider({ apiKey: "synthetic-key", model: "claude-opus-5-5", fetch: send });

	it("sends the call as a conversation the user starts", async () => {
		const { send, sent } = server({ body: answer });
		await provider(send).respond(request);
		const { url, headers, body } = sent();
		expect(url).toBe("https://api.anthropic.com/v1/messages");
		expect(headers.get("x-api-key")).toBe("synthetic-key");
		expect(body).toMatchObject({ model: "claude-opus-5-5", system: "instructions" });
		expect(body.messages.map(({ role }: { role: string }) => role)).toEqual([
			"user",
			"assistant",
			"user",
		]);
		expect(body.tools.every(({ strict }: { strict: boolean }) => strict)).toBe(true);
	});

	it("never sends an empty message after a silence", async () => {
		const { send, sent } = server({ body: answer });
		await provider(send).respond(afterSilence);
		expect(sent().body.messages.every(({ content }: { content: string }) => content !== "")).toBe(
			true,
		);
	});

	it("gives signed reasoning back unchanged with the tool's result", async () => {
		const { send, sent } = server(
			{ body: answer },
			{ body: { content: [{ type: "text", text: "Le lundi." }], stop_reason: "end_turn", usage } },
		);
		const first = await provider(send).respond(request);
		expect(first.calls).toEqual([{ id: "t1", name: "practice_facts", input: {} }]);
		expect(first.tokens).toBe(115);
		const second = await provider(send).respond({
			...request,
			turns: [
				...turns,
				{ role: "assistant", text: first.text, calls: first.calls, raw: first.raw },
				{
					role: "tools",
					results: [{ id: "t1", name: "practice_facts", content: "{}", isError: false }],
				},
			],
		});
		expect(second).toMatchObject({ text: "Le lundi.", calls: [], unusable: false });
		const { messages } = sent(1).body;
		expect(messages.at(-2).content).toEqual(answer.content);
		expect(messages.at(-1).content).toEqual([
			{ type: "tool_result", tool_use_id: "t1", content: "{}" },
		]);
	});

	it.each(["refusal", "max_tokens"])("uses nothing of an answer stopped by %s", async (reason) => {
		const { send } = server({
			body: { content: [{ type: "text", text: "Je pense que" }], stop_reason: reason, usage },
		});
		expect((await provider(send).respond(request)).unusable).toBe(true);
	});

	it("is given up with the turn", async () => {
		const { send } = server({ body: answer });
		const { signal } = new AbortController();
		await provider(send).respond({ ...request, signal });
		expect(send.mock.calls[0]?.[1].signal).toBe(signal);
	});

	it("tries once more when the failure may pass, and never quotes the answer", async () => {
		const { send } = server({ status: 529 }, { body: answer });
		await provider(send).respond(request);
		expect(send).toHaveBeenCalledTimes(2);
		const refused = server({ status: 400, body: { error: "Vous ouvrez quand ?" } });
		const error = await provider(refused.send)
			.respond(request)
			.then(
				() => null,
				(cause: Error) => cause,
			);
		expect(error?.message).toBe("The model's server answered 400");
		expect(refused.send).toHaveBeenCalledOnce();
	});
});

describe("an OpenAI-compatible server", () => {
	const provider = (send: Fetch, apiKey?: string) =>
		openAiCompatibleProvider({
			baseUrl: "http://localhost:11434/v1/",
			model: "local-model",
			apiKey,
			fetch: send,
		});
	const choice = (message: object, finish_reason = "stop") => ({
		choices: [{ finish_reason, message }],
		usage: { total_tokens: 42 },
	});

	it("sends the instructions first, and a key only when there is one", async () => {
		const { send, sent } = server(
			{ body: choice({ content: " Le lundi. " }) },
			{ body: choice({ content: "Le lundi." }) },
		);
		const answer = await provider(send).respond(request);
		expect(answer).toMatchObject({ text: "Le lundi.", calls: [], tokens: 42, unusable: false });
		expect(sent().url).toBe("http://localhost:11434/v1/chat/completions");
		expect(sent().headers.has("authorization")).toBe(false);
		expect(sent().body.messages[0]).toEqual({ role: "system", content: "instructions" });
		await provider(send, "synthetic-key").respond(request);
		expect(sent(1).headers.get("authorization")).toBe("Bearer synthetic-key");
	});

	it("never sends an empty message after a silence", async () => {
		const { send, sent } = server({ body: choice({ content: "Le lundi." }) });
		await provider(send).respond(afterSilence);
		expect(sent().body.messages.every(({ content }: { content: string }) => content !== "")).toBe(
			true,
		);
	});

	it("reads tool calls, whatever the model wrote in them", async () => {
		const call = (id: string, args: string) => ({
			id,
			function: { name: "practice_facts", arguments: args },
		});
		const { send } = server({
			body: choice({ content: null, tool_calls: [call("a", '{"x":1}'), call("b", "{broken")] }),
		});
		expect((await provider(send).respond(request)).calls).toEqual([
			{ id: "a", name: "practice_facts", input: { x: 1 } },
			{ id: "b", name: "practice_facts", input: null },
		]);
	});

	it("uses nothing of an answer cut before its end", async () => {
		const { send } = server({ body: choice({ content: "Le lun" }, "length") });
		expect((await provider(send).respond(request)).unusable).toBe(true);
	});
});
