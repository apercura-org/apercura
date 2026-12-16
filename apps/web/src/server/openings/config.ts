import type { RateLimitRule } from "~/server/rate-limit";

/** Limits of the openings, kept together so the tests and docs/openings.md read the same numbers. */
export const OPENING_LIMITS = {
	/** Openings one practice may publish, or show again once expired. */
	publishedPerOrganization: { max: 10, windowSeconds: 86_400 } satisfies RateLimitRule,
	/** Openings one person may answer. */
	answersPerUser: { max: 30, windowSeconds: 86_400 } satisfies RateLimitRule,
	/** Rows of a list before "show more". */
	pageSize: 20,
	/** Openings on the public page: the latest ones. */
	publicPage: 200,
	/** Openings the job tells their practice about in one run. */
	reminderBatch: 500,
} as const;

/**
 * Whether practices may publish openings (FEATURE_OPENINGS, off by default, on its own without
 * FEATURE_LOCUM). The cleanup never asks: closing an account or a practice works with it off.
 */
export function openingsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	return env.FEATURE_OPENINGS === "true" || env.FEATURE_OPENINGS === "1";
}
