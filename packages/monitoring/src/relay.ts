import {
	createEventEnvelope,
	dsnFromString,
	type Event,
	getEnvelopeEndpointWithUrlEncodedAuth,
	type StackFrame,
	serializeEnvelope,
	uuid4,
} from "@sentry/core";
import type { MonitoringConfig } from "./config";

/*
 * The browser's errors, relayed by the app. The pages do not load Sentry's browser SDK (some
 * 70 KB): a few hundred bytes in /theme.js (apps/web/src/lib/monitoring-script.ts) post what
 * an uncaught error or rejection says to /api/monitoring/error, on our own origin, so the
 * Content-Security-Policy keeps `connect-src 'self'`, the DSN stays on the server and no
 * blocker drops the report. The route rate-limits, checks the report against the shape below,
 * builds a Sentry event from it, runs the scrubber and forwards it to the DSN as an envelope,
 * the format of Sentry's own transport.
 */

/** What the page posts: the error's kind, class, message, stack and the page's path. */
export interface BrowserReport {
	kind: "error" | "unhandledrejection";
	type: string;
	value: string;
	stack: string;
	path: string;
}

export const REPORT_LIMITS = { type: 100, value: 500, stack: 4000, path: 512 } as const;

/** The report the page posted, or null when it is not one (wrong shape, too long). */
export function parseBrowserReport(body: unknown): BrowserReport | null {
	if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
	const { kind, type, value, stack, path } = body as Record<string, unknown>;
	if (kind !== "error" && kind !== "unhandledrejection") return null;
	const strings = { type, value, stack, path };
	for (const [key, limit] of Object.entries(REPORT_LIMITS)) {
		const field = strings[key as keyof typeof strings];
		if (typeof field !== "string" || field.length > limit) return null;
	}
	if (!(path as string).startsWith("/")) return null;
	return {
		kind,
		type: type as string,
		value: value as string,
		stack: stack as string,
		path: path as string,
	};
}

const CHROME_FRAME = /^\s*at (?:(.+?) \()?([a-z][\w+.-]*:[^\s()]+?):(\d+):(\d+)\)?\s*$/i;
const GECKO_FRAME = /^\s*(.*?)@([a-z][\w+.-]*:[^\s]+?):(\d+):(\d+)\s*$/i;
const FUNCTION_NAME = /^[\w$.<>[\] /-]{1,100}$/;

/**
 * The frames of a stack trace as Chrome, Firefox and Safari write it, oldest first (Sentry's
 * order). A frame of our origin keeps its path; any other (an extension, a script injected
 * into the page) is only `<external>`.
 */
export function parseStack(stack: string, origins: string | readonly string[]): StackFrame[] {
	const ours = new Set(typeof origins === "string" ? [origins] : origins);
	const frames: StackFrame[] = [];
	for (const line of stack.split("\n").slice(0, 60)) {
		const match = CHROME_FRAME.exec(line) ?? GECKO_FRAME.exec(line);
		if (!match) continue;
		const [, name, url = "", lineno, colno] = match;
		let filename = "<external>";
		let inApp = false;
		try {
			const parsed = new URL(url);
			if (ours.has(parsed.origin)) {
				filename = parsed.pathname;
				inApp = true;
			}
		} catch {
			// Not a URL: an external frame.
		}
		const fn = name?.trim();
		frames.push({
			filename,
			function: fn && FUNCTION_NAME.test(fn) ? fn : "?",
			lineno: Number(lineno),
			colno: Number(colno),
			in_app: inApp,
		});
	}
	return frames.reverse();
}

/** The browser's name and major version, from its user agent: nothing finer. */
export function browserOf(userAgent: string | null): { name: string; version: string } | undefined {
	if (!userAgent) return undefined;
	const rules: [string, RegExp][] = [
		["Edge", /Edg(?:e|A|iOS)?\/(\d+)/],
		["Samsung Internet", /SamsungBrowser\/(\d+)/],
		["Opera", /OPR\/(\d+)/],
		["Firefox", /(?:Firefox|FxiOS)\/(\d+)/],
		["Chrome", /(?:Chrome|CriOS)\/(\d+)/],
		["Safari", /Version\/(\d+)[\d.]* (?:Mobile\/\S+ )?Safari\//],
	];
	for (const [name, pattern] of rules) {
		const version = pattern.exec(userAgent)?.[1];
		if (version) return { name, version };
	}
	return undefined;
}

/**
 * The Sentry event of a browser report, before the scrubber: null when none of its frames is
 * our code (an extension's error, a cross-origin "Script error."), which is not ours to fix.
 */
export function browserEvent(
	report: BrowserReport,
	context: {
		/** The site's origin (APP_URL's) first: the request's URL; then any other it is served at. */
		origin: string;
		otherOrigins?: readonly string[];
		userAgent: string | null;
		config: Pick<MonitoringConfig, "environment" | "release">;
		now?: number;
	},
): Event | null {
	const frames = parseStack(report.stack, [context.origin, ...(context.otherOrigins ?? [])]);
	if (!frames.some((frame) => frame.in_app)) return null;
	const browser = browserOf(context.userAgent);
	return {
		event_id: uuid4(),
		timestamp: (context.now ?? Date.now()) / 1000,
		platform: "javascript",
		level: "error",
		logger: "browser",
		environment: context.config.environment,
		release: context.config.release,
		exception: {
			values: [
				{
					type: report.type || "Error",
					value: report.value,
					stacktrace: { frames },
					mechanism: {
						type: report.kind === "error" ? "onerror" : "onunhandledrejection",
						handled: false,
					},
				},
			],
		},
		request: { url: `${context.origin}${report.path}` },
		tags: { runtime: "browser", kind: report.kind },
		...(browser ? { contexts: { browser } } : {}),
	};
}

/**
 * Sends one event to the DSN as an envelope (what the SDK's transport sends): true when the
 * server took it. Never throws.
 */
export async function forwardEvent(
	event: Event,
	dsn: string,
	options: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<boolean> {
	const components = dsnFromString(dsn);
	if (!components) return false;
	try {
		const envelope = createEventEnvelope(event, components);
		const response = await (options.fetch ?? fetch)(
			getEnvelopeEndpointWithUrlEncodedAuth(components),
			{
				method: "POST",
				headers: { "content-type": "application/x-sentry-envelope" },
				body: serializeEnvelope(envelope) as RequestInit["body"],
				signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
			},
		);
		return response.ok;
	} catch {
		return false;
	}
}
