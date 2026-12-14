import "server-only";

import { randomUUID } from "node:crypto";
import type { BookingRuntime } from "~/server/booking/runtime";
import { getDb } from "~/server/db";
import { dutyNowOf } from "~/server/duty-clock";
import { clientRateLimitKey, consumeRateLimit, type RateLimitRule } from "~/server/rate-limit";

/**
 * What the MCP server's tools need from the request: the clock, the rate limiter and the
 * booking services' runtime. Built once per HTTP request (`mcpContext`); tests build their own.
 * It holds no session, no cookie and nothing of the caller but the keyed hash its limits count.
 */
export interface McpContext {
	/** The current instant (UTC ms). */
	now: () => number;
	/** The instant the pharmacies on duty are read at: the real time, or the e2e tests' clock. */
	dutyNow: () => number;
	/** Counts one hit against a key; false when over the limit. */
	rateLimit: (key: string, rule: RateLimitRule) => Promise<boolean>;
	/** The caller's rate-limit key for a scope (keyed hash of its IP, IPv6 by /64). */
	clientKey: (scope: string) => string;
	/** The booking services' view of the request: read-only use (options and free slots). */
	booking: () => BookingRuntime;
}

/** The context of one HTTP request to `/mcp`. */
export function mcpContext(headers: Headers): McpContext {
	const clientKey = (scope: string) =>
		clientRateLimitKey(scope, headers, undefined, { ipv6Prefix64: true });
	const rateLimit = (key: string, rule: RateLimitRule) => consumeRateLimit(getDb(), key, rule);
	return {
		now: Date.now,
		dutyNow: () => dutyNowOf(headers),
		rateLimit,
		clientKey,
		booking: () => ({
			db: getDb(),
			nowMs: Date.now,
			rateLimit,
			clientKey,
			requestId: randomUUID(),
			// The tools only read: nothing they do is audited per client.
			ipHash: null,
			defer: () => undefined,
		}),
	};
}
