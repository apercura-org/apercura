import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { monitoringConfig } from "./config";
import {
	captureError,
	captureFailure,
	flushMonitoring,
	initMonitoring,
	monitoringEnabled,
} from "./node";

/*
 * The SDK as the app starts it, against a local server standing in for Bugsink: what actually
 * goes over the wire.
 */

const EMAIL = "jeanne.dupont@example.test";
const RPPS = "10101234567";

describe("configuration", () => {
	it("is off without a DSN, or with one that cannot be read", () => {
		expect(monitoringConfig({})).toBeNull();
		expect(monitoringConfig({ SENTRY_DSN: "" })).toBeNull();
		expect(monitoringConfig({ SENTRY_DSN: "not a dsn" })).toBeNull();
		expect(monitoringConfig({ SENTRY_DSN: "ftp://abc@errors.example.org/1" })).toBeNull();
		expect(initMonitoring({ service: "jobs", env: {} })).toBe(false);
		expect(monitoringEnabled()).toBe(false);
	});

	it("tags the commit, errors only unless a trace rate is set", () => {
		const dsn = "https://abc123@errors.example.org/1";
		expect(monitoringConfig({ SENTRY_DSN: dsn, SOURCE_COMMIT: "0781a779" })).toEqual({
			dsn,
			environment: "production",
			release: "0781a779",
			tracesSampleRate: 0,
			browserErrors: true,
		});
		expect(
			monitoringConfig({
				SENTRY_DSN: dsn,
				SENTRY_RELEASE: "v1",
				SOURCE_COMMIT: "0781a779",
				SENTRY_ENVIRONMENT: "staging",
				SENTRY_TRACES_SAMPLE_RATE: "0.05",
				SENTRY_BROWSER_ERRORS: "false",
			}),
		).toMatchObject({
			release: "v1",
			environment: "staging",
			tracesSampleRate: 0.05,
			browserErrors: false,
		});
		expect(
			monitoringConfig({ SENTRY_DSN: dsn, SENTRY_TRACES_SAMPLE_RATE: "5" })?.tracesSampleRate,
		).toBe(0);
	});
});

describe("the SDK, started", () => {
	let server: Server;
	const received: string[] = [];

	beforeAll(async () => {
		server = createServer((request, response) => {
			let body = "";
			request.on("data", (chunk) => {
				body += chunk;
			});
			request.on("end", () => {
				received.push(`${request.url}\n${body}`);
				response.writeHead(200, { "content-type": "application/json" }).end("{}");
			});
		});
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		expect(
			initMonitoring({
				service: "jobs",
				env: { SENTRY_DSN: `http://abc123@127.0.0.1:${port}/7`, SOURCE_COMMIT: "0781a779" },
			}),
		).toBe(true);
	});

	afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

	it("sends a scrubbed event: no message, no user, no IP, the service and release", async () => {
		const error = Object.assign(new Error(`Key (email)=(${EMAIL}) for RPPS ${RPPS}`), {
			code: "23505",
		});
		captureError(
			error,
			{ command: "outbox", patient: EMAIL },
			{ method: "GET", url: `https://a.example/fr/praticien/x-${RPPS}?quoi=x` },
		);
		captureFailure("ETL_FAILED", { command: "etl:fr" });
		await flushMonitoring();
		expect(received).toHaveLength(2);
		const wire = received.join("\n");
		expect(wire).not.toContain(EMAIL);
		expect(wire).not.toContain(RPPS);
		expect(wire).not.toContain("quoi");
		const [first = "", second = ""] = received;
		expect(first).toMatch(/^\/api\/7\/envelope\/\?/);
		const event = JSON.parse(first.split("\n")[3] ?? "{}");
		expect(event).toMatchObject({
			release: "0781a779",
			environment: "production",
			server_name: "jobs",
			user: { ip_address: null },
			tags: { service: "jobs", command: "outbox" },
			request: { method: "GET", url: "https://a.example/:x/:x/:x" },
			exception: { values: [{ type: "Error", value: "[redacted] (23505)" }] },
		});
		expect(event.tags).not.toHaveProperty("patient");
		expect(event).not.toHaveProperty("breadcrumbs");
		expect(JSON.parse(second.split("\n")[3] ?? "{}")).toMatchObject({
			message: "ETL_FAILED",
			level: "error",
			tags: { command: "etl:fr" },
		});
	});
});
