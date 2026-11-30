import { describeError } from "@apercura/monitoring";
import { captureError } from "@apercura/monitoring/node";
import type { TRPCError } from "@trpc/server";

/*
 * What leaves the server when a procedure fails. Business errors carry a code
 * as their message (`SLOT_TAKEN`, `MFA_REQUIRED`…) and reach the client as
 * they are. An unexpected error (a database error, a bug) may describe data in
 * its message: outside development it reaches neither the client nor the logs,
 * only its kind and where it was thrown.
 */

const isDevelopment = () => process.env.NODE_ENV === "development";

interface ErrorShape {
	message: string;
	data: { stack?: string | undefined } & Record<string, unknown>;
}

/** tRPC `errorFormatter`: no internal message and no stack trace outside development. */
export function redactErrorShape<Shape extends ErrorShape>(shape: Shape, error: TRPCError): Shape {
	if (isDevelopment()) return shape;
	const { stack: _stack, ...data } = shape.data;
	if (error.code === "INTERNAL_SERVER_ERROR") {
		return { ...shape, message: "INTERNAL_SERVER_ERROR", data };
	}
	return { ...shape, data };
}

/**
 * A log line for an unexpected error, without its message: the error class, the PostgreSQL
 * SQLSTATE or Node.js code when there is one, and the first stack frame of our own code. The
 * error reports apply the same rule (@apercura/monitoring).
 */
export { describeError };

/**
 * An unexpected error of a procedure, for the error tracker (a no-op without SENTRY_DSN): the
 * procedure's path as a tag; the message goes through the tracker's scrubber, which keeps
 * business codes only. Business errors (`SLOT_TAKEN`, a bad input) are not reported.
 */
export function reportProcedureError({
	path,
	type,
	error,
}: {
	path?: string | undefined;
	type?: string | undefined;
	error: TRPCError;
}) {
	if (error.code !== "INTERNAL_SERVER_ERROR") return;
	captureError(error.cause ?? error, {
		trpc_path: path && /^[\w.]{1,120}$/.test(path) ? path : undefined,
		trpc_type: type,
	});
}

/** tRPC `onError`: unexpected errors only, never the input nor the error message in production. */
export function logProcedureError({
	path,
	error,
}: {
	path?: string | undefined;
	error: TRPCError;
}) {
	if (error.code !== "INTERNAL_SERVER_ERROR") return;
	if (isDevelopment()) {
		console.error(`tRPC failed on ${path ?? "<no-path>"}:`, error);
		return;
	}
	console.error(`tRPC failed on ${path ?? "<no-path>"}: ${describeError(error.cause ?? error)}`);
}
