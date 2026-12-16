import type { RateLimitRule } from "~/server/rate-limit";

/** Limits of the messages, kept together so the tests and docs/messaging.md read the same numbers. */
export const MESSAGING_LIMITS = {
	/** Colleagues one person may write to for the first time. */
	requestsPerUser: { max: 10, windowSeconds: 86_400 } satisfies RateLimitRule,
	/** Messages one person may write, in all their conversations. */
	messagesPerUser: { max: 60, windowSeconds: 3_600 } satisfies RateLimitRule,
	/** Conversations one person may report to the administrators. */
	reportsPerUser: { max: 5, windowSeconds: 86_400 } satisfies RateLimitRule,
	/** Searches of a colleague, and pages opened by address: enough to look, not to list everyone. */
	searchesPerUser: { max: 100, windowSeconds: 3_600 } satisfies RateLimitRule,
	/** Colleagues a search returns. */
	searchResults: 20,
	/** Conversations before "show more". */
	pageSize: 20,
	/** Messages of a conversation before "show earlier ones". */
	messagePageSize: 30,
} as const;

/**
 * Whether professionals may write to each other (FEATURE_MESSAGING, off by default). The cleanup
 * never asks: the retention and the deletion of an account work with the feature off.
 */
export function messagingEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	return env.FEATURE_MESSAGING === "true" || env.FEATURE_MESSAGING === "1";
}
