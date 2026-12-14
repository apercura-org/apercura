import { createMcpEndpoint } from "~/server/mcp/handler";

/*
 * Apercura's public MCP server (Streamable HTTP, stateless): read-only tools over the directory's
 * public pages. See docs/mcp.md and docs/adr/0003-mcp-server.md.
 */

const handle = createMcpEndpoint();

export { handle as DELETE, handle as GET, handle as OPTIONS, handle as POST };
