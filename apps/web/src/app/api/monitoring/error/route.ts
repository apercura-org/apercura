import { after } from "next/server";
import { relayBrowserError } from "~/server/monitoring-relay";

/**
 * The browser's errors, relayed to the error tracker after the response (see
 * ~/server/monitoring-relay.ts): 404 while error tracking is off.
 */
export function POST(request: Request) {
	return relayBrowserError(request, { defer: (task) => after(task) });
}
