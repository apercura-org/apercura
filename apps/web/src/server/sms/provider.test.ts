import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { serverMonthlyCap, smsConfig, smsEnabled } from "./config";
import { configuredProvider, type ReportRequest, SmsError } from "./provider";

const GATEWAY = {
	SMS_PROVIDER: "gateway",
	SMS_GATEWAY_URL: "https://sms.example.org/messages",
	SMS_GATEWAY_SECRET: "g".repeat(32),
};
const OVH = {
	SMS_PROVIDER: "ovhcloud",
	SMS_OVH_CLIENT_ID: "client-id",
	SMS_OVH_CLIENT_SECRET: "client-secret",
	SMS_OVH_SERVICE_NAME: "sms-xx00000-1",
	SMS_OVH_SENDER: "CABINET",
	SMS_OVH_REPORT_KEY: "r".repeat(32),
};
const asEnv = (values: Record<string, string>) => values as unknown as NodeJS.ProcessEnv;
const REFERENCE = "0b9a1c5e-3f0a-4c3e-9d43-5f5b1f0c7a11";
const MESSAGE = { to: "+33612345678", text: "Rappel : santé", reference: REFERENCE };
const NOW = Date.parse("2026-12-14T09:00:00Z");

function providerOf(values: Record<string, string>) {
	const provider = configuredProvider(asEnv(values));
	if (!provider) throw new Error("No provider");
	return provider;
}

/** Stands in for the provider's server and keeps what it was sent. */
function answering(answer: () => Response | Promise<Response>) {
	const fetched = vi.fn((_url: string, _init: RequestInit) => Promise.resolve().then(answer));
	vi.stubGlobal("fetch", fetched);
	return {
		fetched,
		request() {
			const [url, init] = fetched.mock.calls[0] ?? [];
			return {
				url,
				redirect: init?.redirect,
				headers: new Headers(init?.headers),
				body: String(init?.body),
			};
		},
	};
}

