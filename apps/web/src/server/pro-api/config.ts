import type { RateLimitRule } from "~/server/rate-limit";

/** Limits of the API, kept together so the tests and docs/pro-api.md read the same numbers. */
export const PRO_API_LIMITS = {
	/** Rows of an answer: by default, and at most. */
	pageSize: 50,
	maxPageSize: 200,
	/** Places a search by name answers at most: it has no next page. */
	namedPlaces: 20,
	/** Largest circle of a search around a point, in kilometres. */
	maxRadiusKm: 50,
	/** Attempts with an unknown key, per client: a key has 256 random bits, this bounds the noise. */
	unknownKeys: { max: 60, windowSeconds: 60 } satisfies RateLimitRule,
	/** Lines of one check of opt-outs. */
	optoutLines: 5_000,
} as const;

/** Requests for access are erased this long after they were sent, whatever their status. */
export const API_REQUEST_RETENTION_MONTHS = 12;

/** What a key may open, one part of the API each. */
export const API_SCOPES = ["practitioners", "establishments", "duty", "places"] as const;
export type ApiScope = (typeof API_SCOPES)[number];

const on = (value: string | undefined) => value === "true" || value === "1";

/** Whether `/api/v1` answers (FEATURE_PRO_API, off by default). */
export function proApiEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	return on(env.FEATURE_PRO_API);
}

/**
 * Whether the page that explains the API and takes requests is public, with the form to object to
 * commercial contact (FEATURE_PRO_API_PAGE, off by default, on its own without FEATURE_PRO_API).
 */
export function proApiPageEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	return on(env.FEATURE_PRO_API_PAGE);
}

/** The administrators' screens: with either of them. */
export function proApiAdminEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	return proApiEnabled(env) || proApiPageEnabled(env);
}
