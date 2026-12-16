import {
	type AiAnswer,
	type AiProvider,
	type AiRequest,
	callerWords,
	type VoiceTurn,
} from "@apercura/core/voice";
import { z } from "zod";
import { type Fetch, postJson } from "./post";

const MAX_TOKENS = 2_000;

const answerSchema = z.object({
	choices: z
		.array(
			z.object({
				finish_reason: z.string().nullish(),
				message: z.object({
					content: z.string().nullish(),
					tool_calls: z
						.array(
							z.object({
								id: z.string(),
								function: z.object({ name: z.string(), arguments: z.string() }),
							}),
						)
						.nullish(),
				}),
			}),
		)
		.min(1),
	usage: z.object({ total_tokens: z.number() }).nullish(),
});

function messagesOf(turn: VoiceTurn): unknown[] {
	switch (turn.role) {
		case "caller":
			return [{ role: "user", content: callerWords(turn.text) }];
		case "tools":
			return turn.results.map((result) => ({
				role: "tool",
				tool_call_id: result.id,
				content: result.content,
			}));
		case "assistant":
			return [
				{
					role: "assistant",
					content: turn.text,
					...(turn.calls
						? {
								tool_calls: turn.calls.map((call) => ({
									id: call.id,
									type: "function",
									function: { name: call.name, arguments: JSON.stringify(call.input ?? {}) },
								})),
							}
						: {}),
				},
			];
	}
}

/** The arguments a model wrote, or null: the tool then refuses them, and the model tries again. */
function parsed(json: string): unknown {
	try {
		return JSON.parse(json);
	} catch {
		return null;
	}
}

/**
 * Any server that speaks OpenAI's chat completions with tools (vLLM, Ollama, LiteLLM…): the way
 * to run the assistant on one's own machines.
 */
export function openAiCompatibleProvider(options: {
	baseUrl: string;
	model: string;
	apiKey?: string | undefined;
	fetch?: Fetch;
}): AiProvider {
	const url = `${options.baseUrl.replace(/\/+$/, "")}/chat/completions`;
	const send = options.fetch ?? ((input, init) => fetch(input, init));
	return {
		async respond({ system, turns, tools, signal }: AiRequest): Promise<AiAnswer> {
			const body = {
				model: options.model,
				max_tokens: MAX_TOKENS,
				messages: [{ role: "system", content: system }, ...turns.flatMap(messagesOf)],
				tools: tools.map(({ name, description, parameters }) => ({
					type: "function",
					function: { name, description, parameters },
				})),
			};
			const answer = answerSchema.parse(
				await postJson(
					send,
					url,
					options.apiKey ? { authorization: `Bearer ${options.apiKey}` } : {},
					body,
					signal,
				),
			);
			const [choice] = answer.choices;
			const reason = choice?.finish_reason;
			return {
				text: (choice?.message.content ?? "").trim(),
				calls: (choice?.message.tool_calls ?? []).map((call) => ({
					id: call.id,
					name: call.function.name,
					input: parsed(call.function.arguments),
				})),
				// A server that does not count is counted on its request, at four characters a token.
				tokens: answer.usage?.total_tokens ?? Math.ceil(JSON.stringify(body).length / 4),
				unusable: reason === "length" || reason === "content_filter",
			};
		},
	};
}
