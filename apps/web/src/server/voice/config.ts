import type { AiProvider } from "@apercura/core/voice";
import type { RateLimitRule } from "~/server/rate-limit";
import { ANTHROPIC_DEFAULT_MODEL, anthropicProvider } from "./providers/anthropic";
import { openAiCompatibleProvider } from "./providers/openai-compatible";

const DAY_MS = 86_400_000;

/** Limits around a call; those of the call itself are `VOICE_LIMITS` in the core. */
export const VOICE_SERVER_LIMITS = {
	/** Live calls one practice may have at once. */
	liveCalls: 5,
	/** Times one caller's number may hold, over every call. */
	holdsPerPhone: { max: 6, windowSeconds: 3_600 } satisfies RateLimitRule,
	/** Active future appointments one number may have in one calendar. */
	activePerPhonePerCalendar: 3,
	/**
	 * Codes tried to cancel an appointment at one time of one practice: six digits resist five
	 * tries a day, whoever calls and however often.
	 */
	codesPerTime: { max: 5, windowSeconds: 86_400 } satisfies RateLimitRule,
	codesPerPractice: { max: 30, windowSeconds: 3_600 } satisfies RateLimitRule,
	/** Messages of one call. */
	messagesPerCall: 3,
	/** Tries of one practice in the simulator. */
	simulationsPerPractice: { max: 30, windowSeconds: 3_600 } satisfies RateLimitRule,
	/** Days `free_times` looks at, and times it answers. */
	daysRead: 14,
	timesGiven: 12,
	/** A turn still running after this long is taken for lost: far past `VOICE_LIMITS.turnMs`. */
	turnLeaseMs: 60_000,
} as const;

/** How long the assistant's data is kept (docs/voice-assistant.md, "What is kept"). */
export const VOICE_RETENTION = {
	/** A call whose worker never ended it. */
	liveCallMs: 60 * 60_000,
	/** The technical line of a call: date, duration, outcome. */
	callMs: 180 * DAY_MS,
	handledMessageMs: 30 * DAY_MS,
	/** Handled or not, so that nobody's message stays because it was forgotten. */
	messageMs: 90 * DAY_MS,
} as const;

/** The key the telephony worker signs with. Null: no worker, so no real call. */
export function workerSecret(env: NodeJS.ProcessEnv = process.env): string | null {
	return env.VOICE_WORKER_SECRET || null;
}

/** The model behind the assistant, or null when none is configured. */
export function voiceProvider(env: NodeJS.ProcessEnv = process.env): AiProvider | null {
	const apiKey = env.VOICE_AI_API_KEY || undefined;
	const model = env.VOICE_AI_MODEL || undefined;
	const baseUrl = env.VOICE_AI_BASE_URL || undefined;
	if (env.VOICE_AI_PROVIDER === "openai-compatible") {
		return baseUrl && model ? openAiCompatibleProvider({ baseUrl, model, apiKey }) : null;
	}
	return apiKey
		? anthropicProvider({ apiKey, model: model ?? ANTHROPIC_DEFAULT_MODEL, baseUrl })
		: null;
}
