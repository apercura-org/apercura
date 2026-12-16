import {
	type AiAnswer,
	type AiProvider,
	type AiRequest,
	callerWords,
	type VoiceTurn,
} from "@apercura/core/voice";
import { z } from "zod";
import { type Fetch, postJson } from "./post";

export const ANTHROPIC_BASE_URL = "https://api.anthropic.com";
export const ANTHROPIC_DEFAULT_MODEL = "claude-opus-5-5";
const API_VERSION = "2026-10-21";
/** The model's reasoning counts in it: an answer itself is a sentence or two. */
const MAX_TOKENS = 4_000;

const toolUse = z.object({
	type: z.literal("tool_use"),
	id: z.string(),
	name: z.string(),
	input: z.unknown(),
});
const textBlock = z.object({ type: z.literal("text"), text: z.string() });

const answerSchema = z.object({
	content: z.array(z.looseObject({ type: z.string() })),
	stop_reason: z.string().nullable(),
	usage: z.object({
		input_tokens: z.number(),
		output_tokens: z.number(),
		cache_creation_input_tokens: z.number().nullish(),
		cache_read_input_tokens: z.number().nullish(),
	}),
});

interface Message {
	role: "user" | "assistant";
	content: unknown;
}

function messageOf(turn: VoiceTurn): Message {
	switch (turn.role) {
		case "caller":
			return { role: "user", content: callerWords(turn.text) };
		case "tools":
			return {
				role: "user",
				content: turn.results.map((result) => ({
					type: "tool_result",
					tool_use_id: result.id,
					content: result.content,
					...(result.isError ? { is_error: true } : {}),
				})),
			};
		case "assistant":
			// Signed reasoning blocks must come back exactly as they were, beside the tool calls.
			if (turn.raw !== undefined) return { role: "assistant", content: turn.raw };
			return {
				role: "assistant",
				content: [
					...(turn.text === "" ? [] : [{ type: "text", text: turn.text }]),
					...(turn.calls ?? []).map((call) => ({
						type: "tool_use",
						id: call.id,
						name: call.name,
						input: call.input ?? {},
					})),
				],
			};
	}
}

/** A conversation starts with the user; a call starts with the assistant's opening sentence. */
const CALL_STARTS: Message = { role: "user", content: "(The call starts.)" };

/** Anthropic's Messages API. */
export function anthropicProvider(options: {
	apiKey: string;
	model: string;
	baseUrl?: string | undefined;
	fetch?: Fetch;
}): AiProvider {
	const url = `${(options.baseUrl ?? ANTHROPIC_BASE_URL).replace(/\/+$/, "")}/v1/messages`;
	const send = options.fetch ?? ((input, init) => fetch(input, init));
	return {
		async respond({ system, turns, tools, signal }: AiRequest): Promise<AiAnswer> {
			const messages = turns.map(messageOf);
			const answer = answerSchema.parse(
				await postJson(
					send,
					url,
					{ "x-api-key": options.apiKey, "anthropic-version": API_VERSION },
					{
						model: options.model,
						max_tokens: MAX_TOKENS,
						system,
						messages: messages[0]?.role === "user" ? messages : [CALL_STARTS, ...messages],
						tools: tools.map((tool) => ({
							name: tool.name,
							description: tool.description,
							input_schema: tool.parameters,
							strict: true,
						})),
						// The instructions, the tools and the past turns are the same from one request to the
						// next: read from the cache, they answer sooner.
						cache_control: { type: "ephemeral" },
						// A caller waits for every word, and the tasks are short.
						output_config: { effort: "low" },
					},
					signal,
				),
			);
			const calls = answer.content.flatMap((block) => {
				const call = toolUse.safeParse(block);
				return call.success
					? [{ id: call.data.id, name: call.data.name, input: call.data.input }]
					: [];
			});
			const text = answer.content
				.flatMap((block) => {
					const part = textBlock.safeParse(block);
					return part.success ? [part.data.text] : [];
				})
				.join(" ")
				.trim();
			const { usage } = answer;
			return {
				text,
				calls,
				tokens:
					usage.input_tokens +
					usage.output_tokens +
					(usage.cache_creation_input_tokens ?? 0) +
					(usage.cache_read_input_tokens ?? 0),
				// Declined, or cut: a half sentence or a half tool call is worth nothing.
				unusable: answer.stop_reason !== "end_turn" && answer.stop_reason !== "tool_use",
				raw: answer.content,
			};
		},
	};
}
