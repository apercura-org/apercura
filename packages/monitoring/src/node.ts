import * as Sentry from "@sentry/node";
import { monitoringConfig } from "./config";
import { createScrubber, type ScrubOptions } from "./scrub";

/*
 * The server side of error tracking: the official Sentry SDK for Node.js, reporting to a
 * self-hosted Bugsink (docs/monitoring.md). Started by the web app (instrumentation.ts), the
 * scheduled jobs and the open data import, each under its own `service` tag; a no-op without
 * SENTRY_DSN.
 *
 * Errors only by default: every error is sent (`sampleRate: 1`), no trace unless
 * SENTRY_TRACES_SAMPLE_RATE is set. The SDK's default integrations are left out, so nothing
 * records breadcrumbs (console lines, outgoing requests), request data or local variables;
 * what remains only catches errors, links their causes and names the runtime. Every event then
 * goes through the scrubber (./scrub.ts) as its `beforeSend`.
 */

export type Service = "web" | "jobs" | "etl";

export interface InitOptions extends ScrubOptions {
	service: Service;
	env?: Record<string, string | undefined>;
}

/** Nothing the SDK could collect on its own about a request, a user or the data. */
export const NO_DATA_COLLECTION: NonNullable<Sentry.NodeOptions["dataCollection"]> = {
	userInfo: false,
	cookies: false,
	httpHeaders: { request: false, response: false },
	httpBodies: [],
	urlQueryParams: false,
	graphQL: { document: false, variables: false },
	genAI: { inputs: false, outputs: false },
	mcp: { inputs: false, outputs: false },
	databaseQueryData: false,
	queues: false,
	stackFrameVariables: false,
	frameContextLines: 0,
};

let started = false;

/** Starts the SDK once; true when error tracking is on. */
export function initMonitoring(options: InitOptions): boolean {
	if (started) return true;
	const config = monitoringConfig(options.env ?? process.env);
	if (!config) return false;
	const scrub = createScrubber(options);
	const tracing = config.tracesSampleRate > 0;
	Sentry.init({
		dsn: config.dsn,
		environment: config.environment,
		release: config.release,
		// Never the user, the IP address, cookies, headers, query strings, bodies, query data,
		// local variables nor source lines: SDK 11's `dataCollection` (what `sendDefaultPii:
		// false` was), every category off, since its defaults collect most of them.
		dataCollection: NO_DATA_COLLECTION,
		sampleRate: 1,
		// Always given, never left to the SDK, which would read SENTRY_TRACES_SAMPLE_RATE as it
		// is (unchecked); 0 records no trace. OpenTelemetry, which carries Next.js's spans, only
		// when tracing is on.
		tracesSampleRate: config.tracesSampleRate,
		enableOpenTelemetrySetup: tracing,
		// Traces leave as whole transactions, so the scrubber sees each with its spans (streamed
		// spans, SDK 11's default, would bypass it).
		traceLifecycle: "static",
		defaultIntegrations: false,
		integrations: [
			Sentry.eventFiltersIntegration(),
			Sentry.functionToStringIntegration(),
			Sentry.linkedErrorsIntegration(),
			Sentry.dedupeIntegration(),
			Sentry.nodeContextIntegration(),
			Sentry.onUncaughtExceptionIntegration(),
			Sentry.onUnhandledRejectionIntegration({ mode: "warn" }),
		],
		maxBreadcrumbs: 0,
		beforeBreadcrumb: () => null,
		beforeSend: (event, hint) => scrub(event, hint),
		beforeSendTransaction: (event, hint) => scrub(event, hint),
		// The service, not the host's name.
		serverName: options.service,
		includeLocalVariables: false,
		sendClientReports: false,
		initialScope: { tags: { service: options.service } },
	});
	started = true;
	return true;
}

/** Whether the SDK runs in this process. */
export const monitoringEnabled = () => started && Sentry.isInitialized();

/**
 * Reports an error with a few tags (`trpc_path`, `command`…), each a short token: the scrubber
 * drops any other. A no-op when error tracking is off.
 */
export function captureError(
	error: unknown,
	tags: Record<string, string | undefined> = {},
	request?: { method?: string; url?: string },
) {
	if (!monitoringEnabled()) return;
	Sentry.withScope((scope) => {
		for (const [key, value] of Object.entries(tags)) {
			if (value !== undefined) scope.setTag(key, value);
		}
		if (request) {
			scope.addEventProcessor((event) => ({ ...event, request: { ...event.request, ...request } }));
		}
		Sentry.captureException(error);
	});
}

/** Reports a failure that is not an exception (`ETL_FAILED`): a code, never a sentence. */
export function captureFailure(code: string, tags: Record<string, string | undefined> = {}) {
	if (!monitoringEnabled()) return;
	Sentry.withScope((scope) => {
		for (const [key, value] of Object.entries(tags)) {
			if (value !== undefined) scope.setTag(key, value);
		}
		Sentry.captureMessage(code, "error");
	});
}

/** Waits for pending reports before a command-line process exits (at most `timeoutMs`). */
export async function flushMonitoring(timeoutMs = 2000): Promise<void> {
	if (!monitoringEnabled()) return;
	await Sentry.flush(timeoutMs).catch(() => false);
}
