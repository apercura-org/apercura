import type { RateLimitRule } from "~/server/rate-limit";

/** Limits of the replacements, kept together so the tests and docs/locum.md read the same numbers. */
export const LOCUM_LIMITS = {
	/** Missions one practice may publish or reopen. */
	publishedPerOrganization: { max: 10, windowSeconds: 86_400 } satisfies RateLimitRule,
	/** Applications one person may send. */
	applicationsPerUser: { max: 30, windowSeconds: 86_400 } satisfies RateLimitRule,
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
