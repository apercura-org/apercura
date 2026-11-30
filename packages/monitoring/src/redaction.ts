/*
 * What may leave a process about an error. The app's rule (apps/web/src/trpc/error-redaction.ts)
 * since #73: a business error carries a code as its message (`SLOT_TAKEN`, `MFA_REQUIRED`…) and
 * may be shown as it is; any other message may describe data (a database error quotes the row it
 * refused, a bug may print an email or a note), so only the error's kind leaves: its class, its
 * PostgreSQL SQLSTATE or Node.js code, and where it was thrown. The error reports
 * (./scrub.ts) and the logs apply this one rule.
 */

/** A business error code: `SLOT_TAKEN`, `MFA_REQUIRED`, `INTERNAL_SERVER_ERROR`. */
const ERROR_CODE = /^[A-Z][A-Z0-9_]{2,63}$/;

/** An identifier of code: `foo`, `this.props.items`, `$RT`, `Symbol.iterator`. */
const IDENT = String.raw`[A-Za-z_$][\w$]{0,63}(?:\.[A-Za-z_$][\w$]{0,63}){0,4}`;

/**
 * Messages written by JavaScript engines and runtimes about code, never about data: they name
 * at most an identifier of the program. A pattern without `$` keeps only the part it matches
 * (React's minified errors go on with their arguments, which may quote the page). Anything
 * else is withheld.
 */
const ENGINE_MESSAGES: RegExp[] = [
	new RegExp(
		String.raw`^Cannot read propert(?:y|ies) of (?:undefined|null)(?: \(reading '${IDENT}'\))?$`,
	),
	new RegExp(
		String.raw`^Cannot set propert(?:y|ies) of (?:undefined|null)(?: \(setting '${IDENT}'\))?$`,
	),
	new RegExp(
		String.raw`^Cannot destructure property '${IDENT}' of '${IDENT}' as it is (?:undefined|null)\.?$`,
	),
	new RegExp(`^${IDENT} is not (?:a function|a constructor|defined|iterable|an object)$`),
	new RegExp(`^${IDENT} is (?:undefined|null)$`),
	new RegExp(String.raw`^undefined is not an object \(evaluating '${IDENT}'\)$`),
	new RegExp(String.raw`^null is not an object \(evaluating '${IDENT}'\)$`),
	new RegExp(`^Can't find variable: ${IDENT}$`),
	new RegExp(`^Cannot access '${IDENT}' before initialization$`),
	/^Assignment to constant variable\.$/,
	/^Maximum call stack size exceeded$/,
	/^Invalid array length$/,
	/^Invalid time value$/,
	/^Failed to fetch$/,
	/^Load failed$/,
	/^NetworkError when attempting to fetch resource\.$/,
	/^The (?:operation|user aborted a request) was aborted\.?$/,
	/^This operation was aborted$/,
	/^The operation was aborted due to timeout$/,
	/^Loading (?:CSS )?chunk [\w-]{1,64} failed\.?/,
	/^Minified React error #\d{1,4};/,
	/^Hydration failed because/,
	/^ResizeObserver loop (?:limit exceeded|completed with undelivered notifications\.)$/,
	/^Connection terminated(?: unexpectedly| due to connection timeout)?$/,
	/^(?:read|write|connect) (?:ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE)(?: [\d.:a-f]{1,64})?$/,
	/^socket hang up$/,
	/^fetch failed$/,
];

/** What replaces a message that may describe data. */
export const REDACTED = "[redacted]";

/**
 * The part of a message that may leave: all of it for a business code or an engine's message
 * about code, the known start of a longer engine message, else null.
 */
export function safePart(message: string): string | null {
	const trimmed = message.trim();
	if (trimmed.length === 0 || trimmed.length > 1000) return null;
	if (ERROR_CODE.test(trimmed)) return trimmed;
	for (const pattern of ENGINE_MESSAGES) {
		const match = pattern.exec(trimmed);
		if (match) return match[0];
	}
	return null;
}

/** The PostgreSQL SQLSTATE or Node.js code of an error (`23505`, `ECONNREFUSED`), if any. */
export function errorCode(error: unknown): string | null {
	const code = (error as { code?: unknown } | null)?.code;
	return typeof code === "string" && /^[A-Za-z0-9_]{1,32}$/.test(code) ? code : null;
}

/**
 * The message an error report may carry: the message itself when it is safe, else the
 * placeholder, followed by the error's code when it has one (`[redacted] (23505)`).
 */
export function safeMessage(message: string | undefined, code: string | null = null): string {
	const kept = (message !== undefined && safePart(message)) || REDACTED;
	return code && kept !== code ? `${kept} (${code})` : kept;
}

/**
 * A log line for an unexpected error, without its message: the error class, the PostgreSQL
 * SQLSTATE or Node.js code when there is one, and the first stack frame of our own code.
 */
export function describeError(error: unknown): string {
	if (!(error instanceof Error)) return typeof error;
	const code = errorCode(error);
	const frame = error.stack
		?.split("\n")
		.slice(1)
		.map((line) => line.trim())
		.find((line) => line.startsWith("at ") && !line.includes("node_modules"));
	return [error.name, code ? `(${code})` : null, frame ?? null].filter(Boolean).join(" ");
}
