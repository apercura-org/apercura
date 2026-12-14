import "server-only";

import { describeError } from "@apercura/monitoring";
import { createMcpHandler, type SdkLogger } from "@modelcontextprotocol/server";
import { readBodyCapped, withBody } from "~/server/http/body";
import { type McpContext, mcpContext } from "./context";
import { createMcpServer } from "./server";

/*
 * The HTTP face of the MCP server (`/mcp`, `app/mcp/route.ts`): MCP's Streamable HTTP transport,
 * stateless (a fresh server per request, no session, nothing kept between requests), answered in
 * JSON. What this layer adds around the SDK's handler:
 *
 * - `Origin`: a request a browser sends from a web page carries one; it must be a well-formed
 *   http(s) origin, else 403 (MCP's transport rules). Any site may call the server otherwise:
 *   it is public, read-only and cookieless, so a page calling it acts for no one.
 * - CORS: `*`, without credentials, for browser-based MCP clients; preflights answered here.
 * - No cookie and no `Authorization` header reach the server: there is no account to act for.
 * - The body is capped (64 KiB) before anything parses it.
 *
 * Logs name an error's kind and first frame only, never a request's body or a tool's arguments.
 */

export const MCP_MAX_BODY_BYTES = 64 * 1024;

export const MCP_CORS_HEADERS: Readonly<Record<string, string>> = {
	"Access-Control-Allow-Origin": "*",
	"Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
	"Access-Control-Allow-Headers": "*",
	"Access-Control-Expose-Headers": "Mcp-Session-Id, Mcp-Protocol-Version",
	"Access-Control-Max-Age": "86400",
};

/** Request headers never passed on: the server acts for no one. */
const DROPPED_HEADERS = ["cookie", "authorization"];

/** The SDK's diagnostics, reduced to what says nothing of a request. */
const quietLogger: SdkLogger = {
	warn: (...args: unknown[]) => {
		const error = args.find((arg) => arg instanceof Error);
		console.warn(`MCP: ${error ? describeError(error) : "warning"}`);
	},
};

function jsonRpcError(status: number, code: number, message: string): Response {
	return Response.json(
		{ jsonrpc: "2.0", error: { code, message }, id: null },
		{ status, headers: { ...MCP_CORS_HEADERS, "Cache-Control": "no-store" } },
	);
}

/** Whether an `Origin` header is absent (a server-side client) or a well-formed web origin. */
export function acceptableOrigin(origin: string | null): boolean {
	if (origin === null) return true;
	try {
		const url = new URL(origin);
		return (url.protocol === "https:" || url.protocol === "http:") && url.origin === origin;
	} catch {
		return false;
	}
}

/** Builds the `/mcp` handler; `contextOf` is the tools' view of a request (tests pass their own). */
export function createMcpEndpoint(contextOf: (headers: Headers) => McpContext = mcpContext) {
	const mcp = createMcpHandler(
		(request) => createMcpServer(contextOf(request.requestInfo?.headers ?? new Headers())),
		{
			legacy: "stateless",
			responseMode: "json",
			maxRequestBodySize: MCP_MAX_BODY_BYTES,
			logger: quietLogger,
			onerror: (error) => console.warn(`MCP request refused: ${describeError(error)}`),
		},
	);

	return async function handle(request: Request): Promise<Response> {
		if (!acceptableOrigin(request.headers.get("origin"))) {
			return jsonRpcError(403, -32600, "Forbidden origin.");
		}
		if (request.method === "OPTIONS") {
			return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
		}
		const headers = new Headers(request.headers);
		for (const name of DROPPED_HEADERS) headers.delete(name);
		let forwarded: Request;
		if (request.method === "POST") {
			const body = await readBodyCapped(request, MCP_MAX_BODY_BYTES);
			if (!body) return jsonRpcError(413, -32600, "Request body too large.");
			forwarded = withBody(request, body, headers);
		} else {
			forwarded = new Request(request.url, {
				method: request.method,
				headers,
				signal: request.signal,
			});
		}
		const response = await mcp.fetch(forwarded);
		const out = new Headers(response.headers);
		for (const [name, value] of Object.entries(MCP_CORS_HEADERS)) out.set(name, value);
		out.set("Cache-Control", "no-store");
		return new Response(response.body, {
			status: response.status,
			statusText: response.statusText,
			headers: out,
		});
	};
}