async function failureOf(promise: Promise<unknown>) {
	const error = await promise.then(
		() => null,
		(reason: unknown) => reason,
	);
	expect(error).toBeInstanceOf(SmsError);
	const { failure, code } = error as SmsError;
	return { failure, code };
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("configuration", () => {
	it("is off without the flag, the booking, or a complete provider", () => {
		const on = { FEATURE_BOOKING: "true", FEATURE_SMS: "true", ...GATEWAY };
		expect(smsEnabled(asEnv(on))).toBe(true);
		expect(smsEnabled(asEnv({ ...on, FEATURE_SMS: "false" }))).toBe(false);
		expect(smsEnabled(asEnv({ ...on, FEATURE_BOOKING: "" }))).toBe(false);
		expect(smsEnabled(asEnv({ ...on, SMS_PROVIDER: "" }))).toBe(false);
		expect(smsEnabled(asEnv({ ...on, SMS_PROVIDER: "other" }))).toBe(false);
		expect(smsEnabled(asEnv({ ...on, SMS_GATEWAY_SECRET: "" }))).toBe(false);
		expect(configuredProvider(asEnv({}))).toBeNull();
	});

	it.each(Object.keys(OVH).filter((name) => name !== "SMS_OVH_REPORT_KEY"))(
		"needs %s for OVHcloud",
		(name) => {
			expect(smsConfig(asEnv(OVH))?.provider).toBe("ovhcloud");
			expect(smsConfig(asEnv({ ...OVH, [name]: "" }))).toBeNull();
		},
	);

	it("falls back to the default cap on a value out of bounds", () => {
		expect(serverMonthlyCap(asEnv({}))).toBe(500);
		expect(serverMonthlyCap(asEnv({ SMS_MONTHLY_CAP: "50" }))).toBe(50);
		for (const value of ["0", "-1", "1.5", "many", "100001"]) {
			expect(serverMonthlyCap(asEnv({ SMS_MONTHLY_CAP: value }))).toBe(500);
		}
	});
});

describe("gateway", () => {
	const provider = providerOf(GATEWAY);

	it("posts the message with a signature its receiver can check", async () => {
		const server = answering(() => Response.json({ id: 42 }));
		expect(await provider.send(MESSAGE)).toEqual({ providerMessageId: "42" });
		const { url, redirect, headers, body } = server.request();
		expect(url).toBe(GATEWAY.SMS_GATEWAY_URL);
		expect(redirect).toBe("manual");
		expect(JSON.parse(body)).toEqual(MESSAGE);
		// Computed as docs/sms.md says it, not with our own function.
		expect(headers.get("x-apercura-signature")).toBe(
			createHmac("sha256", GATEWAY.SMS_GATEWAY_SECRET)
				.update(`${headers.get("x-apercura-timestamp")}.${body}`)
				.digest("hex"),
		);
	});

	it.each([
		["nothing", () => new Response(null, { status: 204 })],
		["a page", () => new Response("<html></html>")],
		["no number", () => Response.json({ ok: true })],
	])("takes a 2xx with %s for a message taken", async (_name, answer) => {
		answering(answer);
		expect(await provider.send(MESSAGE)).toEqual({ providerMessageId: null });
	});

	it.each([
		[401, "retry"],
		[402, "retry"],
		[403, "retry"],
		[404, "retry"],
		[429, "retry"],
		[503, "retry"],
		[302, "refused"],
		[400, "refused"],
		[422, "refused"],
		// It may have left before these: never sent again.
		[500, "unknown"],
		[502, "unknown"],
		[504, "unknown"],
	])("reads %i as “%s”", async (status, failure) => {
		answering(() => new Response("+33612345678 refused", { status }));
		expect(await failureOf(provider.send(MESSAGE))).toEqual({ failure, code: `HTTP_${status}` });
	});

	it("tells a connection refused from an answer that never came", async () => {
		answering(() => {
			throw new TypeError("fetch failed", {
				cause: Object.assign(new Error("connect"), { code: "ECONNREFUSED" }),
			});
		});
		expect(await failureOf(provider.send(MESSAGE))).toEqual({
			failure: "retry",
			code: "UNREACHABLE",
		});
		for (const error of [
			new DOMException("The operation timed out", "TimeoutError"),
			new TypeError("fetch failed", {
				cause: Object.assign(new Error("reset"), { code: "ECONNRESET" }),
			}),
		]) {
			answering(() => {
				throw error;
			});
			expect(await failureOf(provider.send(MESSAGE))).toEqual({
				failure: "unknown",
				code: "NO_ANSWER",
			});
		}
	});

	function report(
		payload: unknown,
		change: { secret?: string; at?: number; headers?: Record<string, string> } = {},
	): ReportRequest {
		const body = typeof payload === "string" ? payload : JSON.stringify(payload);
		const timestamp = String(Math.floor((change.at ?? NOW) / 1000));
		return {
			method: "POST",
			query: new URLSearchParams(),
			headers: new Headers(
				change.headers ?? {
					"x-apercura-timestamp": timestamp,
					"x-apercura-signature": createHmac("sha256", change.secret ?? GATEWAY.SMS_GATEWAY_SECRET)
						.update(`${timestamp}.${body}`)
						.digest("hex"),
				},
			),
			body,
		};
	}

	it("reads a signed report", () => {
		for (const status of ["delivered", "undelivered"]) {
			expect(provider.readReport(report({ reference: REFERENCE, status }), NOW)).toEqual({
				kind: "report",
				report: { message: { reference: REFERENCE }, status },
			});
		}
		expect(provider.readReport(report({ reference: REFERENCE, status: "queued" }), NOW)).toEqual({
			kind: "pending",
		});
	});

	it("refuses a wrong, missing or old signature, and a body changed after it", () => {
		const payload = { reference: REFERENCE, status: "delivered" };
		const signed = report(payload);
		for (const request of [
			report(payload, { secret: "x".repeat(32) }),
			report(payload, { headers: {} }),
			report(payload, { at: NOW - 6 * 60_000 }),
			report(payload, { at: NOW + 6 * 60_000 }),
			{ ...signed, body: signed.body.replace("delivered", "undelivered") },
		]) {
			expect(provider.readReport(request, NOW)).toEqual({ kind: "unsigned" });
		}
	});

	it("says a signed report it cannot read is invalid", () => {
		for (const payload of ["not json", {}, { reference: "1", status: "delivered" }]) {
			expect(provider.readReport(report(payload), NOW)).toEqual({ kind: "invalid" });
		}
		expect(
			provider.readReport(
				{ ...report({ reference: REFERENCE, status: "delivered" }), method: "GET" },
				NOW,
			),
		).toEqual({ kind: "invalid" });
	});
});

describe("OVHcloud", () => {
	const provider = providerOf(OVH);
	const TOKEN_URL = "https://www.ovh.com/auth/oauth2/token";
	const JOBS_URL = "https://eu.api.ovh.com/v1/sms/sms-xx00000-1/jobs";
	const taken = () => Response.json({ ids: [123456], invalidReceivers: [] });
	const tokenNamed = (access_token: string, expires_in = 3599) =>
		Response.json({ access_token, token_type: "Bearer", expires_in, scope: "all" });

	/** Stands in for OVHcloud: each token asked for is `token-1`, `token-2`… */
	function ovhAnswering(
		job: (authorization: string | null) => Response,
		token: (name: string) => Response = tokenNamed,
	) {
		const calls: { url: string; init: RequestInit; authorization: string | null }[] = [];
		const to = (url: string) => calls.filter((call) => call.url === url);
		vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
			const authorization = new Headers(init.headers).get("authorization");
			calls.push({ url, init, authorization });
			return url === TOKEN_URL ? token(`token-${to(TOKEN_URL).length}`) : job(authorization);
		});
		return { calls, tokens: () => to(TOKEN_URL), jobs: () => to(JOBS_URL) };
	}

	afterEach(() => {
		vi.useRealTimers();
	});

	it("exchanges its credentials for a token, and posts one job without a STOP line", async () => {
		const server = ovhAnswering(taken);
		expect(await providerOf(OVH).send(MESSAGE)).toEqual({ providerMessageId: "123456" });
		expect(server.calls.map(({ url }) => url)).toEqual([TOKEN_URL, JOBS_URL]);
		const [token] = server.tokens();
		expect(Object.fromEntries(new URLSearchParams(String(token?.init.body)))).toEqual({
			grant_type: "client_credentials",
			client_id: "client-id",
			client_secret: "client-secret",
			scope: "all",
		});
		expect(token?.init.redirect).toBe("manual");
		const [job] = server.jobs();
		expect(job?.authorization).toBe("Bearer token-1");
		expect(job?.init.redirect).toBe("manual");
		expect(JSON.parse(String(job?.init.body))).toMatchObject({
			message: MESSAGE.text,
			receivers: [MESSAGE.to],
			sender: "CABINET",
			noStopClause: true,
			coding: "7bit",
		});
		// The secret goes to the token address only.
		expect(JSON.stringify(job)).not.toContain("client-secret");
	});

	it("keeps the token until a minute before it expires", async () => {
		vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
		const server = ovhAnswering(taken);
		const sender = providerOf(OVH);
		await sender.send(MESSAGE);
		vi.setSystemTime(NOW + 3538_000);
		await sender.send(MESSAGE);
		expect(server.tokens()).toHaveLength(1);
		vi.setSystemTime(NOW + 3539_000);
		await sender.send(MESSAGE);
		expect(server.tokens()).toHaveLength(2);
		expect(server.jobs().map(({ authorization }) => authorization)).toEqual([
			"Bearer token-1",
			"Bearer token-1",
			"Bearer token-2",
		]);
	});

	it("asks for one new token on a 401, and for no more", async () => {
		const withdrawn = ovhAnswering((authorization) =>
			authorization === "Bearer token-1" ? new Response(null, { status: 401 }) : taken(),
		);
		expect(await providerOf(OVH).send(MESSAGE)).toEqual({ providerMessageId: "123456" });
		expect(withdrawn.tokens()).toHaveLength(2);
		expect(withdrawn.jobs()).toHaveLength(2);

		const refusing = ovhAnswering(() => new Response(null, { status: 401 }));
		expect(await failureOf(providerOf(OVH).send(MESSAGE))).toEqual({
			failure: "retry",
			code: "HTTP_401",
		});
		expect(refusing.tokens()).toHaveLength(2);
		expect(refusing.jobs()).toHaveLength(2);
	});

	it.each([
		[403, "retry"],
		[500, "unknown"],
	])("sends the job once only on a %i", async (status, failure) => {
		const server = ovhAnswering(() => new Response(null, { status }));
		expect(await failureOf(providerOf(OVH).send(MESSAGE))).toEqual({
			failure,
			code: `HTTP_${status}`,
		});
		expect(server.tokens()).toHaveLength(1);
		expect(server.jobs()).toHaveLength(1);
	});

	it.each([
		["a refusal", () => new Response("client-secret", { status: 401 }), "TOKEN_HTTP_401"],
		["an error", () => new Response(null, { status: 500 }), "TOKEN_HTTP_500"],
		["a redirect", () => new Response(null, { status: 302 }), "TOKEN_HTTP_302"],
		["a page", () => new Response("<html></html>"), "TOKEN_INVALID"],
		["a token no header can hold", () => tokenNamed("a\nb"), "TOKEN_INVALID"],
		[
			"no answer",
			() => {
				throw new DOMException("The operation timed out", "TimeoutError");
			},
			"TOKEN_UNREACHABLE",
		],
	])("tries again later when the token request gets %s", async (_name, token, code) => {
		const server = ovhAnswering(taken, token);
		expect(await failureOf(providerOf(OVH).send(MESSAGE))).toEqual({ failure: "retry", code });
		expect(server.jobs()).toHaveLength(0);
	});

	it("says a number OVHcloud does not accept is refused for good", async () => {
		ovhAnswering(() => Response.json({ ids: [], invalidReceivers: [MESSAGE.to] }));
		expect(await failureOf(providerOf(OVH).send(MESSAGE))).toEqual({
			failure: "refused",
			code: "INVALID_NUMBER",
		});
	});

	const report = (query: Record<string, string>): ReportRequest => ({
		method: "GET",
		query: new URLSearchParams({ key: OVH.SMS_OVH_REPORT_KEY, ...query }),
		headers: new Headers(),
		body: "",
	});

	it("reads the state of a message", () => {
		const message = { providerMessageId: "123456" };
		const read = (query: Record<string, string>) =>
			provider.readReport(report({ id: "123456", ...query }), NOW);
		expect(read({ ptt: "4", description: "1" })).toEqual({
			kind: "report",
			report: { message, status: "delivered" },
		});
		expect(read({ ptt: "21", description: "2" })).toEqual({
			kind: "report",
			report: { message, status: "undelivered" },
		});
		// A code its documentation does not list goes by the state.
		expect(read({ ptt: "999", description: "16" })).toEqual({
			kind: "report",
			report: { message, status: "undelivered" },
		});
		expect(read({ ptt: "999", description: "1" })).toEqual({ kind: "pending" });
		expect(read({ ptt: "3", description: "4" })).toEqual({ kind: "pending" });
		expect(read({ ptt: "x" })).toEqual({ kind: "invalid" });
		expect(provider.readReport(report({ ptt: "4" }), NOW)).toEqual({ kind: "invalid" });
	});

	it("refuses a report without its key, with another one, or when none is set", () => {
		const unsigned = { kind: "unsigned" };
		const query = { id: "123456", ptt: "4" };
		expect(provider.readReport(report({ ...query, key: "x".repeat(32) }), NOW)).toEqual(unsigned);
		expect(provider.readReport(report({ ...query, key: "" }), NOW)).toEqual(unsigned);
		const keyless = providerOf({ ...OVH, SMS_OVH_REPORT_KEY: "" });
		expect(keyless.readReport(report(query), NOW)).toEqual(unsigned);
		expect(keyless.readReport(report({ ...query, key: "" }), NOW)).toEqual(unsigned);
	});
});
