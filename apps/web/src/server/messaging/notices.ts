import "server-only";
import type { Transaction } from "~/server/db-executor";
import { notify } from "~/server/notifications/notify";

export const directPath = (conversationId: string) => `/pro/messagerie/${conversationId}`;

/** Kinds of this module: the life cycle of an account deletes them by name. */
export const MESSAGE_KINDS = [
	"message_received",
	"message_request",
	"message_request_accepted",
] as const;

/**
 * Tells one person. `dedupeKey` holds them to one alert until they have read the conversation: it
 * carries how far they had read, which does not move until they do. An alert names who wrote as
 * their public page does, and never the text.
 */
export const tell = (
	tx: Transaction,
	input: {
		kind: (typeof MESSAGE_KINDS)[number];
		to: string;
		sender: string;
		conversationId: string;
		since: number | "accepted";
	},
) =>
	notify(tx, {
		kind: input.kind,
		to: [input.to],
		params: { sender: input.sender.slice(0, 200) },
		path: directPath(input.conversationId),
		dedupeKey: `conversation:${input.conversationId}:${input.since}`,
	});
