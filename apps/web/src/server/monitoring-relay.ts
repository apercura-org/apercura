import { createScrubber, type MonitoringConfig, monitoringConfig } from "@apercura/monitoring";
import { browserEvent, forwardEvent, parseBrowserReport } from "@apercura/monitoring/relay";
import type { Event } from "@sentry/core";
import { monitoringPathSegments } from "~/lib/monitoring-paths";
import { readBodyCapped } from "./http/body";
import { refuseCrossSite } from "./http/same-origin";
import { clientRateLimitKey } from "./rate-limit-key";

/*
 * `/api/monitoring/error`: the browser's errors, posted by the reporter in /theme.js
 * (~/lib/monitoring-script.ts), relayed to the error tracker (docs/monitoring.md).
 *
 * Off (404) without SENTRY_DSN or with SENTRY_BROWSER_ERRORS=false. Otherwise: our own pages
 * only (no cross-site post), a small body, at most CLIENT_LIMIT reports a minute from one
 * client (by the keyed hash of its address, never the address) and GLOBAL_LIMIT from all, so
 * a broken release or a hostile client cannot flood the tracker. A report is checked against
 * the reporter's shape, turned into a Sentry event, scrubbed like the server's own, and sent
 * after the response. The answer is the same 202 whether it was sent or dropped as not ours.
 */

export const MAX_REPORT_BYTES = 8 * 1024;
export const CLIENT_LIMIT = { max: 10, windowMs: 60_000 };
export const GLOBAL_LIMIT = { max: 120, windowMs: 60_000 };

/** A fixed-window counter in this process's memory: reports need no shared, durable limit. */
export function createWindowLimiter(rule: { max: number; windowMs: number }, maxKeys = 10_000) {
	const windows = new Map<string, { start: number; count: number }>();
	return (key: string, now = Date.now()): boolean => {
		let window = windows.get(key);
		if (!window || now - window.start >= rule.windowMs) {
			if (!window && windows.size >= maxKeys) {
				for (const [stale, entry] of windows) {
					if (now - entry.start >= rule.windowMs) windows.delete(stale);
				}
				// Still full of live windows: refuse rather than grow without bound.
				if (windows.size >= maxKeys) return false;
			}
			window = { start: now, count: 0 };
			windows.set(key, window);
		}
		window.count += 1;
		return window.count <= rule.max;
	};
}

export interface RelayDeps {
	config?: MonitoringConfig | null;
	/** Sends an event (the DSN's envelope endpoint); awaited after the response. */
	send?: (event: Event, dsn: string) => Promise<unknown>;
	/** Runs a task after the response (Next.js `after`); unset: awaited before answering. */
	defer?: (task: () => Promise<unknown>) => void;
	clientLimiter?: (key: string) => boolean;
	globalLimiter?: (key: string) => boolean;
	env?: Record<string, string | undefined>;
}

const defaultClientLimiter = createWindowLimiter(CLIENT_LIMIT);
const defaultGlobalLimiter = createWindowLimiter(GLOBAL_LIMIT, 1);
let scrubber: ReturnType<typeof createScrubber> | undefined;

const noStore = { "cache-control": "no-store" };
const answer = (status: number) => new Response(null, { status, headers: noStore });

/** The site's origins: APP_URL's, and the one the request reached (a development host). */
function origins(request: Request, env: Record<string, string | undefined>): string[] {
	const found: string[] = [];
	for (const url of [env.APP_URL, request.url]) {
		try {
			if (url) found.push(new URL(url).origin);
		} catch {
			// Not a URL.
		}
	}
	return [...new Set(found)];
}

export async function relayBrowserError(request: Request, deps: RelayDeps = {}): Promise<Response> {
	const env = deps.env ?? process.env;
	const config = deps.config === undefined ? monitoringConfig(env) : deps.config;
	if (!config?.browserErrors) return answer(404);
	const crossSite = refuseCrossSite(request);
	if (crossSite) return crossSite;
	const body = await readBodyCapped(request, MAX_REPORT_BYTES);
	if (!body) return answer(413);
	const clientKey = clientRateLimitKey("monitoring", request.headers, {
		RATE_LIMIT_KEY: env.RATE_LIMIT_KEY,
		TRUSTED_PROXY_COUNT: env.TRUSTED_PROXY_COUNT,
	});
	if (!(deps.clientLimiter ?? defaultClientLimiter)(clientKey)) return answer(429);
	if (!(deps.globalLimiter ?? defaultGlobalLimiter)("all")) return answer(429);
	let json: unknown;
	try {
		json = JSON.parse(new TextDecoder().decode(body));
	} catch {
		return answer(400);
	}
	const report = parseBrowserReport(json);
	if (!report) return answer(400);
	const [origin = "", ...otherOrigins] = origins(request, env);
	const event = browserEvent(report, {
		origin,
		otherOrigins,
		userAgent: request.headers.get("user-agent"),
		config,
	});
	if (event) {
		scrubber ??= createScrubber({ pathSegments: monitoringPathSegments() });
		const scrubbed = scrubber(event);
		const send = deps.send ?? ((item: Event, dsn: string) => forwardEvent(item, dsn));
		const task = () => send(scrubbed, config.dsn);
		if (deps.defer) deps.defer(task);
		else await task();
	}
	return answer(202);
}
