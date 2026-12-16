/**
 * Requests to Google and Microsoft: always the same few https origins, whatever an answer says. A
 * request that is refused for a moment (429, 5xx, no answer) is tried again after the delay the
 * server asks for, or an exponential one. Nothing of a request or an answer reaches an error: they
 * hold tokens and events.
 */
import { SYNC_LIMITS } from "../config";
import { CalendarSyncError } from "../errors";
import { ACCOUNT_LIMITS } from "./config";

const ORIGINS = new Set([
	"https://oauth2.googleapis.com",
	"https://www.googleapis.com",
	"https://login.microsoftonline.com",
	"https://graph.microsoft.com",
]);

/** The outside world as this module sees it; the tests replace it, nothing else does. */
export interface ProviderNetwork {
	fetch: (url: string, init: RequestInit) => Promise<Response>;
	sleep: (ms: number) => Promise<void>;
}

const internet: ProviderNetwork = {
	fetch: (url, init) => fetch(url, init),
	sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

let current = internet;

/** Replaces the network for the whole process (tests); `undefined` restores it. */
export function configureProviderNetwork(network: ProviderNetwork | undefined) {
	current = network ?? internet;
}

export interface ProviderRequest {
	method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
	headers?: Record<string, string>;
	json?: unknown;
	form?: Record<string, string>;
	/** Instant after which the caller has no use for the answer (epoch milliseconds). */
	deadlineMs?: number;
	/** False for a request that must not be repeated (a one-time code, a new calendar). */
	repeatable?: boolean;
}

export interface ProviderAnswer {
	status: number;
	/** The parsed JSON, or null. */
	body: unknown;
}

/** The error behind an answer that is not the expected one. */
export function refusal(answer?: ProviderAnswer): CalendarSyncError {
	const status = answer?.status;
	if (status === 403) return new CalendarSyncError("SYNC_AUTH_FAILED");
	if (status === 404 || status === 410) return new CalendarSyncError("SYNC_NOT_A_CALENDAR");
	return new CalendarSyncError("SYNC_UNREACHABLE");
}

/** A field of a JSON object, whatever the value really is. */
export function field(value: unknown, name: string): unknown {
	return typeof value === "object" && value !== null
		? (value as Record<string, unknown>)[name]
		: undefined;
}

export const textField = (value: unknown, name: string): string | null => {
	const found = field(value, name);
	return typeof found === "string" && found !== "" ? found : null;
};

export const listField = (value: unknown, name: string): unknown[] => {
	const found = field(value, name);
	return Array.isArray(found) ? found : [];
};

export async function providerRequest(
	url: string,
	request: ProviderRequest = {},
): Promise<ProviderAnswer> {
	if (!ORIGINS.has(new URL(url).origin)) throw new CalendarSyncError("SYNC_ADDRESS_REFUSED");
	const deadlineMs = request.deadlineMs ?? Date.now() + SYNC_LIMITS.readTimeoutMs;
	for (let attempt = 1; ; attempt += 1) {
		const answer = await send(url, request, deadlineMs);
		if (answer && !isBusy(answer)) return answer;
		const asked = answer?.retryAfterMs ?? null;
		const waitMs = Math.max(asked ?? 0, backoff(attempt));
		if (
			request.repeatable === false ||
			attempt >= ACCOUNT_LIMITS.attempts ||
			waitMs > ACCOUNT_LIMITS.maxWaitMs ||
			Date.now() + waitMs >= deadlineMs
		) {
			throw new CalendarSyncError("SYNC_UNREACHABLE", asked ?? undefined);
		}
		await current.sleep(waitMs);
	}
}

/** 500 ms, then a second, up to half as much again so that a thousand links do not line up. */
const backoff = (attempt: number) => 500 * 2 ** (attempt - 1) * (1 + Math.random() / 2);

/**
 * Google also says "too many requests" with a 403
 * (https://developers.google.com/workspace/calendar/api/guides/errors).
 */
const RATE_REASONS = new Set(["rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded"]);

function isBusy({ status, body }: ProviderAnswer): boolean {
	if (status === 429 || status >= 500) return true;
	return (
		status === 403 &&
		listField(field(body, "error"), "errors").some((error) =>
			RATE_REASONS.has(textField(error, "reason") ?? ""),
		)
	);
}

/** Seconds, or a date (RFC 9110, section 10.2.3). */
export function retryAfter(value: string | null, nowMs: number): number | null {
	if (!value) return null;
	const ms = /^\d+$/.test(value.trim()) ? Number(value) * 1000 : new Date(value).getTime() - nowMs;
	return Number.isFinite(ms) ? Math.min(Math.max(ms, 0), ACCOUNT_LIMITS.maxRetryAfterMs) : null;
}

/** One try; null when nobody answered. */
async function send(
	url: string,
	request: ProviderRequest,
	deadlineMs: number,
): Promise<(ProviderAnswer & { retryAfterMs: number | null }) | null> {
	const timeoutMs = Math.min(SYNC_LIMITS.requestTimeoutMs, deadlineMs - Date.now());
	if (timeoutMs <= 0) throw new CalendarSyncError("SYNC_UNREACHABLE");
	const body =
		request.form !== undefined
			? new URLSearchParams(request.form).toString()
			: request.json !== undefined
				? JSON.stringify(request.json)
				: null;
	try {
		const response = await current.fetch(url, {
			method: request.method ?? "GET",
			headers: {
				accept: "application/json",
				...(request.form ? { "content-type": "application/x-www-form-urlencoded" } : {}),
				...(request.json !== undefined ? { "content-type": "application/json" } : {}),
				...request.headers,
			},
			body,
			// A token never follows a redirect, and no answer is kept by a cache of the framework.
			redirect: "error",
			cache: "no-store",
			signal: AbortSignal.timeout(timeoutMs),
		});
		return {
			status: response.status,
			body: parse(await readText(response)),
			retryAfterMs: retryAfter(response.headers.get("retry-after"), Date.now()),
		};
	} catch (error) {
		if (error instanceof CalendarSyncError) throw error;
		return null;
	}
}

async function readText(response: Response): Promise<string> {
	if (!response.body) return "";
	const chunks: Uint8Array[] = [];
	let size = 0;
	for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
		size += chunk.length;
		if (size > SYNC_LIMITS.maxBytes) throw new CalendarSyncError("SYNC_TOO_LARGE");
		chunks.push(chunk);
	}
	return new TextDecoder().decode(Buffer.concat(chunks));
}

function parse(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}
