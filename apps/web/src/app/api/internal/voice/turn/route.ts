/** The caller spoke (docs/voice-assistant.md, "The worker's API"). */
import { z } from "zod";
import { hearTurn } from "~/server/voice/calls";
import { workerRequest } from "~/server/voice/http";

const input = z.object({
	callId: z.uuid(),
	/** Counts from 1. Sent again, a turn gets the answer it had. */
	turn: z.number().int().min(1).max(1_000),
	/** The transcript of what was said; empty when nothing was heard. */
	text: z.string().max(8_000),
});

export function POST(request: Request): Promise<Response> {
	return workerRequest(request, "/api/internal/voice/turn", input, (rt, { callId, ...turn }) =>
		hearTurn(rt, { callId, simulationOf: null }, turn),
	);
}
