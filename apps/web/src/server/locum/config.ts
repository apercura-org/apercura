import type { RateLimitRule } from "~/server/rate-limit";

/** Limits of the replacements, kept together so the tests and docs/locum.md read the same numbers. */
export const LOCUM_LIMITS = {
	/** Missions one practice may publish or reopen. */
	publishedPerOrganization: { max: 10, windowSeconds: 86_400 } satisfies RateLimitRule,
	/** Applications one person may send. */
	applicationsPerUser: { max: 30, windowSeconds: 86_400 } satisfies RateLimitRule,
	/** Locums one practice may propose a mission to. */
	proposalsPerOrganization: { max: 20, windowSeconds: 86_400 } satisfies RateLimitRule,
	/** Practices or locums one side may keep in mind. */
	favourites: 200,
	/** Missions, then profiles, the job matches in one run; the rest waits for the next one. */
	matchBatch: 500,
	/** Urgent missions, then people, the job tells in one run. */
	alertBatch: 500,
	/** Rows of a list before "show more". */
	pageSize: 20,
} as const;

/**
 * Whether replacements between practitioners are offered (FEATURE_LOCUM, off by default). The
 * cleanup never asks: closing an account, a practice or a season works with the feature off.
 */
export function locumEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	return env.FEATURE_LOCUM === "true" || env.FEATURE_LOCUM === "1";
}
