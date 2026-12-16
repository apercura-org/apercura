/**
 * Signed cache revalidation requests (import -> web app).
 *
 * The sender signs `{timestamp}.{body}` with HMAC-SHA256 and the shared
 * REVALIDATE_SECRET. The receiver rejects stale timestamps (replays) and
 * compares signatures in constant time.
 */
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export const REVALIDATE_SIGNATURE_HEADER = "x-apercura-signature";
export const REVALIDATE_TIMESTAMP_HEADER = "x-apercura-timestamp";

/** Maximum number of tags in one request. */
export const REVALIDATE_MAX_TAGS = 100;
/** Next.js rejects longer cache tags. */
export const REVALIDATE_MAX_TAG_LENGTH = 256;
/** Accepted clock skew between sender and receiver, in seconds. */
export const REVALIDATE_MAX_SKEW_SECONDS = 300;

/**
 * The tag of every sitemap query. The import sends it with any change, and the app expires
 * it at once (`expire: 0`) instead of serving the old sitemaps once more.
 */
export const SITEMAP_CACHE_TAG = "sitemap";

/** Import and source check dates, even when no directory page changed. */
export const REGISTRY_CACHE_TAG = "registry";

/**
 * The prefix of the on-duty pharmacies' tags (`duty:cy`, `duty:cy:12`). The duty refresh runs
 * every hour and changes no directory page: its tags never count as a change of the directory
 * (no sitemap expiry, no restart of the cache warm-up).
 */
export const DUTY_CACHE_TAG_PREFIX = "duty:";

/**
 * The tag of a market's on-duty pharmacies (`duty:cy`, lowercase), or of those placed in one
 * place (`duty:cy:12`, the place's id): queued by the duty refresh when slots changed.
 */
export function dutyCacheTag(country: string, placeId?: number | null): string {
	const market = `${DUTY_CACHE_TAG_PREFIX}${country.toLowerCase()}`;
	return placeId === undefined || placeId === null ? market : `${market}:${placeId}`;
}

/** Whether a tag is one of the on-duty pharmacies' ({@link dutyCacheTag}). */
export function isDutyCacheTag(tag: string): boolean {
	return tag.startsWith(DUTY_CACHE_TAG_PREFIX);
}

/**
 * The body of one request. The app burns each signature, and timestamps count in seconds: without
 * the nonce, the same tags sent twice within a second would pass for a replay, be answered as
 * done, and leave the pages as the first request found them.
 */
export function revalidationBody(tags: readonly string[]): string {
	return JSON.stringify({ tags, nonce: randomUUID() });
}

export function signRevalidation(secret: string, timestamp: number, body: string): string {
	return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

export type RevalidationCheck =
	| { ok: true }
	| { ok: false; reason: "missing" | "stale" | "mismatch" };

export function verifyRevalidation(input: {
	secret: string;
	body: string;
	signature: string | null;
	timestamp: string | null;
	now?: number;
}): RevalidationCheck {
	if (!input.signature || !input.timestamp || !/^\d{1,12}$/.test(input.timestamp)) {
		return { ok: false, reason: "missing" };
	}
	const timestamp = Number(input.timestamp);
	const now = Math.floor((input.now ?? Date.now()) / 1000);
	if (Math.abs(now - timestamp) > REVALIDATE_MAX_SKEW_SECONDS) {
		return { ok: false, reason: "stale" };
	}
	const expected = Buffer.from(signRevalidation(input.secret, timestamp, input.body), "hex");
	const received = /^[0-9a-f]{64}$/i.test(input.signature)
		? Buffer.from(input.signature, "hex")
		: Buffer.alloc(0);
	if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
		return { ok: false, reason: "mismatch" };
	}
	return { ok: true };
}

/** Validates the tag list of a revalidation request body. */
export function parseRevalidationTags(value: unknown): string[] | null {
	if (typeof value !== "object" || value === null) return null;
	const tags = (value as { tags?: unknown }).tags;
	if (!Array.isArray(tags) || tags.length === 0 || tags.length > REVALIDATE_MAX_TAGS) return null;
	for (const tag of tags) {
		if (typeof tag !== "string" || tag.length === 0 || tag.length > REVALIDATE_MAX_TAG_LENGTH) {
			return null;
		}
	}
	return [...new Set(tags as string[])];
}
