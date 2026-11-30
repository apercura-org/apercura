import { type AudienceConfig, type AudienceHit, audienceHit } from "~/lib/audience";
import { resolveClientIp, truncateIp, trustedProxyCount } from "./auth/client-ip";
import { fromOurPage, isLikelyBot, optedOut, ViewLimiter } from "./stats/page-views";

/*
 * The server half of the audience measurement (~/lib/audience): what `/api/pulse` forwards to
 * Umami, and how.
 *
 * Umami receives, for each page view or event, the filtered path, the referrer's origin, the
 * screen size, the language, the user agent and the visitor's address truncated to its network
 * (IPv4 /24, IPv6 /48): it derives the country, region and city and a session hash from them,
 * and stores no address (its session id is a hash salted anew every month). Umami's own
 * collection is never exposed to the browser, which only ever talks to our origin.
 */

/** The largest body read from the tracker: its beacons weigh about 150 bytes. */
export const MAX_BEACON_BYTES = 2_048;

/** At most this many beacons an hour from one network, so a script cannot flood the figures. */
const limiter = new ViewLimiter({ samePageSeconds: 0, perClientPerHour: 600, maxEntries: 50_000 });

/** Whether the request may be measured at all: our page, a browser, not opted out. */
export function measurable(headers: Headers): boolean {
	return fromOurPage(headers) && !optedOut(headers) && !isLikelyBot(headers.get("user-agent"));
}

/** The visitor's network as Umami gets it, without its prefix length (`203.0.113.0`), or null. */
export function visitorNetwork(headers: Headers, trustedProxies: unknown): string | null {
	const ip = resolveClientIp(headers.get("x-forwarded-for"), trustedProxyCount(trustedProxies));
	return truncateIp(ip)?.replace(/\/\d+$/, "") ?? null;
}

/** The body Umami's collection endpoint (`POST /api/send`) expects for a hit. */
export function umamiPayload(
	hit: AudienceHit,
	config: AudienceConfig,
	visitor: { hostname: string; userAgent: string; network: string | null },
) {
	return {
		type: "event" as const,
		payload: {
			website: config.websiteId,
			hostname: visitor.hostname,
			url: hit.path,
			// No title: a page's title says no more than its path, and a search page's would say
			// what was searched.
			title: "",
			...(hit.referrer ? { referrer: hit.referrer } : {}),
			...(hit.screen ? { screen: hit.screen } : {}),
			...(hit.language ? { language: hit.language } : {}),
			...(hit.event ? { name: hit.event.name } : {}),
			...(hit.event && "data" in hit.event ? { data: hit.event.data } : {}),
			userAgent: visitor.userAgent,
			// Umami reads the address from the payload rather than its own proxy headers, which
			// would only name this server.
			...(visitor.network ? { ip: visitor.network } : {}),
		},
	};
}

/**
 * What to forward for a beacon, or null to drop it: not measurable, over the limit, not one of
 * our pages or events.
 */
export function beaconToForward(
	headers: Headers,
	body: unknown,
	config: AudienceConfig,
	options: { appUrl: string | undefined; trustedProxies: unknown; nowMs?: number },
) {
	if (!measurable(headers)) return null;
	let hostname: string | null = null;
	try {
		hostname = options.appUrl ? new URL(options.appUrl).host : null;
	} catch {
		hostname = null;
	}
	const hit = audienceHit(body, hostname);
	if (!hit) return null;
	const network = visitorNetwork(headers, options.trustedProxies);
	if (network && !limiter.allow(network, 0, options.nowMs ?? Date.now())) return null;
	return umamiPayload(hit, config, {
		hostname: hostname ?? headers.get("host") ?? "localhost",
		userAgent: headers.get("user-agent") ?? "",
		network,
	});
}

/** Sends a hit to Umami. Never throws: a measurement that fails is a measurement lost. */
export async function sendToUmami(
	config: AudienceConfig,
	payload: ReturnType<typeof umamiPayload>,
	fetchImpl: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<boolean> {
	try {
		const response = await fetchImpl(`${config.url}/api/send`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				// Umami answers a bot's user agent without recording anything: it must see the
				// visitor's, here and in the payload.
				"User-Agent": payload.payload.userAgent,
			},
			body: JSON.stringify(payload),
			signal: AbortSignal.timeout(3_000),
			cache: "no-store",
		});
		await response.body?.cancel();
		return response.ok;
	} catch {
		return false;
	}
}
