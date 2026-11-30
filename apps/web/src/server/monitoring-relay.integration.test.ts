/**
 * The browser error relay end to end, without a database: real requests to the route's
 * handler, the real scrubber and envelope transport, and a local HTTP server standing in for
 * Bugsink, so the test sees exactly what would be stored.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { monitoringConfig } from "@apercura/monitoring";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
	CLIENT_LIMIT,
	createWindowLimiter,
	MAX_REPORT_BYTES,
	relayBrowserError,
} from "./monitoring-relay";

const APP_URL = "https://annuaire.example.org";
const SECRETS = {
	patientName: "Jeanne Dupont-Moreau",
	email: "jeanne.dupont@example.test",
	phone: "+33612345678",
	note: "second opinion on her chemotherapy",
	token: "eyJhbGciOiJIUzI1NiJ9.c2Vzc2lvbi10b2tlbg.dGVzdA",
	rpps: "10101234567",
};

let server: Server;
let dsn: string;
const stored: string[] = [];

beforeAll(async () => {
	server = createServer((request, response) => {
		let body = "";
		request.on("data", (chunk) => {
			body += chunk;
		});
		request.on("end", () => {
			stored.push(`${request.url}\n${body}`);
			response.writeHead(200).end("{}");
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	dsn = `http://abc123@127.0.0.1:${(server.address() as AddressInfo).port}/4`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
	stored.length = 0;
});

const env = () => ({
	APP_URL,
	SENTRY_DSN: dsn,
	SOURCE_COMMIT: "0781a779",
	TRUSTED_PROXY_COUNT: "1",
});

function post(body: unknown, headers: Record<string, string> = {}) {
	return new Request(`${APP_URL}/api/monitoring/error`, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			"sec-fetch-site": "same-origin",
			"x-forwarded-for": "198.51.100.7",
			"user-agent": "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
			cookie: `__Secure-better-auth.session_token=${SECRETS.token}`,
			...headers,
		},
		body: typeof body === "string" ? body : JSON.stringify(body),
	});
}

const leakyReport = () => ({
	kind: "error",
	type: "Error",
	value: `Could not book for ${SECRETS.patientName} (${SECRETS.email}, ${SECRETS.phone}): ${SECRETS.note}`,
	stack: `Error: ${SECRETS.email}
    at submit (${APP_URL}/_next/static/chunks/app-123.js?token=${SECRETS.token}:1:2345)
    at chrome-extension://abcdef/${encodeURIComponent(SECRETS.patientName)}.js:3:4`,
	path: `/fr/praticien/jeanne-dupont-${SECRETS.rpps}`,
});

describe("/api/monitoring/error", () => {
	it("scrubs a report before it reaches the tracker", async () => {
		const response = await relayBrowserError(post(leakyReport()), {
			env: env(),
			clientLimiter: () => true,
			globalLimiter: () => true,
		});
		expect(response.status).toBe(202);
		expect(stored).toHaveLength(1);
		const [envelope = ""] = stored;
		for (const secret of Object.values(SECRETS)) expect(envelope).not.toContain(secret);
		expect(envelope).not.toContain("198.51.100.7");
		expect(envelope).toMatch(/^\/api\/4\/envelope\/\?/);
		const event = JSON.parse(envelope.split("\n")[3] ?? "{}");
		expect(event).toMatchObject({
			platform: "javascript",
			release: "0781a779",
			user: { ip_address: null },
			request: { url: `${APP_URL}/fr/praticien/:x` },
			tags: { runtime: "browser", kind: "error" },
			contexts: { browser: { name: "Firefox", version: "133" } },
			exception: {
				values: [
					{
						type: "Error",
						value: "[redacted]",
						stacktrace: {
							frames: [
								{ filename: "<external>", in_app: false },
								{
									filename: "/_next/static/chunks/app-123.js",
									function: "submit",
									lineno: 1,
									colno: 2345,
								},
							],
						},
					},
				],
			},
		});
		expect(event.request).not.toHaveProperty("headers");
	});

	it("rate-limits each client, then everyone, with the same limiter as production", async () => {
		const clientLimiter = createWindowLimiter(CLIENT_LIMIT);
		const statuses: number[] = [];
		for (let i = 0; i < CLIENT_LIMIT.max + 2; i += 1) {
			const report = { ...leakyReport(), value: `E_${i}` };
			statuses.push(
				(
					await relayBrowserError(post(report), {
						env: env(),
						clientLimiter,
						globalLimiter: () => true,
					})
				).status,
			);
		}
		expect(statuses.filter((status) => status === 202)).toHaveLength(CLIENT_LIMIT.max);
		expect(statuses.slice(-2)).toEqual([429, 429]);
		expect(stored).toHaveLength(CLIENT_LIMIT.max);
		// Another client still gets through, until the global limit.
		const other = post(leakyReport(), { "x-forwarded-for": "203.0.113.9" });
		expect(
			(await relayBrowserError(other, { env: env(), clientLimiter, globalLimiter: () => true }))
				.status,
		).toBe(202);
		const globalLimiter = createWindowLimiter({ max: 1, windowMs: 60_000 }, 1);
		const third = () => post(leakyReport(), { "x-forwarded-for": "192.0.2.1" });
		expect((await relayBrowserError(third(), { env: env(), globalLimiter })).status).toBe(202);
		expect((await relayBrowserError(third(), { env: env(), globalLimiter })).status).toBe(429);
	});

	it("refuses cross-site posts, large or malformed bodies, and drops reports that are not ours", async () => {
		const deps = { env: env(), clientLimiter: () => true, globalLimiter: () => true };
		expect(
			(await relayBrowserError(post(leakyReport(), { "sec-fetch-site": "cross-site" }), deps))
				.status,
		).toBe(403);
		expect((await relayBrowserError(post("x".repeat(MAX_REPORT_BYTES + 1)), deps)).status).toBe(
			413,
		);
		expect((await relayBrowserError(post("{not json"), deps)).status).toBe(400);
		expect((await relayBrowserError(post({ ...leakyReport(), kind: "log" }), deps)).status).toBe(
			400,
		);
		const extension = { ...leakyReport(), stack: "at chrome-extension://abc/x.js:1:1" };
		expect((await relayBrowserError(post(extension), deps)).status).toBe(202);
		expect(stored).toEqual([]);
	});

	it("does not exist while error tracking is off: no DSN, or browser reports turned off", async () => {
		expect(monitoringConfig({})).toBeNull();
		expect((await relayBrowserError(post(leakyReport()), { env: { APP_URL } })).status).toBe(404);
		const off = { ...env(), SENTRY_BROWSER_ERRORS: "false" };
		expect((await relayBrowserError(post(leakyReport()), { env: off })).status).toBe(404);
		expect(stored).toEqual([]);
	});
});
