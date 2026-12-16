import type { ToolDefinition } from "./tools";

/** A tool the model asked for. `input` is whatever it wrote: the tool checks it. */
export interface ToolCall {
	id: string;
	name: string;
	input: unknown;
}

export interface ToolResult {
	id: string;
	name: string;
	/** What the model reads: JSON, or a short sentence when refused. */
	content: string;
	isError: boolean;
}

/** The conversation as the engine keeps it, whoever the provider is. */
export type VoiceTurn =
	| { role: "caller"; text: string }
	| {
			role: "assistant";
			/** What was spoken (after the guard), or what came with the tool calls. */
			text: string;
			calls?: ToolCall[];
			/**
			 * The provider's own answer, given back to it unchanged while the same turn goes on: some
			 * models sign their reasoning and refuse a tool's result without it. Never stored.
			 */
			raw?: unknown;
	  }
	| { role: "tools"; results: ToolResult[] };

/**
 * What the model reads of a caller's turn. A silence is kept as an empty text, and a message
 * without content is refused by some models: the rest of the call would fail with it.
 */
export function callerWords(text: string): string {
	return text === "" ? "(The caller said nothing.)" : text;
}

export interface AiRequest {
	system: string;
	turns: readonly VoiceTurn[];
	tools: readonly ToolDefinition[];
	/** Aborted when the turn has lasted too long: nobody reads the answer any more. */
	signal: AbortSignal;
}

export interface AiAnswer {
	text: string;
	calls: ToolCall[];
	/** Tokens read and written by this request, cached ones included. */
	tokens: number;
	/** The model declined to answer, or was cut before the end: its text is not used. */
	unusable?: boolean;
	raw?: unknown;
}

/** A model behind the assistant. Throws when it cannot be reached or answers an error. */
export interface AiProvider {
	respond(request: AiRequest): Promise<AiAnswer>;
}

/** A conversation ready to be stored: without what only the running turn needs. */
export function storedTurns(turns: readonly VoiceTurn[]): VoiceTurn[] {
	return turns.map((turn) => {
		if (turn.role !== "assistant") return turn;
		const { raw: _raw, ...kept } = turn;
		return kept;
	});
}
