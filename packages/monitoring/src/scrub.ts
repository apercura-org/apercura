import type {
	Contexts,
	Event,
	EventHint,
	Exception,
	RequestEventData,
	SpanJSON,
	StackFrame,
} from "@sentry/core";
import { errorCode, REDACTED, safeMessage } from "./redaction";

/*
 * The error reports' last filter, run on every event before it leaves the process (the SDK's
 * `beforeSend`, and the browser reports the app relays). It rebuilds the event from an
 * allowlist rather than deleting what is known to be risky, so a field a future SDK adds is
 * dropped by default:
 *
 * - messages: kept only when they are a business code or an engine's message about code
 *   (./redaction.ts, the rule the app's logs follow), else `[redacted]` and the error's code;
 * - stack frames: file, function, line and column only (no source lines, no local variables);
 * - URLs: no query string, no fragment, and only the path segments the app knows as static
 *   (`/fr/praticien/:x`): a practitioner's slug, a token or an RPPS number never leaves;
 * - request: method and URL, the content type and length headers; no cookies, body or query;
 * - no breadcrumbs, no `extra`, no user (the IP address is set to none), and only the tags
 *   and contexts listed below.
 */

/** What replaces a path segment the app does not know as static. */
export const PATH_PLACEHOLDER = ":x";

/** Segments every app has: the API, Next.js's assets. */
const BASE_SEGMENTS = ["api", "_next", "static", "chunks", "css", "media", "app", "pages"];

/** A route pattern's segment, as Next.js names it: `[locale]`, `[...all]`, `(international)`. */
const ROUTE_PATTERN_SEGMENT = /^(?:\[{1,2}(?:\.\.\.)?[A-Za-z]{1,32}\]{1,2}|\([a-z-]{1,32}\))$/;

/** Tags an event may carry, each a short token or a route pattern. */
const TAG_KEYS = new Set([
	"service",
	"runtime",
	"kind",
	"route",
	"route_type",
	"router_kind",
	"render_source",
	"revalidate_reason",
	"trpc_path",
	"trpc_type",
	"command",
	"job",
	"handled",
	"mechanism",
	"level",
	"transaction",
]);
const TAG_VALUE = /^[\w.,:/[\]()@-]{1,200}$/;

/** Headers a report may carry: none that identifies or authenticates the visitor. */
const HEADER_ALLOWLIST = new Set(["content-type", "content-length"]);

/** Span attributes a trace may carry: what kind of operation, never its target or data. */
const SPAN_DATA_KEYS = new Set([
	"sentry.op",
	"sentry.origin",
	"sentry.source",
	"sentry.sample_rate",
	"otel.kind",
	"http.method",
	"http.request.method",
	"http.status_code",
	"http.response.status_code",
	"http.route",
	"next.route",
	"next.span_type",
	"next.span_name",
	"next.rsc",
	"next.segment",
]);

export interface ScrubOptions {
	/**
	 * The path segments that may be reported as they are: the app's static routes in every
	 * locale. Any other segment becomes `:x`.
	 */
	pathSegments?: Iterable<string>;
}

export type Scrubber = <E extends Event>(event: E, hint?: EventHint) => E;

/** A path segment as the routes spell it (`/el/φαρμακεία` arrives percent-encoded). */
function decodeSegment(segment: string): string {
	try {
		return decodeURIComponent(segment);
	} catch {
		return segment;
	}
}

