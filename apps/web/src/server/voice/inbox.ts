import "server-only";
import type { CallOutcome } from "@apercura/core/voice";
import type { Database } from "@apercura/db";
import { voiceCalls, voiceMessages } from "@apercura/db/schema";
import { and, desc, eq, isNotNull, isNull, lt } from "drizzle-orm";
import { type AuditContext, readVoiceMessages, readVoiceTranscript } from "~/server/phi";
import { VoiceError } from "./errors";
import type { TranscriptLine } from "./finish";

/* What the practice reads afterwards: its calls, their transcripts, and the messages to handle. */

const PAGE_SIZE = 20;
/** Messages shown at once; the ones to handle are never that many for long. */
const MESSAGES_SHOWN = 50;

/** The calls of a practice, the latest first. Nothing here says who called. */
export async function listCalls(
	db: Database,
	organizationId: string,
	before: Date | null,
): Promise<{
	calls: {
		id: string;
		startedAt: Date;
		endedAt: Date | null;
		outcome: CallOutcome | null;
		transcriptUntil: Date | null;
	}[];
	nextBefore: Date | null;
}> {
	const rows = await db
		.select({
			id: voiceCalls.id,
			startedAt: voiceCalls.startedAt,
			endedAt: voiceCalls.endedAt,
			outcome: voiceCalls.outcome,
			transcriptUntil: voiceCalls.transcriptUntil,
		})
		.from(voiceCalls)
		.where(
			and(
				eq(voiceCalls.organizationId, organizationId),
				eq(voiceCalls.simulated, false),
				before ? lt(voiceCalls.startedAt, before) : undefined,
			),
		)
		.orderBy(desc(voiceCalls.startedAt))
		.limit(PAGE_SIZE + 1);
	const calls = rows
		.slice(0, PAGE_SIZE)
		.map((row) => ({ ...row, outcome: row.outcome as CallOutcome | null }));
	return {
		calls,
		nextBefore: rows.length > PAGE_SIZE ? (calls.at(-1)?.startedAt ?? null) : null,
	};
}

/** A kept transcript, with its row in the access log. */
export async function callTranscript(
	db: Database,
	audit: AuditContext,
	callId: string,
): Promise<TranscriptLine[]> {
	const transcript = await readVoiceTranscript(db, audit, callId);
	if (transcript === null) throw new VoiceError("NOT_FOUND");
	return JSON.parse(transcript) as TranscriptLine[];
}

/** The messages to handle, or those already handled, the latest first. */
export async function listMessages(db: Database, audit: AuditContext, handled: boolean) {
	const rows = await db
		.select({
			id: voiceMessages.id,
			kind: voiceMessages.kind,
			createdAt: voiceMessages.createdAt,
			handledAt: voiceMessages.handledAt,
		})
		.from(voiceMessages)
		.where(
			and(
				eq(voiceMessages.organizationId, audit.organizationId),
				handled ? isNotNull(voiceMessages.handledAt) : isNull(voiceMessages.handledAt),
			),
		)
		.orderBy(desc(voiceMessages.createdAt))
		.limit(MESSAGES_SHOWN);
	const texts = await readVoiceMessages(
		db,
		audit,
		rows.map((row) => row.id),
	);
	return rows.flatMap((row) => {
		const text = texts.get(row.id);
		return text
			? [
					{
						...row,
						kind: row.kind === "home_visit" ? ("home_visit" as const) : ("message" as const),
						...text,
					},
				]
			: [];
	});
}

/** Marks a message as handled, or puts it back in the list. */
export async function setMessageHandled(
	db: Database,
	input: {
		organizationId: string;
		messageId: string;
		userId: string;
		handled: boolean;
		nowMs: number;
	},
): Promise<void> {
	const [row] = await db
		.update(voiceMessages)
		.set(
			input.handled
				? { handledAt: new Date(input.nowMs), handledBy: input.userId }
				: { handledAt: null, handledBy: null },
		)
		.where(
			and(
				eq(voiceMessages.id, input.messageId),
				eq(voiceMessages.organizationId, input.organizationId),
			),
		)
		.returning({ id: voiceMessages.id });
	if (!row) throw new VoiceError("NOT_FOUND");
}
