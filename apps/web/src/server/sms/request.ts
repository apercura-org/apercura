import { SMS_LIMITS } from "./config";
import { SmsError } from "./provider";

/** Failures before any byte left: the provider never saw the message. */
const NOT_CONNECTED = new Set([
	"ECONNREFUSED",
	"ENOTFOUND",
	"EAI_AGAIN",
	"EHOSTUNREACH",
	"ENETUNREACH",
	"UND_ERR_CONNECT_TIMEOUT",
	"CERT_HAS_EXPIRED",
	"DEPTH_ZERO_SELF_SIGNED_CERT",
	"SELF_SIGNED_CERT_IN_CHAIN",
	"UNABLE_TO_VERIFY_LEAF_SIGNATURE",
	"ERR_TLS_CERT_ALTNAME_INVALID",
]);
/** Answers that say the message was not taken, for a reason the operator or time can fix. */
const NOT_NOW = new Set([401, 402, 403, 404, 429, 503]);

const MAX_ANSWER_BYTES = 64 * 1024;

function connectionCode(error: unknown): string {
	for (let current = error, depth = 0; current && depth < 5; depth += 1) {
		const code = (current as { code?: unknown }).code;
		if (typeof code === "string") return code;
		current = (current as { cause?: unknown }).cause;
	}
	return "";
}

/**
 * Posts a message to a provider and returns its answer. What decides whether a failed one may be
 * sent again is whether the provider can have taken it: a refused connection or a 429 says no, a
 * timeout, a cut connection or a 500 says nothing, and a patient gets no reminder rather than two.
 */
export async function postMessage(
	url: string,
	init: { headers: Record<string, string>; body: string },
): Promise<unknown> {
	let response: Response;
	try {
		response = await fetch(url, {
			method: "POST",
			headers: { "Content-Type": "application/json", Accept: "application/json", ...init.headers },
			body: init.body,
			// A signed request is for this address alone.
			redirect: "manual",
			signal: AbortSignal.timeout(SMS_LIMITS.requestTimeoutMs),
		});
	} catch (error) {
		throw NOT_CONNECTED.has(connectionCode(error))
			? new SmsError("retry", "UNREACHABLE")
			: new SmsError("unknown", "NO_ANSWER");
	}
	if (!response.ok) {
		await response.body?.cancel().catch(() => undefined);
		const code = `HTTP_${response.status}`;
		if (NOT_NOW.has(response.status)) throw new SmsError("retry", code);
		throw new SmsError(response.status < 500 ? "refused" : "unknown", code);
	}
	// Taken, whatever the answer says: an unreadable one only loses the provider's number for it.
	try {
		const text = await response.text();
		return text.length <= MAX_ANSWER_BYTES ? JSON.parse(text) : null;
	} catch {
		return null;
	}
}
