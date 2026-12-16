/** The telephony worker picked up a call (docs/voice-assistant.md, "The worker's API"). */
import { z } from "zod";
import { startCall } from "~/server/voice/calls";
import { workerRequest } from "~/server/voice/http";

const input = z.object({
	lineId: z.uuid(),
	/** The worker's own id of the call: the same one gives the same call. */
	providerCallId: z.string().min(1).max(200),
	/** The caller's number, or null when the line hides it. */
	caller: z.string().max(40).nullable(),
});

export function POST(request: Request): Promise<Response> {
	return workerRequest(request, "/api/internal/voice/start", input, startCall);
}
