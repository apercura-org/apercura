import { createHash, timingSafeEqual } from "node:crypto";
import { smsLength } from "@apercura/core/sms";
import { z } from "zod";
import { type OvhConfig, SMS_LIMITS } from "./config";
import { SmsError, type SmsProvider } from "./provider";
import { postMessage } from "./request";

/*
 * OVHcloud's SMS API. The documentation these lines follow (read in December 2026):
 * - the access token of a service account, "How to use service accounts to connect to OVHcloud
 *   APIs" (OAuth2 client credentials, then `Authorization: Bearer`):
 *   https://github.com/ovh/docs/blob/develop/pages/account_and_service_management/account_information/authenticate-api-with-service-account/guide.en-gb.md
 * - the one right the account needs, `sms:apiovh:jobs/create`, the values of `coding` and the unit
 *   of `validityPeriod` (minutes): the API's own description, https://eu.api.ovh.com/v1/sms.json;
 * - `POST /sms/{serviceName}/jobs`, its parameters and its answer (`ids`, `invalidReceivers`):
 *   https://github.com/ovh/docs/tree/develop/pages/web_cloud/messaging/sms (`api_sms_cookbook` and
 *   `envoyer_des_sms_avec_lapi_ovh_en_nodejs`);
 * - the format of the numbers (`+33612345678`), and why a sender is needed: "It is not possible to
 *   send an SMS containing a URL via a short number",
 *   https://docs.ovhcloud.com/en/guides/web-cloud/messaging/sms/faq-sms;
 * - the delivery reports' callback and its codes, `tout_savoir_sur_les_utilisateurs_sms`, step 5.
 * No message has been sent with a real account yet (docs/sms.md).
 */

const API = "https://eu.api.ovh.com/v1";
const TOKEN_URL = "https://www.ovh.com/auth/oauth2/token";
/** A token is replaced this long before it expires. */
const TOKEN_MARGIN_MS = 60_000;

/** Twelve hours: past that, the reminder has lost its use. */
const VALIDITY_MIN = 12 * 60;

/** The characters a bearer token may hold (RFC 6750): anything else never reaches a header. */
const tokenAnswer = z.object({
	access_token: z.string().regex(/^[\w.~+/-]+=*$/),
	token_type: z.string().regex(/^bearer$/i),
	expires_in: z.number().positive(),
});

const jobAnswer = z.object({
	ids: z.array(z.union([z.number(), z.string()])),
	invalidReceivers: z.array(z.unknown()).optional(),
});

/** Codes of a report that say the message has not arrived, or that nobody knows yet. */
const PENDING_PTT = new Set(["1", "2", "3", "6"]);
const FAILED_PTT = new Set(
	[5, 8, 20, 21, 23, 24, 25, 26, 27, 28, 29, 33, 39, 73, 74, 76, 202].map(String),
);
/** The report's own state (`description`): failed, or in error and not billed. */
const FAILED_STATE = new Set(["2", "16"]);

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Compared as digests, so neither the length nor the time taken says anything of the key. */
const sameKey = (given: string, expected: string) =>
	timingSafeEqual(digest(given), digest(expected));

/**
 * Asks for an access token. Whatever goes wrong here, no message has been handed over: it can be
 * tried again. The error is a code, never OVHcloud's words nor the credentials.
 */
async function requestToken(config: Pick<OvhConfig, "clientId" | "clientSecret">) {
	let response: Response;
	try {
		response = await fetch(TOKEN_URL, {
			method: "POST",
			headers: { Accept: "application/json" },
			body: new URLSearchParams({
				grant_type: "client_credentials",
				client_id: config.clientId,
				client_secret: config.clientSecret,
				scope: "all",
			}),
			// The credentials are for this address alone.
			redirect: "manual",
			signal: AbortSignal.timeout(SMS_LIMITS.requestTimeoutMs),
		});
	} catch {
		throw new SmsError("retry", "TOKEN_UNREACHABLE");
	}
	if (!response.ok) {
		await response.body?.cancel().catch(() => undefined);
		throw new SmsError("retry", `TOKEN_HTTP_${response.status}`);
	}
	const answer = tokenAnswer.safeParse(await response.json().catch(() => null));
	if (!answer.success) throw new SmsError("retry", "TOKEN_INVALID");
	return {
		value: answer.data.access_token,
		renewAt: Date.now() + answer.data.expires_in * 1000 - TOKEN_MARGIN_MS,
	};
}

export function ovhProvider(config: OvhConfig): SmsProvider {
	// In memory only, for as long as this provider lives.
	let token: { value: string; renewAt: number } | null = null;

	async function post(url: string, body: string): Promise<unknown> {
		if (!token || Date.now() >= token.renewAt) token = await requestToken(config);
		return postMessage(url, { headers: { Authorization: `Bearer ${token.value}` }, body });
	}

	return {
		name: "ovhcloud",
		async send({ to, text }) {
			const url = `${API}/sms/${encodeURIComponent(config.serviceName)}/jobs`;
			const body = JSON.stringify({
				message: text,
				receivers: [to],
				sender: config.sender,
				// Not advertising: no "STOP" line, which the practice would pay and nobody needs here.
				noStopClause: true,
				charset: "UTF-8",
				coding: smsLength(text).encoding === "gsm7" ? "7bit" : "8bit",
				validityPeriod: VALIDITY_MIN,
			});
			const answer = jobAnswer.safeParse(
				await post(url, body).catch((error: unknown) => {
					// A 401 took nothing: the token was withdrawn early, and one new one is tried.
					if (!(error instanceof SmsError) || error.code !== "HTTP_401") throw error;
					token = null;
					return post(url, body);
				}),
			);
			if (!answer.success) return { providerMessageId: null };
			const [id] = answer.data.ids;
			if (id === undefined && (answer.data.invalidReceivers?.length ?? 0) > 0) {
				throw new SmsError("refused", "INVALID_NUMBER");
			}
			return { providerMessageId: id === undefined ? null : String(id) };
		},
		/**
		 * OVHcloud calls the address set in the customer area with the state in its query string, and
		 * documents no signature: the address itself carries a key only both sides know.
		 */
		readReport({ query }) {
			const key = query.get("key");
			if (!config.reportKey || !key || !sameKey(key, config.reportKey)) return { kind: "unsigned" };
			const id = query.get("id") ?? "";
			const ptt = query.get("ptt") ?? "";
			if (!/^\d{1,20}$/.test(id) || !/^\d{1,5}$/.test(ptt)) return { kind: "invalid" };
			const message = { providerMessageId: id };
			if (ptt === "4") return { kind: "report", report: { message, status: "delivered" } };
			if (PENDING_PTT.has(ptt)) return { kind: "pending" };
			// The documented list of codes is not complete: an unknown one counts by its state.
			return FAILED_PTT.has(ptt) || FAILED_STATE.has(query.get("description") ?? "")
				? { kind: "report", report: { message, status: "undelivered" } }
				: { kind: "pending" };
		},
	};
}