/** The path with every segment the app does not know replaced by `:x`. */
export function scrubPath(path: string, known: ReadonlySet<string> = new Set()): string {
	const bare = path.split(/[?#]/, 1)[0] ?? "";
	return bare
		.split("/")
		.map((segment) => {
			if (segment === "") return segment;
			const decoded = decodeSegment(segment);
			if (known.has(decoded) || BASE_SEGMENTS.includes(decoded)) return decoded;
			if (ROUTE_PATTERN_SEGMENT.test(segment)) return segment;
			return PATH_PLACEHOLDER;
		})
		.join("/");
}

/**
 * A URL without its query string, fragment and credentials, its path scrubbed; a relative URL
 * stays relative. Anything that is not a URL becomes `[redacted]`.
 */
export function scrubUrl(url: string, known: ReadonlySet<string> = new Set()): string {
	if (url.startsWith("/")) return scrubPath(url, known);
	try {
		const parsed = new URL(url);
		if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
			return `${parsed.protocol}//${PATH_PLACEHOLDER}`;
		}
		return `${parsed.origin}${scrubPath(parsed.pathname, known)}`;
	} catch {
		return REDACTED;
	}
}

/** A file name of a stack frame: a path or URL, without a query string. */
function scrubFilename(filename: string | undefined): string | undefined {
	if (filename === undefined) return undefined;
	const bare = filename.split(/[?#]/, 1)[0] ?? "";
	// A file of the app, a module or the runtime: no data in it, only a place in the code.
	if (/^(?:[\w.-]+:\/\/)?[\w@./\\:<>[\]() -]{1,300}$/.test(bare)) return bare;
	return PATH_PLACEHOLDER;
}

const IDENTIFIER = /^[\w$.<>[\]/ -]{1,120}$/;

function scrubFrame(frame: StackFrame): StackFrame {
	const kept: StackFrame = {};
	const filename = scrubFilename(frame.filename);
	if (filename !== undefined) kept.filename = filename;
	const absPath = scrubFilename(frame.abs_path);
	if (absPath !== undefined) kept.abs_path = absPath;
	if (frame.module && IDENTIFIER.test(frame.module)) kept.module = frame.module;
	if (frame.function && IDENTIFIER.test(frame.function)) kept.function = frame.function;
	if (typeof frame.lineno === "number") kept.lineno = frame.lineno;
	if (typeof frame.colno === "number") kept.colno = frame.colno;
	if (typeof frame.in_app === "boolean") kept.in_app = frame.in_app;
	return kept;
}

function scrubException(exception: Exception, code: string | null): Exception {
	const kept: Exception = {
		type:
			exception.type && /^[A-Za-z_$][\w$.]{0,80}$/.test(exception.type) ? exception.type : "Error",
		value: safeMessage(exception.value, code),
	};
	if (exception.mechanism) {
		kept.mechanism = {
			type: /^[\w.-]{1,64}$/.test(exception.mechanism.type) ? exception.mechanism.type : "generic",
			...(typeof exception.mechanism.handled === "boolean"
				? { handled: exception.mechanism.handled }
				: {}),
			...(typeof exception.mechanism.synthetic === "boolean"
				? { synthetic: exception.mechanism.synthetic }
				: {}),
			...(typeof exception.mechanism.exception_id === "number"
				? { exception_id: exception.mechanism.exception_id }
				: {}),
			...(typeof exception.mechanism.parent_id === "number"
				? { parent_id: exception.mechanism.parent_id }
				: {}),
			...(typeof exception.mechanism.is_exception_group === "boolean"
				? { is_exception_group: exception.mechanism.is_exception_group }
				: {}),
		};
	}
	const frames = exception.stacktrace?.frames;
	if (frames) kept.stacktrace = { frames: frames.slice(-100).map(scrubFrame) };
	return kept;
}

function scrubRequest(
	request: RequestEventData,
	known: ReadonlySet<string>,
): RequestEventData | undefined {
	const kept: RequestEventData = {};
	if (request.method && /^[A-Z]{3,7}$/.test(request.method)) kept.method = request.method;
	if (request.url) kept.url = scrubUrl(request.url, known);
	const headers = Object.entries(request.headers ?? {}).filter(([name]) =>
		HEADER_ALLOWLIST.has(name.toLowerCase()),
	);
	if (headers.length > 0) kept.headers = Object.fromEntries(headers);
	return Object.keys(kept).length > 0 ? kept : undefined;
}

const SHORT = /^[\w .()+-]{1,64}$/;
const pick = <T extends Record<string, unknown>>(value: T | undefined, keys: readonly string[]) => {
	if (!value) return undefined;
	const kept: Record<string, unknown> = {};
	for (const key of keys) {
		const item = value[key];
		if (typeof item === "number" || typeof item === "boolean") kept[key] = item;
		else if (typeof item === "string" && SHORT.test(item)) kept[key] = item;
	}
	return Object.keys(kept).length > 0 ? kept : undefined;
};

function scrubContexts(contexts: Contexts | undefined): Contexts | undefined {
	if (!contexts) return undefined;
	const kept: Record<string, Record<string, unknown>> = {};
	const runtime = pick(contexts.runtime, ["name", "version"]);
	if (runtime) kept.runtime = runtime;
	const os = pick(contexts.os, ["name", "version"]);
	if (os) kept.os = os;
	const browser = pick(contexts.browser as Record<string, unknown> | undefined, [
		"name",
		"version",
	]);
	if (browser) kept.browser = browser;
	const trace = pick(contexts.trace as Record<string, unknown> | undefined, [
		"trace_id",
		"span_id",
		"parent_span_id",
		"op",
		"status",
		"origin",
	]);
	if (trace) kept.trace = trace;
	return Object.keys(kept).length > 0 ? (kept as Contexts) : undefined;
}

function scrubTags(tags: Event["tags"]): Event["tags"] {
	if (!tags) return undefined;
	const kept = Object.entries(tags).filter(
		([key, value]) =>
			TAG_KEYS.has(key) &&
			(typeof value === "number" ||
				typeof value === "boolean" ||
				(typeof value === "string" && TAG_VALUE.test(value))),
	);
	return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

/**
 * A transaction or span name (`GET /fr/praticien/…`, `render route (app) /[locale]`): its
 * words up to the first path or URL, which is scrubbed, and nothing after it.
 */
function scrubName(name: string, known: ReadonlySet<string>): string {
	const kept: string[] = [];
	for (const word of name.split(" ").slice(0, 12)) {
		if (word.startsWith("/") || /^https?:\/\//.test(word)) {
			kept.push(scrubUrl(word, known));
			break;
		}
		kept.push(/^[\w.:[\]()-]{1,64}$/.test(word) ? word : PATH_PLACEHOLDER);
	}
	return kept.join(" ").slice(0, 200);
}

function scrubSpan(span: SpanJSON, known: ReadonlySet<string>): SpanJSON {
	const data = Object.fromEntries(
		Object.entries(span.data ?? {}).filter(
			([key, value]) =>
				SPAN_DATA_KEYS.has(key) &&
				(typeof value !== "string" || TAG_VALUE.test(value) || value.startsWith("/")),
		),
	);
	for (const key of ["http.route", "next.route", "next.span_name"]) {
		const value = data[key];
		if (typeof value === "string") data[key] = scrubName(value, known);
	}
	return {
		...span,
		description: span.description ? scrubName(span.description, known) : undefined,
		data,
		links: undefined,
	} as SpanJSON;
}

/**
 * The error reports' filter (see above). `pathSegments` are the segments of URLs that may be
 * reported as they are.
 */
export function createScrubber(options: ScrubOptions = {}): Scrubber {
	const known = new Set(options.pathSegments ?? []);
	return <E extends Event>(event: E, hint?: EventHint): E => {
		const values = event.exception?.values ?? [];
		// The SDK lists the error it was given last, its causes before it.
		const code = errorCode(hint?.originalException);
		const kept: Event = {
			event_id: event.event_id,
			timestamp: event.timestamp,
			start_timestamp: event.start_timestamp,
			level: event.level,
			platform: event.platform,
			logger: event.logger && SHORT.test(event.logger) ? event.logger : undefined,
			server_name:
				event.server_name && SHORT.test(event.server_name) ? event.server_name : undefined,
			release: event.release,
			dist: event.dist,
			environment: event.environment,
			sdk: event.sdk,
			type: event.type,
			fingerprint: event.fingerprint?.filter((part) => /^[\w{} .:-]{1,64}$/.test(part)),
			transaction: event.transaction ? scrubName(event.transaction, known) : undefined,
			transaction_info: event.transaction_info,
			message: event.message === undefined ? undefined : safeMessage(event.message),
			exception:
				values.length > 0
					? {
							values: values.map((exception, index) =>
								scrubException(exception, index === values.length - 1 ? code : null),
							),
						}
					: undefined,
			request: event.request ? scrubRequest(event.request, known) : undefined,
			contexts: scrubContexts(event.contexts),
			tags: scrubTags(event.tags),
			// Never who: no id, email or name, and no IP address for the server to infer.
			user: { ip_address: null },
			spans: event.spans?.map((span) => scrubSpan(span, known)),
			measurements: event.measurements,
			// Not `sdkProcessingMetadata`: the SDK's own notes, the request as received among them
			// (headers, cookies), and the trace header's transaction name, unscrubbed.
		};
		for (const key of Object.keys(kept) as (keyof Event)[]) {
			if (kept[key] === undefined) delete kept[key];
		}
		return kept as E;
	};
}

/** The filter with no known path segment: every segment of a URL is withheld. */
export const scrubEvent: Scrubber = createScrubber();
