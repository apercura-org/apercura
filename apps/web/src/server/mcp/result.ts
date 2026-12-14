import { describeError } from "@apercura/monitoring";
import type { CallToolResult } from "@modelcontextprotocol/server";
import { BookingError } from "~/server/booking/errors";
import type { McpContext } from "./context";

/*
 * How a tool answers: its facts as JSON (`structuredContent`, and the same JSON as text for the
 * clients that only read text), or an error the assistant can act on (`isError`, a stable code
 * and a sentence). An unexpected failure never shows its message, which may name a table or a
 * value: the assistant reads `INTERNAL_ERROR`, the log the error's name and first frame only,
 * never the tool's arguments.
 */

export type ToolErrorCode =
	| "INVALID_INPUT"
	| "NOT_FOUND"
	| "NOT_AVAILABLE"
	| "RATE_LIMITED"
	| "TIMEOUT"
	| "INTERNAL_ERROR";

/** A failure a tool reports to the assistant as it is: its code and its sentence. */
export class ToolFailure extends Error {
	constructor(
		readonly code: ToolErrorCode,
		message: string,
	) {
		super(message);
		this.name = "ToolFailure";
	}
}

/** The limits of one client (keyed hash of its IP) across every tool call. */
export const MCP_LIMITS = {
	perMinute: { max: 60, windowSeconds: 60 },
	perHour: { max: 1_000, windowSeconds: 3_600 },
} as const;

/** A tool call that takes longer answers TIMEOUT (its queries are left to finish on their own). */
export const TOOL_TIMEOUT_MS = 10_000;

export function ok(data: Record<string, unknown>): CallToolResult {
	return {
		content: [{ type: "text", text: JSON.stringify(data) }],
		structuredContent: data,
	};
}

/** An error result; `extra` adds what the assistant needs to retry (the candidates of a place). */
export function failure(
	code: ToolErrorCode,
	message: string,
	extra: Record<string, unknown> = {},
): CallToolResult {
	const data = { error: { code, message }, ...extra };
	return {
		isError: true,
		content: [{ type: "text", text: JSON.stringify(data) }],
		structuredContent: data,
	};
}

const RATE_LIMITED_MESSAGE =
	"Too many requests from this address. Wait a minute before calling the tools again.";

/** A booking service's error as the assistant reads it. */
function bookingFailure(error: BookingError): CallToolResult | null {
	switch (error.code) {
		case "RATE_LIMITED":
			return failure("RATE_LIMITED", RATE_LIMITED_MESSAGE);
		case "BOOKING_DISABLED":
			return failure("NOT_AVAILABLE", "Online booking is not available on Apercura right now.");
		case "NOT_FOUND":
			return failure("NOT_FOUND", "This calendar or appointment type is not open for booking.");
		case "INVALID_INPUT":
		case "INVALID_SLOT":
			return failure("INVALID_INPUT", "The dates asked are not valid for this calendar.");
		default:
			return null;
	}
}

/**
 * Runs one tool call: counts it against the client's limits, bounds its time, and turns every
 * failure into an error result (never a thrown error, whose message the SDK would pass on).
 */
export async function runTool(
	ctx: McpContext,
	name: string,
	run: () => Promise<CallToolResult>,
): Promise<CallToolResult> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const allowed =
			(await ctx.rateLimit(ctx.clientKey("mcp"), MCP_LIMITS.perMinute)) &&
			(await ctx.rateLimit(ctx.clientKey("mcp-hour"), MCP_LIMITS.perHour));
		if (!allowed) return failure("RATE_LIMITED", RATE_LIMITED_MESSAGE);
		const timeout = new Promise<CallToolResult>((resolve) => {
			timer = setTimeout(
				() =>
					resolve(
						failure("TIMEOUT", "The directory took too long to answer. Try again in a moment."),
					),
				TOOL_TIMEOUT_MS,
			);
		});
		return await Promise.race([run(), timeout]);
	} catch (error) {
		if (error instanceof ToolFailure) return failure(error.code, error.message);
		if (error instanceof BookingError) {
			const known = bookingFailure(error);
			if (known) return known;
		}
		// The error's name and first frame only: never its message nor the tool's arguments.
		console.error(`MCP tool ${name} failed: ${describeError(error)}`);
		return failure("INTERNAL_ERROR", "The directory could not answer. Try again later.");
	} finally {
		if (timer) clearTimeout(timer);
	}
}
