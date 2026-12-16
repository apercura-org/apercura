/** The call is over, whoever hung up (docs/voice-assistant.md, "The worker's API"). */
import { z } from "zod";
import { endCall } from "~/server/voice/calls";
import { workerRequest } from "~/server/voice/http";

const input = z.object({ callId: z.uuid() });

export function POST(request: Request): Promise<Response> {
	return workerRequest(request, "/api/internal/voice/end", input, (rt, { callId }) =>
		endCall(rt, { callId, simulationOf: null }),
	);
}
