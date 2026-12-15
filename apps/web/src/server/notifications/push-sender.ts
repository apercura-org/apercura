import { buildPushPayload } from "@block65/webcrypto-web-push";
import type { VapidKeys } from "./config";
import { allowedPushEndpoint } from "./push-endpoint";

/** One encrypted message for one browser. */
export interface PushMessage {
	endpoint: string;
	p256dh: string;
	auth: string;
	/** JSON read by the service worker (src/app/pro-sw.js). */
	payload: string;
	urgent: boolean;
}

export interface PushAnswer {
	status: number;
	/** What the service asks to wait before trying again, when it says so. */
	retryAfterMs: number | null;
}

/** Sends one message; throws when no answer came back (network, timeout). */
export type PushSender = (message: PushMessage) => Promise<PushAnswer>;

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** Past a day, the notification waits in the app only: an old alert helps nobody. */
export const PUSH_TTL_MS = 24 * 3_600_000;
const TIMEOUT_MS = 10_000;

/** Seconds, or a date (RFC 9110 § 10.2.3). */
function retryAfter(value: string | null, nowMs: number): number | null {
	if (!value) return null;
	const ms = /^\d+$/.test(value.trim()) ? Number(value) * 1_000 : Date.parse(value) - nowMs;
	return Number.isFinite(ms) && ms > 0 ? ms : null;
}

/**
 * Sender to the browsers' push services: encrypted for the browser (RFC 8291), signed with the
 * VAPID keys (RFC 8292). The endpoint is checked again here, the last step before the request,
 * and a redirect is an answer like any other, never followed: it could lead anywhere.
 */
export function webPushSender(
	vapid: VapidKeys,
	options: { fetch?: Fetch; timeoutMs?: number } = {},
): PushSender {
	const request = options.fetch ?? fetch;
	return async (message) => {
		const url = allowedPushEndpoint(message.endpoint);
		if (!url) throw new ForbiddenEndpointError();
		const { headers, method, body } = await buildPushPayload(
			{
				data: message.payload,
				options: { ttl: PUSH_TTL_MS / 1_000, urgency: message.urgent ? "high" : "normal" },
			},
			{
				endpoint: url.href,
				expirationTime: null,
				keys: { p256dh: message.p256dh, auth: message.auth },
			},
			vapid,
		);
		// `fetch` computes the length itself, and refuses one it did not compute in some runtimes.
		const { "content-length": _, ...rest } = headers as Record<string, string>;
		const response = await request(url.href, {
			method: method.toUpperCase(),
			headers: rest,
			body: body as BodyInit,
			redirect: "manual",
			signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS),
		});
		await response.body?.cancel();
		return {
			status: response.status,
			retryAfterMs: retryAfter(response.headers.get("retry-after"), Date.now()),
		};
	};
}

/** The endpoint is not on a push service this server may call: never retried. */
export class ForbiddenEndpointError extends Error {
	constructor() {
		super("Endpoint outside the known push services");
		this.name = "ForbiddenEndpointError";
	}
}
