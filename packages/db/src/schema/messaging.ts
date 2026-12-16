/**
 * Schema `messaging`: messages between two health professionals (`FEATURE_MESSAGING`,
 * docs/messaging.md). Two people, whoever works with them: a practice's messages about a
 * replacement are in schema `locum`.
 *
 * Never patient data. Only the app's role has access to this schema (migration 0074).
 */
import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	index,
	integer,
	primaryKey,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { messaging } from "./schemas";

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

/** The one conversation of a pair of people. Locked before its messages, after both accounts. */
export const messagingConversations = messaging.table(
	"conversations",
	{
		id: uuid().primaryKey().defaultRandom(),
		/** Who wrote first. Null once the account is deleted: the other side keeps what it wrote. */
		requesterUserId: text().references(() => user.id, { onDelete: "set null" }),
		/** Who was written to, and answers the request. */
		recipientUserId: text().references(() => user.id, { onDelete: "set null" }),
		/**
		 * `pending` until the recipient accepts (`open`) or declines (`declined`). The requester is
		 * never told of a refusal: the app shows both as waiting.
		 */
		status: text().notNull().default("pending"),
		/** When the recipient answered: an agreement reached later, elsewhere, undoes a refusal. */
		decidedAt: timestamp({ withTimezone: true }),
		/** When each side blocked the other: only that side may undo it. */
		requesterBlockedAt: timestamp({ withTimezone: true }),
		recipientBlockedAt: timestamp({ withTimezone: true }),
		/** Number of the last message, 0 before the first one. */
		lastNumber: integer().notNull().default(0),
		/** Date of the last message, of the opening before the first one: the retention's start. */
		lastMessageAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
		createdAt: createdAt(),
	},
	(table) => [
		// One per pair, whoever asked. Not for the rows a side has left: `least` ignores nulls.
		uniqueIndex("conversations_pair_uq")
			.on(
				sql`least(${table.requesterUserId}, ${table.recipientUserId})`,
				sql`greatest(${table.requesterUserId}, ${table.recipientUserId})`,
			)
			.where(sql`${table.requesterUserId} is not null and ${table.recipientUserId} is not null`),
		index("conversations_requester_idx").on(table.requesterUserId),
		index("conversations_recipient_idx").on(table.recipientUserId),
		index("conversations_last_message_at_idx").on(table.lastMessageAt),
		check("conversations_status_check", sql`${table.status} in ('pending', 'open', 'declined')`),
		check("conversations_people_check", sql`${table.requesterUserId} <> ${table.recipientUserId}`),
	],
);

/** Append-only, but for its author who may delete one: the row stays, its text does not. */
export const messagingMessages = messaging.table(
	"messages",
	{
		id: uuid().primaryKey().defaultRandom(),
		conversationId: uuid()
			.notNull()
			.references(() => messagingConversations.id, { onDelete: "cascade" }),
		/** 1, 2, 3… in its conversation: the order, the pages and what each person has read. */
		number: integer().notNull(),
		/** `requester` or `recipient`. */
		side: text().notNull(),
		/** Null once the account is deleted. */
		authorUserId: text().references(() => user.id, { onDelete: "set null" }),
		/** Encrypted plain text (the platform key). Null once deleted. Never patient data. */
		bodyEnc: text(),
		deletedAt: timestamp({ withTimezone: true }),
		createdAt: createdAt(),
	},
	(table) => [
		uniqueIndex("messages_conversation_number_uq").on(table.conversationId, table.number),
		index("messages_author_idx").on(table.authorUserId),
		check("messages_side_check", sql`${table.side} in ('requester', 'recipient')`),
		check(
			"messages_deleted_check",
			sql`(${table.bodyEnc} is null) = (${table.deletedAt} is not null)`,
		),
	],
);

/** How far each person has read a conversation. Shown to nobody else. */
export const messagingConversationReads = messaging.table(
	"conversation_reads",
	{
		conversationId: uuid()
			.notNull()
			.references(() => messagingConversations.id, { onDelete: "cascade" }),
		userId: text()
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/** Number of the last message they have seen. */
		readUpTo: integer().notNull(),
	},
	(table) => [
		primaryKey({
			name: "conversation_reads_pk",
			columns: [table.conversationId, table.userId],
		}),
		index("conversation_reads_user_idx").on(table.userId),
	],
);

/** What a person chose. No row: the defaults. */
export const messagingSettings = messaging.table("settings", {
	userId: text()
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),
	/** Colleagues find them in the search and may send a first message. True by default. */
	acceptsRequests: boolean().notNull(),
	updatedAt: timestamp({ withTimezone: true })
		.notNull()
		.defaultNow()
		.$onUpdate(() => new Date()),
});
