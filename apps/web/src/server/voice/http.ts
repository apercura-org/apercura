import "server-only";
import { randomUUID } from "node:crypto";
import {
	REVALIDATE_SIGNATURE_HEADER,
	REVALIDATE_TIMESTAMP_HEADER,
	verifyRevalidation,
} from "@apercura/core/revalidation";
import { describeError } from "@apercura/monitoring";
import { revalidateTag } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { type BookingRuntime, deferWith } from "~/server/booking/runtime";
import { getDb } from "~/server/db";
import { readBodyCapped, tooLarge } from "~/server/http/body";
import { consumeRateLimit } from "~/server/rate-limit";
import { workerSecret } from "./config";
import { voiceAssistantEnabled } from "./enabled";
import { httpStatusOf, VoiceError } from "./errors";

const MAX_BODY_BYTES = 16 * 1024;
/** Longer than the ±5 minutes a signature is valid for, so none is ever accepted twice. */
const REPLAY_WINDOW_SECONDS = 15 * 60;

const nonce = z.object({ nonce: z.string().min(16).max(100) });

/** The booking services' view of a worker's request. */
function workerRuntime(): BookingRuntime {
	return {
		db: getDb(),
		nowMs: Date.now,
		rateLimit: (key, rule) => consumeRateLimit(getDb(), key, rule),
		clientKey: (scope) => `${scope}:voice-worker`,
		requestId: randomUUID(),
		// The worker's address says nothing about who calls.
		ipHash: null,
		defer: deferWith((task) => after(task)),
		revalidate: (tags) => {
			for (const tag of tags) revalidateTag(tag, "max");
		},
	};
}

const problem = (status: number, error: string) => Response.json({ error }, { status });

/**
 * One request of the telephony worker (docs/voice-assistant.md, "The worker's API"), signed as
 * the import signs its revalidation requests, over the path and the body: a signature made for a
 * turn cannot end a call. Answers 404 with the feature off and 503 without the worker's key, so
 * no server takes a real call by accident.
 */
export async function workerRequest<Schema extends z.ZodType>(
	request: Request,
	path: string,
	schema: Schema,
	run: (rt: BookingRuntime, input: z.output<Schema>) => Promise<unknown>,
): Promise<Response> {
	if (!voiceAssistantEnabled()) return problem(404, "NOT_FOUND");
	const secret = workerSecret();
	if (!secret) return problem(503, "NOT_CONFIGURED");
	const bytes = await readBodyCapped(request, MAX_BODY_BYTES);
	if (!bytes) return tooLarge();
	const body = new TextDecoder().decode(bytes);
	const signature = request.headers.get(REVALIDATE_SIGNATURE_HEADER);
	const check = verifyRevalidation({
		secret,
		body: `${path}\n${body}`,
		signature,
		timestamp: request.headers.get(REVALIDATE_TIMESTAMP_HEADER),
	});
	if (!check.ok) return problem(401, "INVALID_SIGNATURE");
	const fresh = await consumeRateLimit(
		getDb(),
		`voice-signature:${(signature ?? "").toLowerCase()}`,
		{ max: 1, windowSeconds: REPLAY_WINDOW_SECONDS },
	);
	// A retry is signed again with a new nonce: the turn's number makes it harmless, not this.
	if (!fresh) return problem(409, "REPLAYED");
	let payload: unknown;
	try {
		payload = JSON.parse(body);
	} catch {
		return problem(400, "INVALID_INPUT");
	}
	const input = schema.safeParse(payload);
	if (!nonce.safeParse(payload).success || !input.success) return problem(400, "INVALID_INPUT");
	try {
		return Response.json(await run(workerRuntime(), input.data), {
			headers: { "cache-control": "no-store" },
		});
	} catch (error) {
		if (error instanceof VoiceError) return problem(httpStatusOf(error), error.code);
		// The name of the error and where it happened: its message can quote a caller.
		console.error(`Voice worker request ${path} failed: ${describeError(error)}`);
		return problem(500, "INTERNAL_ERROR");
	}
}
