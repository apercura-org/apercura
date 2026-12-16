/** Hard limits of one call. The engine applies them; the model neither sees nor moves them. */
export const VOICE_LIMITS = {
	durationMs: 10 * 60_000,
	/** Times the caller speaks. */
	turns: 40,
	/** Every token of the call, read and written, cached ones included. */
	tokens: 400_000,
	/** Requests to the model for one turn: each one lets it use its tools once more. */
	rounds: 5,
	/**
	 * The whole of one turn, the model's requests and the readings of its tools together: someone
	 * waits in silence. What a tool has begun to write is finished all the same.
	 */
	turnMs: 8_000,
	/** Characters of one transcribed turn; the rest is cut. */
	heardCharacters: 1_000,
	/** Characters of one answer: about a minute of speech. */
	saidCharacters: 900,
	/** Characters of one message for the practice. */
	messageCharacters: 600,
} as const;

export interface CallUsage {
	startedAtMs: number;
	turns: number;
	tokens: number;
}

/** The limit a call has reached, or null. */
export function limitReached(
	usage: CallUsage,
	nowMs: number,
): "duration" | "turns" | "tokens" | null {
	if (nowMs - usage.startedAtMs >= VOICE_LIMITS.durationMs) return "duration";
	if (usage.turns >= VOICE_LIMITS.turns) return "turns";
	if (usage.tokens >= VOICE_LIMITS.tokens) return "tokens";
	return null;
}
