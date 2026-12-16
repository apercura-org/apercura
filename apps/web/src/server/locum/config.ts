import type { RateLimitRule } from "~/server/rate-limit";

/** Limits of the replacements, kept together so the tests and docs/locum.md read the same numbers. */
export const LOCUM_LIMITS = {
	/** Missions one practice may publish or reopen. */
	publishedPerOrganization: { max: 10, windowSeconds: 86_400 } satisfies RateLimitRule,
	/** Applications one person may send. */
	applicationsPerUser: { max: 30, windowSeconds: 86_400 } satisfies RateLimitRule,
	/** Locums one practice may propose a mission to. */
	proposalsPerOrganization: { max: 20, windowSeconds: 86_400 } satisfies RateLimitRule,
	/** Messages one person may write, in all their conversations. */
	messagesPerUser: { max: 60, windowSeconds: 3_600 } satisfies RateLimitRule,
	/** Conversations one person may report to the administrators. */
	reportsPerUser: { max: 5, windowSeconds: 86_400 } satisfies RateLimitRule,
	/** Licences one person may send, accepted or not: each one is read by an administrator. */
	licencesPerUser: { max: 5, windowSeconds: 86_400 } satisfies RateLimitRule,
	/** Practices or locums one side may keep in mind. */
	favourites: 200,
	/** Missions, then profiles, the job matches in one run; the rest waits for the next one. */
	matchBatch: 500,
	/** Urgent missions, then people, the job tells in one run. */
	alertBatch: 500,
	/** Rows of a list before "show more". */
	pageSize: 20,
	/** Messages of a conversation before "show earlier ones". */
	messagePageSize: 30,
	/** How long before a signature the second factor may have been checked. */
	signatureMfaMinutes: 15,
} as const;

/**
 * Whether replacements between practitioners are offered (FEATURE_LOCUM, off by default). The
 * cleanup never asks: closing an account, a practice or a season works with the feature off.
 */
export function locumEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	return env.FEATURE_LOCUM === "true" || env.FEATURE_LOCUM === "1";
}

/**
 * Whether the replacement contracts are offered (FEATURE_LOCUM_CONTRACTS, off by default, nothing
 * without FEATURE_LOCUM). As above, the cleanup never asks.
 */
export function contractsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	const own = env.FEATURE_LOCUM_CONTRACTS === "true" || env.FEATURE_LOCUM_CONTRACTS === "1";
	return own && locumEnabled(env);
}

/**
 * Whether a replacement cancelled after it began can be settled for the days worked, and an issued
 * fee note be cancelled by a credit note (FEATURE_LOCUM_CORRECTIONS, off by default, nothing
 * without FEATURE_LOCUM). What was agreed or issued is read, exported and deleted either way.
 */
export function correctionsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	const own = env.FEATURE_LOCUM_CORRECTIONS === "true" || env.FEATURE_LOCUM_CORRECTIONS === "1";
	return own && locumEnabled(env);
}
