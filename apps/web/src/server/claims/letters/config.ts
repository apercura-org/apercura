import type { RateLimitRule } from "~/server/rate-limit";

type Env = Record<string, string | undefined>;

/**
 * Whether a claim can be proved by a code sent by post (FEATURE_CLAIM_BY_POST, off by default;
 * docs/claim-by-post.md). It also needs the platform key, which holds the code until the letter
 * leaves, and BLIND_INDEX_KEY, which keys its hash. The cleanup never asks: expiry and retention
 * work with the feature off.
 */
export function claimLettersEnabled(env: Env = process.env): boolean {
	return (
		(env.FEATURE_CLAIM_BY_POST === "true" || env.FEATURE_CLAIM_BY_POST === "1") &&
		Boolean(env.ENCRYPTION_KEYS && env.ENCRYPTION_ACTIVE_KEY && env.BLIND_INDEX_KEY)
	);
}

/** Letters asked for by one account, cancelled ones included: each is a row somebody reads. */
export const LETTER_REQUEST_LIMIT: RateLimitRule = { max: 5, windowSeconds: 24 * 60 * 60 };
/** Codes typed by one account, on top of the attempts of each letter. */
export const LETTER_CODE_LIMIT: RateLimitRule = { max: 20, windowSeconds: 60 * 60 };

/** Months a letter's row is kept after its end: the yearly limits count on it. */
export const LETTER_RETENTION_MONTHS = 12;
